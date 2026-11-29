"""Strict input validation: 400/413 responses and generic error bodies."""

import base64
import json

import pytest

from src.validation import MAX_BODY_BYTES, decode_body, parse_profile

ROUTES = ["/match", "/cliff"]
VALID = {"income_annual_rs": 120000, "state": "MH", "gender": "female", "category": "sc"}


@pytest.mark.parametrize("path", ROUTES)
def test_valid_profile_accepted(call, path):
    status, _, _, _ = call("POST", path, VALID)
    assert status == 200


@pytest.mark.parametrize("path", ROUTES)
def test_unknown_field_rejected(call, path):
    status, _, body, _ = call("POST", path, {**VALID, "favourite_colour": "blue"})
    assert status == 400
    assert body == {"error": "unknown field"}


@pytest.mark.parametrize(
    "field, value",
    [
        ("gender", "robot"),
        ("category", "brahmin"),
        ("area", "suburban"),
        ("lang", "fr"),
    ],
)
def test_bad_enum_rejected(call, field, value):
    status, _, body, _ = call("POST", "/match", {**VALID, field: value})
    assert status == 400
    assert "error" in body


@pytest.mark.parametrize("income", [-1, 100_000_001, 1.5, True, "120000"])
def test_out_of_range_or_wrong_type_income_rejected(call, income):
    status, _, body, _ = call("POST", "/cliff", {"income_annual_rs": income})
    assert status == 400
    assert "error" in body


def test_missing_income_rejected(call):
    status, _, _, _ = call("POST", "/cliff", {"state": "MH"})
    assert status == 400


@pytest.mark.parametrize("age", [-1, 121])
def test_age_out_of_range_rejected(call, age):
    status, _, _, _ = call("POST", "/match", {**VALID, "age": age})
    assert status == 400


def test_bad_state_code_rejected(call):
    status, _, _, _ = call("POST", "/match", {**VALID, "state": "Maharashtra"})
    assert status == 400


def test_too_many_documents_rejected(call):
    docs = [f"doc_{i}" for i in range(21)]
    status, _, _, _ = call("POST", "/match", {**VALID, "documents_held": docs})
    assert status == 400


def test_nan_rejected(call):
    status, _, _, _ = call("POST", "/cliff", raw='{"income_annual_rs": NaN}')
    assert status == 400


def test_duplicate_keys_rejected(call):
    status, _, _, _ = call("POST", "/cliff", raw='{"income_annual_rs": 1, "income_annual_rs": 2}')
    assert status == 400


@pytest.mark.parametrize("path", ROUTES)
def test_oversized_body_413(call, path):
    raw = '{"income_annual_rs": 1, "pad": "' + "x" * MAX_BODY_BYTES + '"}'
    assert len(raw.encode("utf-8")) > MAX_BODY_BYTES
    status, _, body, _ = call("POST", path, raw=raw)
    assert status == 413
    assert "error" in body


def test_body_exactly_at_limit_is_not_rejected_for_size(call):
    base = '{"income_annual_rs": 120000}'
    raw = base + " " * (MAX_BODY_BYTES - len(base))
    assert len(raw.encode("utf-8")) == MAX_BODY_BYTES
    status, _, _, _ = call("POST", "/cliff", raw=raw)
    assert status == 200


def test_oversized_base64_body_413(call):
    raw = base64.b64encode(b"x" * (MAX_BODY_BYTES + 1)).decode("ascii")
    status, _, _, _ = call("POST", "/match", raw=raw, is_base64=True)
    assert status == 413


def test_invalid_base64_400(call):
    status, _, _, _ = call("POST", "/match", raw="!!!not-base64!!!", is_base64=True)
    assert status == 400


def test_valid_base64_body_accepted(call):
    raw = base64.b64encode(json.dumps({"income_annual_rs": 5}).encode()).decode("ascii")
    status, _, _, _ = call("POST", "/cliff", raw=raw, is_base64=True)
    assert status == 200


@pytest.mark.parametrize("raw", ["{not json", "", "[1,2,3]", '"string"', "null"])
def test_invalid_json_or_non_object_400(call, raw):
    status, _, body, text = call("POST", "/match", raw=raw)
    assert status == 400
    assert "error" in body
    assert "Traceback" not in text


def test_missing_body_400(call):
    status, _, body, _ = call("POST", "/match")
    assert status == 400
    assert "error" in body


def test_error_bodies_are_generic_and_never_echo_input(call):
    secret = "SUPERSECRETVALUE123"
    status, _, body, text = call("POST", "/match", {"income_annual_rs": 1, "gender": secret})
    assert status == 400
    assert secret not in text
    assert set(body) == {"error"}
    assert "Traceback" not in text and 'File "' not in text


def test_parse_profile_error_does_not_include_input():
    with pytest.raises(Exception) as info:
        parse_profile(b'{"income_annual_rs": 1, "zzz_secret_field": 1}')
    assert "zzz_secret_field" not in str(info.value)


def test_decode_body_rejects_unencodable_string():
    with pytest.raises(Exception):
        decode_body("\ud800", False)
