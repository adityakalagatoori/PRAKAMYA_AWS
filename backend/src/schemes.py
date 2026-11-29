"""Loads and validates scheme records from schemes/*.json.

Resolution order for the directory:
1. SCHEMES_DIR environment variable.
2. <task root>/schemes (Lambda layout: this file lives in <task root>/src/).
3. <repo>/data/schemes (local development layout).

Any invalid record raises SchemeDataError. Nothing is skipped silently.
Loading is lazy and cached, so importing this module never touches the disk.
"""

import os
import re
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

from .validation import (
    RULE_FIELDS,
    ValidationError,
    check_finite,
    coerce_value,
    is_int_field,
    strict_json_loads,
)


class SchemeDataError(Exception):
    """Scheme data is missing or invalid. Messages name files and keys, never user input."""


REQUIRED_KEYS = frozenset({
    "id", "name_en", "name_hi", "level",
    "benefit_text_en", "benefit_text_hi", "benefit_inr_per_year", "income_limit_rs",
    "status", "source_url", "source_clause", "last_checked", "rules", "documents",
})
RULE_OPS = frozenset({"eq", "neq", "lte", "gte", "in"})
RULE_KEYS = frozenset({"field", "op", "value"})
LEVELS = frozenset({"central", "state"})
STATUSES = frozenset({"confirmed", "to_verify"})
DOC_KEYS = frozenset({"code", "name_en", "name_hi", "where_en", "where_hi"})
DOC_TEXT_KEYS = ("name_en", "name_hi", "where_en", "where_hi")
TEXT_KEYS = ("name_en", "name_hi", "benefit_text_en", "benefit_text_hi", "source_clause")
SOURCE_SUFFIXES = (".gov.in", ".nic.in")
OPTIONAL_KEYS = frozenset({"source_quote", "state", "document_url", "needs_manual_check",
                          "extra_conditions_en", "extra_conditions_hi", "internal_note"})
# Research notes for maintainers: validated, never returned by the API.
INTERNAL_KEYS = frozenset({"internal_note"})
# Official documents may also sit on this government-backed trust's site.
DOCUMENT_HOSTS = frozenset({"www.cgtmse.in"})
# Indian states and union territories (2-letter codes). A state scheme must use one of these.
VALID_STATE_CODES = frozenset({
    "AN", "AP", "AR", "AS", "BR", "CG", "CH", "DD", "DL", "DN", "GA", "GJ", "HP", "HR",
    "JH", "JK", "KA", "KL", "LA", "LD", "MH", "ML", "MN", "MP", "MZ", "NL", "OD", "PB",
    "PY", "RJ", "SK", "TG", "TN", "TR", "UK", "UP", "WB",
})
MAX_QUOTE_CHARS = 400
MAX_RULE_LIST = 20
MAX_FILE_BYTES = 64 * 1024

_ID_RE = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
_DOC_CODE_RE = re.compile(r"[a-z0-9_]{1,40}")

_cache = None


def _fail(message):
    raise SchemeDataError(message)


def _is_number(value):
    return type(value) in (int, float)


def _check_text(record, key, where):
    value = record.get(key)
    if not isinstance(value, str) or not value.strip():
        _fail(where + ": " + key + " must be a non-empty string")


def _check_optional_amount(record, key, where):
    value = record.get(key)
    if value is None:
        return
    if not _is_number(value) or value < 0:
        _fail(where + ": " + key + " must be null or a non-negative number")


def _check_rule(rule, where):
    if not isinstance(rule, dict) or set(rule) != RULE_KEYS:
        _fail(where + ": rule must have exactly field, op, value")
    field, op, value = rule["field"], rule["op"], rule["value"]
    if field not in RULE_FIELDS:
        _fail(where + ": rule field not allowed")
    if op not in RULE_OPS:
        _fail(where + ": rule op not allowed")
    try:
        if op == "in":
            if not isinstance(value, list) or not value or len(value) > MAX_RULE_LIST:
                _fail(where + ": 'in' rule needs a non-empty list")
            for item in value:
                coerce_value(field, item)
        elif op in ("lte", "gte"):
            if not is_int_field(field):
                _fail(where + ": " + op + " rule needs a numeric field")
            coerce_value(field, value)
        else:
            coerce_value(field, value)
    except ValidationError:
        _fail(where + ": invalid rule value for " + field)


def _check_documents(documents, where):
    if not isinstance(documents, list):
        _fail(where + ": documents must be a list")
    codes = set()
    for doc in documents:
        if not isinstance(doc, dict) or set(doc) != DOC_KEYS:
            _fail(where + ": document must have exactly code, name_en, name_hi, where_en, where_hi")
        code = doc["code"]
        if not isinstance(code, str) or not _DOC_CODE_RE.fullmatch(code):
            _fail(where + ": invalid document code")
        if code in codes:
            _fail(where + ": duplicate document code")
        codes.add(code)
        for key in DOC_TEXT_KEYS:
            _check_text(doc, key, where)


