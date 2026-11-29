"""Strict validation of request bodies and profiles. Standard library only.

Nothing in this module logs or echoes user-supplied values. Error messages name
only the field, never the submitted value.
"""

import base64
import binascii
import json
import math
import re

MAX_BODY_BYTES = 4096
MAX_DOCUMENTS_HELD = 20
MAX_INCOME_RS = 100_000_000
MAX_AGE = 120

GENDERS = frozenset({"male", "female", "other"})
CATEGORIES = frozenset({"general", "sc", "st", "obc", "ews", "other"})
AREAS = frozenset({"rural", "urban"})
LANGS = frozenset({"hi", "en"})

BOOL_FIELDS = frozenset({"owns_land", "has_ration_card", "has_bank_account", "women_headed"})
ENUM_FIELDS = {"gender": GENDERS, "category": CATEGORIES, "area": AREAS, "lang": LANGS}
INT_FIELDS = {"age": (0, MAX_AGE), "income_annual_rs": (0, MAX_INCOME_RS)}
STATE_FIELD = "state"
LIST_FIELD = "documents_held"

# occupation and education are deliberately not accepted: they were never
# enumerated in the contract and no scheme rule tests them, so unknown fields
# are rejected with 400.
PROFILE_FIELDS = frozenset(
    set(BOOL_FIELDS)
    | set(ENUM_FIELDS)
    | set(INT_FIELDS)
    | {STATE_FIELD, LIST_FIELD}
)
# Fields a scheme rule may test. Documents and language are not eligibility inputs.
RULE_FIELDS = PROFILE_FIELDS - {LIST_FIELD, "lang"}

_STATE_RE = re.compile(r"[A-Za-z]{2}")
_DOC_CODE_RE = re.compile(r"[a-z0-9_]{1,40}")


class ValidationError(Exception):
    """Client error with a safe, generic message and an HTTP status."""

    def __init__(self, message, status=400):
        super().__init__(message)
        self.message = message
        self.status = status


def _reject_constant(name):
    raise ValueError("non-standard JSON constant")


def _parse_finite_float(text):
    """parse_float hook: '1e400' parses to inf in Python, so reject non-finite floats here."""
    value = float(text)
    if not math.isfinite(value):
        raise ValueError("non-finite number")
    return value


def check_finite(obj):
    """Raise ValueError if any float anywhere in obj is NaN or infinite."""
    if isinstance(obj, float):
        if not math.isfinite(obj):
            raise ValueError("non-finite number")
    elif isinstance(obj, dict):
        for value in obj.values():
            check_finite(value)
    elif isinstance(obj, list):
        for value in obj:
            check_finite(value)


def _reject_duplicate_keys(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate key")
        obj[key] = value
    return obj


def strict_json_loads(text):
    """json.loads that rejects NaN/Infinity (including overflow such as 1e400),
    duplicate keys and any other non-finite float. Raises ValueError."""
    obj = json.loads(
        text,
        object_pairs_hook=_reject_duplicate_keys,
        parse_constant=_reject_constant,
        parse_float=_parse_finite_float,
    )
    check_finite(obj)
    return obj


def is_int_field(field):
    return field in INT_FIELDS


def coerce_value(field, value):
    """Return the normalised value for a scalar profile field or rule value.

    Raises ValidationError if the value is not allowed for the field.
    """
    if field in BOOL_FIELDS:
        if type(value) is bool:
            return value
    elif field in ENUM_FIELDS:
        if isinstance(value, str) and value in ENUM_FIELDS[field]:
            return value
    elif field in INT_FIELDS:
        low, high = INT_FIELDS[field]
        if type(value) is int and low <= value <= high:
            return value
    elif field == STATE_FIELD:
        if isinstance(value, str) and _STATE_RE.fullmatch(value):
            return value.upper()
    else:
        raise ValidationError("unknown field")
    raise ValidationError("invalid value for " + field)


def _validate_document_codes(value):
    # Imported here: schemes.py imports this module, so a top-level import would be circular.
    from .schemes import known_document_codes

    if not isinstance(value, list) or len(value) > MAX_DOCUMENTS_HELD:
        raise ValidationError("invalid value for " + LIST_FIELD)
    known = known_document_codes()
    codes = []
    for item in value:
        if not isinstance(item, str) or not _DOC_CODE_RE.fullmatch(item) or item not in known:
            raise ValidationError("invalid value for " + LIST_FIELD)
        if item not in codes:
            codes.append(item)
    return codes


def validate_profile(obj):
    """Validate a parsed profile object. Returns only the fields that were provided.

    Fields set to null are treated as not provided.
    """
    if not isinstance(obj, dict):
        raise ValidationError("body must be a JSON object")
    try:
        check_finite(obj)
    except ValueError:
        raise ValidationError("invalid number")
    for key in obj:
        if key not in PROFILE_FIELDS:
            raise ValidationError("unknown field")
    if obj.get("income_annual_rs") is None:
        raise ValidationError("income_annual_rs is required")

    profile = {}
    for key, value in obj.items():
        if value is None:
            continue
        if key == LIST_FIELD:
            profile[key] = _validate_document_codes(value)
        else:
            profile[key] = coerce_value(key, value)
    return profile


def decode_body(body, is_base64):
    """Return the raw request body bytes, enforcing the size limit."""
    if not isinstance(body, str):
        raise ValidationError("request body required")
    if is_base64:
        if len(body) > (MAX_BODY_BYTES * 4) // 3 + 4:
            raise ValidationError("request body too large", status=413)
        try:
            raw = base64.b64decode(body, validate=True)
        except (binascii.Error, ValueError):
            raise ValidationError("invalid body encoding")
    else:
        try:
            raw = body.encode("utf-8")
        except UnicodeEncodeError:
            raise ValidationError("body must be valid UTF-8")
    if len(raw) > MAX_BODY_BYTES:
        raise ValidationError("request body too large", status=413)
    return raw


def parse_profile(raw):
    """Parse raw body bytes as a JSON profile and validate it."""
    try:
        obj = strict_json_loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError, RecursionError):
        raise ValidationError("body must be valid JSON")
    return validate_profile(obj)
