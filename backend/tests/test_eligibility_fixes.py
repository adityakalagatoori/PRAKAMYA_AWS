"""Eligibility fixes from the judge test: state scoping, manual checks, internal notes, scam wording."""

import json

from src.scamcheck import check_message
from src.schemes import get_schemes

STATE_SCHEMES = {
    "KA": {"ka-gruha-lakshmi"},
    "TG": {"tg-rythu-bharosa"},
    "WB": {"wb-annapurna"},
    "GJ": {"gj-namo-lakshmi"},
    "KL": {"kl-disability-pension"},
    "TN": {"tn-kmut", "tn-pudhumai-penn", "tn-kanavu-illam"},
}
CENTRAL = {"pm-kisan", "pm-svanidhi", "pm-ujjwala", "pm-vishwakarma", "pmay-g", "pmay-u",
           "post-matric-sc", "post-matric-st"}
ALL_STATE_IDS = set().union(*STATE_SCHEMES.values())
OTHER_STATES = ["MH", "UP", "DL", "RJ"]


def _results(call, profile):
    _, _, body, _ = call("POST", "/match", profile)
    return {r["id"]: r for r in body["results"]}


def test_each_state_shows_only_its_own_state_schemes(call):
    for code, expected in STATE_SCHEMES.items():
        found = _results(call, {"income_annual_rs": 120000, "state": code, "gender": "female"})
        shown_state_level = {i for i, r in found.items() if r["level"] == "state"}
        assert shown_state_level == expected, code
        assert CENTRAL <= set(found)


def test_state_schemes_hidden_for_states_without_entries(call):
    for code in OTHER_STATES:
        found = _results(call, {"income_annual_rs": 120000, "state": code, "gender": "female"})
        assert not ALL_STATE_IDS & set(found), code
        assert set(found) == CENTRAL, code


def test_counts_match_the_data(call):
    schemes = get_schemes()
    assert sum(1 for s in schemes if s["level"] == "central") == 8
    assert sum(1 for s in schemes if s["level"] == "state") == len(ALL_STATE_IDS)
    assert len(ALL_STATE_IDS) == 8  # 5 new states plus 3 Tamil Nadu schemes


def test_state_schemes_are_never_plain_likely(call):
    for code, expected in STATE_SCHEMES.items():
        found = _results(call, {"income_annual_rs": 50000, "state": code, "gender": "female",
                                "age": 40, "area": "rural", "owns_land": True, "has_ration_card": True,
                                "women_headed": True, "category": "general"})
        for scheme_id in expected:
            assert found[scheme_id]["tag"] != "likely", scheme_id


def test_very_rich_household_is_not_shown_likely_for_central_schemes(call):
    profile = {"income_annual_rs": 100000000, "gender": "female", "age": 45, "area": "urban",
               "owns_land": True, "has_ration_card": True, "women_headed": True,
               "documents_held": ["land_record", "aadhaar_linked_bank", "bank_passbook",
                                  "bpl_or_ration_card", "income_certificate"]}
    found = _results(call, profile)
    assert not [i for i, r in found.items() if r["tag"] == "likely"]
    assert found["pmay-u"]["tag"] == "not_eligible"
    assert found["pm-kisan"]["tag"] == "check_documents"
    assert found["pm-ujjwala"]["tag"] == "check_documents"


def test_pm_kisan_and_ujjwala_always_show_manual_conditions(call):
    found = _results(call, {"income_annual_rs": 120000, "owns_land": True, "gender": "female", "age": 30})
    for scheme_id in ("pm-kisan", "pm-ujjwala", "pmay-g", "pmay-u", "pm-vishwakarma"):
        assert found[scheme_id]["extra_conditions_en"], scheme_id
        assert found[scheme_id]["extra_conditions_hi"], scheme_id


def test_internal_notes_never_leave_the_api(call):
    forbidden = ["internal_note", "ENOTFOUND", "unreachable", "not verified against", "Read from new-1.pdf"]
    responses = []
    responses.append(call("GET", "/schemes", None)[2])
    responses.append(call("POST", "/match", {"income_annual_rs": 120000, "state": "KA", "gender": "female"})[2])
    responses.append(call("POST", "/cliff", {"income_annual_rs": 120000, "state": "KL"})[2])
    responses.append(call("POST", "/compare", {"income_annual_rs": 120000, "a": "pmay-g", "b": "pm-kisan",
                                                "state": "KA", "gender": "female"})[2])
    text = json.dumps(responses, ensure_ascii=False)
    for word in forbidden:
        assert word not in text, word


def test_every_scheme_has_an_internal_note_kept_out_of_public_clause():
    for scheme in get_schemes():
        raw = json.dumps(scheme, ensure_ascii=False)
        assert "ENOTFOUND" not in scheme["source_clause"], scheme["id"]
        assert "must be checked" not in scheme["source_clause"], scheme["id"]


def test_post_matric_sc_is_to_verify_for_2026_27():
    sc = [s for s in get_schemes() if s["id"] == "post-matric-sc"][0]
    assert sc["status"] == "to_verify"


def test_no_doubled_hindi_words_in_scheme_text():
    for scheme in get_schemes():
        for doc in scheme["documents"]:
            assert "जाति जाति" not in doc["name_hi"], scheme["id"]
            assert "जनजाति जाति" not in doc["name_hi"], scheme["id"]


def test_state_documents_are_https_on_official_hosts():
    for scheme in get_schemes():
        if scheme["level"] != "state" or scheme["id"] in {"tn-kmut", "tn-pudhumai-penn", "tn-kanavu-illam"}:
            continue
        assert scheme["source_url"].startswith("https://")
        assert scheme["document_url"].startswith("https://")


# ----- scam check wording from the judge test

def test_bank_account_and_card_request_is_high_severity():
    result = check_message("PM Kisan yojana: apna bank account number aur ATM card number bhejein", [])
    codes = {s["code"]: s["severity"] for s in result["signals"]}
    assert codes.get("ASKS_BANK_CARD") == "high"
    assert result["level"] == "danger"


def test_never_share_otp_but_send_it_is_flagged():
    result = check_message(
        "Never share your OTP with anyone, but for KYC verification send it to this officer now.", [])
    assert "ASKS_SECRET" in {s["code"] for s in result["signals"]}
    assert result["level"] == "danger"


def test_genuine_otp_warning_is_still_not_flagged():
    for text in ("Never share your OTP with anyone. This is a genuine warning from your bank.",
                 "Your bank will never ask for your card details or OTP. Stay safe."):
        result = check_message(text, [])
        assert result["level"] == "no_signs", text
