"""POST /match: tags, failed rules, missing documents."""

from src.matcher import missing_documents
from src.schemes import get_schemes


def _result(call, profile, scheme_id):
    status, _, body, _ = call("POST", "/match", profile)
    assert status == 200
    matches = [r for r in body["results"] if r["id"] == scheme_id]
    assert len(matches) == 1
    return matches[0]


def _scheme(scheme_id):
    return next(s for s in get_schemes() if s["id"] == scheme_id)


def test_likely_when_all_rules_pass_and_no_documents_missing(call):
    profile = {
        "income_annual_rs": 120000,
        "category": "st",
        "documents_held": ["caste_certificate", "income_certificate", "marksheet"],
    }
    r = _result(call, profile, "post-matric-st")
    assert r["tag"] == "likely"
    assert r["missing_documents"] == []
    assert r["failed_rules"] == []


def test_pm_kisan_is_never_likely_because_manual_conditions_exist(call):
    profile = {"income_annual_rs": 120000, "owns_land": True,
               "documents_held": ["land_record", "aadhaar_linked_bank"]}
    r = _result(call, profile, "pm-kisan")
    assert r["tag"] == "check_documents"
    assert r["extra_conditions_en"]


def test_check_documents_when_documents_missing(call):
    profile = {"income_annual_rs": 120000, "owns_land": True, "documents_held": ["land_record"]}
    r = _result(call, profile, "pm-kisan")
    assert r["tag"] == "check_documents"
    assert [d["code"] for d in r["missing_documents"]] == ["aadhaar_linked_bank"]


def test_check_documents_when_rule_field_unknown(call):
    profile = {"income_annual_rs": 120000, "documents_held": ["land_record", "aadhaar_linked_bank"]}
    r = _result(call, profile, "pm-kisan")
    assert r["tag"] == "check_documents"
    assert r["failed_rules"] == []


def test_not_eligible_when_rule_definitively_false(call):
    profile = {"income_annual_rs": 120000, "owns_land": False}
    r = _result(call, profile, "pm-kisan")
    assert r["tag"] == "not_eligible"
    assert r["failed_rules"] == ["owns_land"]


def test_not_eligible_for_wrong_gender_on_ujjwala(call):
    profile = {"income_annual_rs": 120000, "gender": "male", "age": 30}
    r = _result(call, profile, "pm-ujjwala")
    assert r["tag"] == "not_eligible"
    assert r["failed_rules"] == ["gender"]


def test_not_eligible_takes_precedence_over_missing_documents(call):
    profile = {"income_annual_rs": 120000, "owns_land": False}
    r = _result(call, profile, "pm-kisan")
    assert r["tag"] == "not_eligible"
    assert len(r["missing_documents"]) == 2


def test_every_scheme_gets_a_result_with_required_fields(call, base_profile, scheme_records):
    _, _, body, _ = call("POST", "/match", base_profile)
    assert len(body["results"]) == len([s for s in scheme_records if s["level"] == "central"])
    for r in body["results"]:
        assert r["tag"] in {"likely", "check_documents", "not_eligible"}
        assert r["status"] in {"confirmed", "to_verify"}
        assert r["source_url"].startswith("https://")
        assert r["source_clause"]
        assert r["last_checked"]
        assert isinstance(r["missing_documents"], list)
        assert isinstance(r["failed_rules"], list)


def test_missing_documents_entry_has_full_document_fields(call):
    profile = {"income_annual_rs": 1, "owns_land": True, "documents_held": ["land_record"]}
    r = _result(call, profile, "pm-kisan")
    expected = next(d for d in _scheme("pm-kisan")["documents"] if d["code"] == "aadhaar_linked_bank")
    assert r["missing_documents"] == [
        {
            "code": expected["code"],
            "name_en": expected["name_en"],
            "name_hi": expected["name_hi"],
            "where_en": expected["where_en"],
            "where_hi": expected["where_hi"],
        }
    ]


def test_all_documents_missing_when_none_held(call):
    r = _result(call, {"income_annual_rs": 1, "owns_land": True}, "pm-kisan")
    assert [d["code"] for d in r["missing_documents"]] == ["land_record", "aadhaar_linked_bank"]


def test_unrelated_document_codes_do_not_satisfy_requirements(call):
    profile = {"income_annual_rs": 1, "owns_land": True, "documents_held": ["marksheet", "bpl_or_ration_card"]}
    r = _result(call, profile, "pm-kisan")
    assert [d["code"] for d in r["missing_documents"]] == ["land_record", "aadhaar_linked_bank"]


def test_missing_documents_helper_matches_contract():
    scheme = _scheme("pm-kisan")
    assert [d["code"] for d in missing_documents(scheme, {"documents_held": []})] == [
        "land_record",
        "aadhaar_linked_bank",
    ]
    assert missing_documents(scheme, {"documents_held": ["land_record", "aadhaar_linked_bank"]}) == []
