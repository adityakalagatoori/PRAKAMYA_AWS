"""AWS Lambda entry point for Sarkari Saathi (API Gateway HTTP API, payload format 2.0).

Never logs the request body or any profile field.
"""

import json
import logging
import os

import boto3

from .history import recent_history
from .matcher import DISCLAIMER, compare_entries, compute_cliffs, match_scheme
from .scamcheck import MAX_TEXT_CHARS, check_message
from .schemes import VALID_STATE_CODES, get_schemes
from .validation import ValidationError, decode_body, parse_profile, strict_json_loads, validate_profile
from .watch_handler import load_state

logger = logging.getLogger(__name__)


class _Unavailable(Exception):
    """A dependency is not configured. The message is generic."""

JSON_HEADERS = {"Content-Type": "application/json", "Cache-Control": "no-store"}


def _response(status, payload):
    return {
        "statusCode": status,
        "headers": dict(JSON_HEADERS),
        "body": json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        "isBase64Encoded": False,
    }


def _error(status, message):
    return _response(status, {"error": message})


def _method_and_path(event):
    http = (event.get("requestContext") or {}).get("http") or {}
    method = http.get("method")
    path = event.get("rawPath")
    return (
        method if isinstance(method, str) else "",
        path if isinstance(path, str) else "",
    )


def _read_profile(event):
    raw = decode_body(event.get("body"), event.get("isBase64Encoded") is True)
    return parse_profile(raw)


def _health(event):
    return {"ok": True}


def _state_filter(event):
    """Return the state code from ?state=XX, or None when the parameter is absent."""
    params = event.get("queryStringParameters") or {}
    if "state" not in params:
        return None
    value = params.get("state")
    if not isinstance(value, str) or value.upper() not in VALID_STATE_CODES:
        raise ValidationError("invalid state")
    return value.upper()


def _schemes(event):
    code = _state_filter(event)
    return [
        {
            "id": s["id"],
            "name_en": s["name_en"],
            "name_hi": s["name_hi"],
            "level": s["level"],
            "state": s.get("state"),
            "status": s["status"],
            "source_url": s["source_url"],
        }
        for s in get_schemes()
        if code is None or s["level"] == "central" or s.get("state") == code
    ]


def _rule_details(scheme, profile, entry):
    """Add the scheme's rule list and the profile values those rules use.

    profile_fields holds only the keys a rule tests, copied from the request.
    Income is never echoed here: an income ceiling is reported by /cliff, not
    by a rule. Nothing else from the profile is echoed.
    """
    rules = [{"field": r["field"], "op": r["op"], "value": r["value"]} for r in scheme["rules"]]
    used = {r["field"] for r in rules}
    entry["rules"] = rules
    entry["profile_fields"] = {k: profile[k] for k in sorted(used) if k in profile}
    return entry


def _schemes_for(profile):
    """Central schemes, plus state schemes only for the chosen state."""
    code = str(profile.get("state") or "").upper()
    return [s for s in get_schemes() if s["level"] == "central" or s.get("state") == code]


def _match(event):
    profile = _read_profile(event)
    results = [_rule_details(s, profile, match_scheme(s, profile)) for s in _schemes_for(profile)]
    return {
        "results": results,
        "profile_echo_count": len(profile),
    }


def _cliff(event):
    profile = _read_profile(event)
    return compute_cliffs(_schemes_for(profile), profile)


def _read_compare_request(event):
    """Split the body into two scheme ids (a, b) and a profile. Unknown fields are still rejected."""
    raw = decode_body(event.get("body"), event.get("isBase64Encoded") is True)
    try:
        obj = strict_json_loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError, RecursionError):
        raise ValidationError("body must be valid JSON")
    if not isinstance(obj, dict):
        raise ValidationError("body must be a JSON object")
    ids = {}
    for key in ("a", "b"):
        value = obj.pop(key, None)
        if not isinstance(value, str):
            raise ValidationError("invalid scheme id")
        ids[key] = value
    profile = validate_profile(obj)
    return ids, profile


def _find_scheme(scheme_id):
    for scheme in get_schemes():
        if scheme["id"] == scheme_id:
            return scheme
    raise ValidationError("invalid scheme id")


def _compare(event):
    ids, profile = _read_compare_request(event)
    scheme_a = _find_scheme(ids["a"])
    scheme_b = _find_scheme(ids["b"])
    entry_a = match_scheme(scheme_a, profile)
    entry_b = match_scheme(scheme_b, profile)
    only_a, only_b, changed, verdict = compare_entries(entry_a, entry_b, profile.get("lang"))
    return {
        "a": entry_a,
        "b": entry_b,
        "only_a": only_a,
        "only_b": only_b,
        "changed": changed,
        "verdict_text": verdict,
        "disclaimer": DISCLAIMER,
    }


def _scamcheck(event):
    """Check one pasted message. The text is never stored, logged or echoed."""
    raw = decode_body(event.get("body"), event.get("isBase64Encoded") is True)
    try:
        obj = strict_json_loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError, RecursionError):
        raise ValidationError("body must be valid JSON")
    if not isinstance(obj, dict) or set(obj) != {"text"}:
        raise ValidationError("body must have only a text field")
    text = obj["text"]
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT_CHARS:
        raise ValidationError("invalid value for text")
    return check_message(text, get_schemes())


def _watch(event):
    bucket = os.environ.get("WATCH_BUCKET")
    if not bucket:
        raise _Unavailable()
    s3 = boto3.client("s3")
    schemes = []
    for scheme in get_schemes():
        state = load_state(s3, bucket, scheme["id"]) or {}
        schemes.append({
            "id": scheme["id"],
            "status": state.get("status") or "not_checked",
            "checked_at": state.get("checked_at"),
            "changed": state.get("changed") is True,
            "last_ok_at": state.get("last_ok_at"),
            "rules_read_on": scheme["last_checked"],
        })
    return {"schemes": schemes}


def _history(event):
    body = recent_history(os.environ, get_schemes())
    if body is None:
        raise _Unavailable()
    return body


ROUTES = {
    ("GET", "/health"): _health,
    ("GET", "/schemes"): _schemes,
    ("GET", "/watch"): _watch,
    ("GET", "/history"): _history,
    ("POST", "/match"): _match,
    ("POST", "/cliff"): _cliff,
    ("POST", "/compare"): _compare,
    ("POST", "/scamcheck"): _scamcheck,
}


def lambda_handler(event, context):
    try:
        route = ROUTES.get(_method_and_path(event))
        if route is None:
            return _error(404, "not_found")
        return _response(200, route(event))
    except ValidationError as exc:
        return _error(exc.status, exc.message)
    except _Unavailable:
        return _error(503, "service_unavailable")
    except Exception as exc:
        # Log the exception type only: messages or tracebacks may contain input data.
        logger.error("internal error: %s", type(exc).__name__)
        return _error(500, "internal")
