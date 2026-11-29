"""GET /schemes?state=XX and the optional scheme "state" field."""

import copy
import json

import pytest

import src.handler as handler
from conftest import make_event
from src.schemes import SchemeDataError, VALID_STATE_CODES, _validate_record, get_schemes


def _state_scheme(state, scheme_id):
    """A synthetic state-level scheme built from a real central record."""
    base = copy.deepcopy(next(s for s in get_schemes() if s["id"] == "pm-kisan"))
    base.update({"id": scheme_id, "level": "state", "state": state})
    return base


@pytest.fixture
def with_state_schemes(monkeypatch):
    schemes = list(get_schemes()) + [_state_scheme("MH", "test-mh"), _state_scheme("KA", "test-ka")]
    monkeypatch.setattr(handler, "get_schemes", lambda: tuple(schemes))


def _get_schemes(query=None):
    event = make_event("GET", "/schemes")
    if query is not None:
        event["queryStringParameters"] = query
    resp = handler.lambda_handler(event, None)
    return resp["statusCode"], resp["headers"], resp["body"]


def _ids(query):
    status, _, text = _get_schemes(query)
    assert status == 200
    return {item["id"] for item in json.loads(text)}


def test_no_state_param_returns_every_scheme(call, scheme_files):
    status, _, body, _ = call("GET", "/schemes")
    assert status == 200
    assert len(body) == len(scheme_files)


def test_central_schemes_always_included(with_state_schemes):
    ids = _ids({"state": "MH"})
    central = {s["id"] for s in get_schemes() if s["level"] == "central"}
    assert central, "test needs at least one central scheme"
    assert central <= ids
    assert "test-mh" in ids
    assert "test-ka" not in ids


def test_other_state_gets_its_own_scheme_and_central_only(with_state_schemes):
    ids = _ids({"state": "KA"})
    assert "test-ka" in ids and "test-mh" not in ids


def test_state_code_is_case_insensitive(with_state_schemes):
    assert "test-mh" in _ids({"state": "mh"})


def test_state_without_state_scheme_returns_central_only(with_state_schemes):
    ids = _ids({"state": "AP"})
    assert ids == {s["id"] for s in get_schemes() if s["level"] == "central"}


@pytest.mark.parametrize("value", ["ZZ", "XX", "M", "MHX", "", "M1", "MH,KA"])
def test_unknown_or_malformed_state_is_400(value):
    status, headers, text = _get_schemes({"state": value})
    assert status == 400
    assert json.loads(text) == {"error": "invalid state"}
    assert headers.get("Cache-Control") == "no-store"


def test_known_state_and_ut_codes():
    assert {"MH", "KA", "DL", "JK", "LD", "PY"} <= VALID_STATE_CODES
    assert "ZZ" not in VALID_STATE_CODES


# Scheme "state" field: optional, default null, validated.

def _record(**overrides):
    record = copy.deepcopy(next(s for s in get_schemes() if s["id"] == "pm-kisan"))
    record.pop("state", None)
    record.update(overrides)
    return record


def test_schema_accepts_state_null():
    _validate_record(_record(state=None), "pm-kisan")


def test_schema_accepts_missing_state():
    record = _record()
    assert "state" not in record
    _validate_record(record, "pm-kisan")


def test_schema_accepts_state_code_on_state_level_scheme():
    _validate_record(_record(level="state", state="MH"), "pm-kisan")


def test_schema_rejects_unknown_state_code_on_state_scheme():
    with pytest.raises(SchemeDataError):
        _validate_record(_record(level="state", state="ZZ"), "pm-kisan")


def test_schema_rejects_state_on_central_scheme():
    with pytest.raises(SchemeDataError):
        _validate_record(_record(level="central", state="MH"), "pm-kisan")


def test_loaded_records_have_state_key_defaulting_to_null():
    assert all("state" in s for s in get_schemes())
    assert all(s["state"] is None for s in get_schemes() if s["level"] == "central")
