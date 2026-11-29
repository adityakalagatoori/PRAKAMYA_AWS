"""POST /compare: verdict templates, scheme id validation, response shape, headers."""

import json

import pytest

from src.matcher import DISCLAIMER, compare_entries

PROFILE_LIKELY = {
    "income_annual_rs": 120000,
    "owns_land": True,
    "documents_held": ["land_record", "aadhaar_linked_bank"],
}


def _entry(entry_id, tag, name_en=None, name_hi=None):
    return {
        "id": entry_id,
        "name_en": name_en or entry_id,
        "name_hi": name_hi or entry_id,
        "tag": tag,
    }


# Verdict templates (unit level, synthetic entries).

def test_both_likely_says_both_apply():
    _, _, changed, verdict = compare_entries(_entry("x", "likely"), _entry("y", "likely"), "hi")
    assert verdict == "दोनों योजनाएँ लागू हो सकती हैं।"
    assert changed == []


def test_one_not_eligible_names_that_scheme_hi():
    a = _entry("alpha", "not_eligible", name_hi="अल्फा")
    b = _entry("beta", "likely", name_hi="बीटा")
    _, _, _, verdict = compare_entries(a, b, "hi")
    assert verdict.startswith("अल्फा ")
    assert "पात्र नहीं" in verdict
    assert "बीटा" in verdict


def test_one_not_eligible_names_that_scheme_en_when_b_is_the_failing_one():
    a = _entry("alpha", "check_documents", name_en="Alpha")
    b = _entry("beta", "not_eligible", name_en="Beta")
    _, _, _, verdict = compare_entries(a, b, "en")
    assert verdict.startswith("Beta does not appear to apply")
    assert "Alpha may apply" in verdict


def test_same_tag_says_same_result():
    _, _, changed, verdict = compare_entries(
        _entry("x", "not_eligible"), _entry("y", "not_eligible"), "hi"
    )
    assert verdict == "दोनों योजनाओं का परिणाम एक जैसा है।"
    assert changed == []


def test_likely_versus_check_documents_names_the_ready_one():
    a = _entry("alpha", "likely", name_hi="अल्फा")
    b = _entry("beta", "check_documents", name_hi="बीटा")
    only_a, only_b, changed, verdict = compare_entries(a, b, "hi")
    assert verdict.startswith("अल्फा के लिए")
    assert "बीटा के लिए दस्तावेज़" in verdict
    assert changed == [{"id": "alpha", "from_tag": "likely", "to_tag": "check_documents"}]
    assert only_a == [] and only_b == []


def test_only_lists_mark_scheme_that_applies_to_one_side_only():
    only_a, only_b, _, _ = compare_entries(
        _entry("alpha", "likely"), _entry("beta", "not_eligible"), "hi"
    )
    assert only_a == ["alpha"]
    assert only_b == []


def test_verdict_exact_text_for_every_tag_pair_en():
    expected = {
        ("likely", "likely"): "Both schemes may apply.",
        ("likely", "check_documents"): "Alpha: all known conditions are met; Beta: documents or information still need to be checked.",
        ("check_documents", "likely"): "Beta: all known conditions are met; Alpha: documents or information still need to be checked.",
        ("check_documents", "check_documents"): "Both schemes give the same result.",
        ("likely", "not_eligible"): "Beta does not appear to apply to you based on the information given; Alpha may apply.",
        ("not_eligible", "likely"): "Alpha does not appear to apply to you based on the information given; Beta may apply.",
        ("check_documents", "not_eligible"): "Beta does not appear to apply to you based on the information given; Alpha may apply.",
        ("not_eligible", "check_documents"): "Alpha does not appear to apply to you based on the information given; Beta may apply.",
        ("not_eligible", "not_eligible"): "Both schemes give the same result.",
    }
    for (ta, tb), text in expected.items():
        _, _, _, verdict = compare_entries(
            _entry("alpha", ta, name_en="Alpha"), _entry("beta", tb, name_en="Beta"), "en"
        )
        assert verdict == text, (ta, tb)


# API behaviour.

def test_compare_response_shape_and_disclaimer(call):
    status, headers, body, _ = call("POST", "/compare", {**PROFILE_LIKELY, "a": "pm-kisan", "b": "pm-kisan"})
    assert status == 200
    assert set(body) == {"a", "b", "only_a", "only_b", "changed", "verdict_text", "disclaimer"}
    assert body["disclaimer"] == DISCLAIMER
    assert body["disclaimer"] == "यह केवल सूचना है। अंतिम पात्रता आधिकारिक विभाग तय करता है।"
    assert headers.get("Cache-Control") == "no-store"


