"""No personal identifiers are accepted, and no route echoes the profile."""

import pytest

PII_FIELDS = [
    "aadhaar",
    "pan",
    "name",
    "phone",
    "address",
    "bank_account_number",
    "ration_card_number",
]
PROFILE = {"income_annual_rs": 120000, "state": "MH", "owns_land": True, "documents_held": ["land_record"]}


@pytest.mark.parametrize("field", PII_FIELDS)
@pytest.mark.parametrize("path", ["/match", "/cliff"])
def test_pii_field_names_rejected(call, field, path):
    status, _, body, text = call("POST", path, {**PROFILE, field: "12345"})
    assert status == 400
    assert body == {"error": "unknown field"}
    assert "12345" not in text


def test_match_echoes_only_a_count(call):
    profile = {"income_annual_rs": 98765, "state": "KA", "owns_land": True, "documents_held": ["land_record"]}
    status, _, body, text = call("POST", "/match", profile)
    assert status == 200
    assert set(body) == {"results", "profile_echo_count"}
    assert body["profile_echo_count"] == len(profile)
    assert "98765" not in text
    assert '"KA"' not in text


def test_cliff_echoes_only_income(call):
    profile = {"income_annual_rs": 98765, "state": "KA", "owns_land": True, "documents_held": ["land_record"]}
    status, _, body, text = call("POST", "/cliff", profile)
    assert status == 200
    assert set(body) == {"current_income_rs", "cliffs", "stacked_loss_rs"}
    assert "owns_land" not in text
    assert "documents_held" not in text
    assert '"KA"' not in text


def test_error_responses_do_not_echo_profile(call):
    status, _, body, text = call("POST", "/match", {"income_annual_rs": -5, "state": "KA"})
    assert status == 400
    assert '"KA"' not in text
    assert set(body) == {"error"}