def _validate_record(record, stem):
    where = stem
    if not isinstance(record, dict):
        _fail(where + ": record must be a JSON object")
    allowed_keys = REQUIRED_KEYS | OPTIONAL_KEYS
    if not REQUIRED_KEYS <= set(record) <= allowed_keys:
        missing = sorted(REQUIRED_KEYS - set(record))
        extra = sorted(set(record) - allowed_keys)
        _fail(where + ": keys mismatch; missing=" + ",".join(missing) + " extra=" + ",".join(extra))

    rid = record["id"]
    if not isinstance(rid, str) or not _ID_RE.fullmatch(rid) or rid != stem:
        _fail(where + ": id must match the file name and be lowercase slug")

    for key in TEXT_KEYS:
        _check_text(record, key, where)

    level = record["level"]
    if level not in LEVELS:
        _fail(where + ": level must be central or state")
    # "state" is optional and defaults to null (see load_schemes_from_dir).
    state = record.get("state")
    if level == "central" and state is not None:
        _fail(where + ": central scheme must have state null")
    if level == "state" and not (isinstance(state, str) and state in VALID_STATE_CODES):
        _fail(where + ": state scheme must have a valid state code")

    _check_optional_amount(record, "benefit_inr_per_year", where)
    _check_optional_amount(record, "income_limit_rs", where)

    if record["status"] not in STATUSES:
        _fail(where + ": status must be confirmed or to_verify")

    url = record["source_url"]
    if not isinstance(url, str):
        _fail(where + ": source_url must be a string")
    parts = urlparse(url)
    host = parts.hostname or ""
    if parts.scheme != "https" or not host.endswith(SOURCE_SUFFIXES):
        _fail(where + ": source_url must be https on a .gov.in or .nic.in host")

    if record.get("document_url") is not None:
        doc = urlparse(str(record["document_url"]))
        doc_host = doc.hostname or ""
        if doc.scheme != "https" or not (doc_host.endswith(SOURCE_SUFFIXES) or doc_host in DOCUMENT_HOSTS):
            _fail(where + ": document_url must be https on an allowed host")

    manual = record.get("needs_manual_check", [])
    if not isinstance(manual, list) or len(manual) > 10:
        _fail(where + ": needs_manual_check must be a list of up to 10 items")
    for item in manual:
        if not isinstance(item, dict) or set(item) != {"hi", "en"}:
            _fail(where + ": each needs_manual_check item needs hi and en text only")
        for lang in ("hi", "en"):
            if not isinstance(item[lang], str) or not item[lang].strip() or len(item[lang]) > 300:
                _fail(where + ": needs_manual_check text must be 1 to 300 characters")
    for key in ("extra_conditions_en", "extra_conditions_hi"):
        if key in record:
            _check_text(record, key, where)

    if "source_quote" in record:
        quote = record["source_quote"]
        if quote is not None:
            if not isinstance(quote, str) or not quote.strip():
                _fail(where + ": source_quote must be null or a non-empty string")
            if len(quote) >= MAX_QUOTE_CHARS:
                _fail(where + ": source_quote must be under 400 characters")

    last = record["last_checked"]
    if not isinstance(last, str) or not _DATE_RE.fullmatch(last):
        _fail(where + ": last_checked must be YYYY-MM-DD")
    try:
        date.fromisoformat(last)
    except ValueError:
        _fail(where + ": last_checked is not a valid date")

    rules = record["rules"]
    if not isinstance(rules, list):
        _fail(where + ": rules must be a list")
    for rule in rules:
        _check_rule(rule, where)

    _check_documents(record["documents"], where)


def _read_record(path):
    if path.stat().st_size > MAX_FILE_BYTES:
        _fail(path.name + ": file too large")
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        _fail(path.name + ": unreadable")
    try:
        data = strict_json_loads(text)
        # Re-check after parsing: NaN, Infinity and overflowing floats are never allowed.
        check_finite(data)
    except (ValueError, RecursionError):
        _fail(path.name + ": invalid JSON or non-finite number")
    return data


def load_schemes_from_dir(directory):
    """Load and validate every *.json file in directory. Returns a list sorted by file name."""
    directory = Path(directory)
    if not directory.is_dir():
        _fail("schemes directory not found")
    paths = sorted(directory.glob("*.json"))
    if not paths:
        _fail("no scheme files found")

    records = []
    seen = set()
    for path in paths:
        record = _read_record(path)
        _validate_record(record, path.stem)
        record.setdefault("state", None)
        if record["id"] in seen:
            _fail("duplicate scheme id")
        seen.add(record["id"])
        records.append(record)
    return records


def resolve_schemes_dir():
    env = os.environ.get("SCHEMES_DIR")
    if env:
        return Path(env)
    here = Path(__file__).resolve().parent
    lambda_dir = here.parent / "schemes"
    if lambda_dir.is_dir():
        return lambda_dir
    return here.parent.parent / "data" / "schemes"


def get_schemes():
    """Return the validated scheme records, loading them on first use."""
    global _cache
    if _cache is None:
        _cache = tuple(load_schemes_from_dir(resolve_schemes_dir()))
    return _cache


def known_document_codes():
    """Return the frozenset of every document code declared in the loaded scheme files.

    Used to reject unknown documents_held codes in user input.
    """
    return frozenset(doc["code"] for scheme in get_schemes() for doc in scheme["documents"])