def test_identical_ids_are_allowed(call):
    status, _, body, _ = call("POST", "/compare", {**PROFILE_LIKELY, "a": "pm-kisan", "b": "pm-kisan"})
    assert status == 200
    assert body["a"] == body["b"]
    assert body["only_a"] == [] and body["only_b"] == [] and body["changed"] == []
    assert body["verdict_text"] == "दोनों योजनाओं का परिणाम एक जैसा है।"


def test_compare_returns_match_entries_for_both_schemes(call):
    status, _, body, _ = call("POST", "/compare", {**PROFILE_LIKELY, "a": "pm-kisan", "b": "pm-ujjwala"})
    assert status == 200
    assert body["a"]["id"] == "pm-kisan"
    assert body["b"]["id"] == "pm-ujjwala"
    assert "tag" in body["a"] and "source_url" in body["b"]


def test_compare_names_not_eligible_scheme_on_both_sides(call):
    profile = {"income_annual_rs": 120000, "owns_land": False, "documents_held": []}
    status, _, body, _ = call("POST", "/compare", {**profile, "a": "pm-kisan", "b": "pm-kisan"})
    assert status == 200
    assert body["a"]["tag"] == "not_eligible"
    assert body["verdict_text"] == "दोनों योजनाओं का परिणाम एक जैसा है।"


@pytest.mark.parametrize("ids", [
    {"a": "no-such-scheme", "b": "pm-kisan"},
    {"a": "pm-kisan", "b": "no-such-scheme"},
    {"a": "PM-KISAN", "b": "pm-kisan"},
    {"a": "../etc", "b": "pm-kisan"},
])
def test_unknown_scheme_id_is_400_generic(call, ids):
    status, headers, resp, text = call("POST", "/compare", {**PROFILE_LIKELY, **ids})
    assert status == 400
    assert resp == {"error": "invalid scheme id"}
    assert "no-such-scheme" not in text
    assert headers.get("Cache-Control") == "no-store"


@pytest.mark.parametrize("ids", [
    {"b": "pm-kisan"},
    {"a": "pm-kisan"},
    {"a": 5, "b": "pm-kisan"},
    {"a": ["pm-kisan"], "b": "pm-kisan"},
    {"a": None, "b": "pm-kisan"},
])
def test_missing_or_non_string_id_is_400(call, ids):
    status, _, resp, _ = call("POST", "/compare", {**PROFILE_LIKELY, **ids})
    assert status == 400
    assert resp == {"error": "invalid scheme id"}


def test_unknown_profile_field_still_rejected(call):
    status, _, resp, text = call(
        "POST", "/compare", {**PROFILE_LIKELY, "a": "pm-kisan", "b": "pm-kisan", "aadhaar": "123"}
    )
    assert status == 400
    assert resp == {"error": "unknown field"}
    assert "123" not in text


def test_missing_income_is_400(call):
    status, _, resp, _ = call("POST", "/compare", {"a": "pm-kisan", "b": "pm-kisan"})
    assert status == 400
    assert resp == {"error": "income_annual_rs is required"}


def test_invalid_json_is_400(call):
    status, headers, resp, _ = call("POST", "/compare", raw="{bad")
    assert status == 400
    assert resp == {"error": "body must be valid JSON"}
    assert headers.get("Cache-Control") == "no-store"


def test_non_object_body_is_400(call):
    status, _, resp, _ = call("POST", "/compare", raw="[1,2]")
    assert status == 400
    assert resp == {"error": "body must be a JSON object"}


def test_oversized_body_is_413(call):
    body = json.dumps({"a": "pm-kisan", "b": "pm-kisan", "income_annual_rs": 1, "pad": "x" * 5000})
    status, _, resp, _ = call("POST", "/compare", raw=body)
    assert status == 413
    assert resp == {"error": "request body too large"}


def test_compare_does_not_echo_profile(call):
    status, _, _, text = call(
        "POST", "/compare", {"income_annual_rs": 98765, "owns_land": True, "a": "pm-kisan", "b": "pm-ujjwala"}
    )
    assert status == 200
    assert "98765" not in text
