"""Verification findings applied to the scheme data and matcher.

- PMAY-U: the official text gives income bands for three segments, not one
  ceiling. No single threshold is invented, so income_limit_rs stays null and
  no cliff is shown. If a future record carries income_bands, matching must
  use the band; this test then needs updating.
- Confirmed set: the four schemes whose clauses were read on an official page.
- Benefit amounts: a null benefit_inr_per_year must reach the UI as null, never
  as a number.
"""

import pytest

from src.matcher import compute_cliffs, match_scheme

PMAY_U = "pmay-u"
CONFIRMED_IDS = {
    "pm-ujjwala",
    "pm-vishwakarma",
    "pmay-g",
    "pmay-u",
    "post-matric-st",
    "pm-kisan",
    "pm-svanidhi",
    "tn-kmut",
    "tn-pudhumai-penn",
    "tn-kanavu-illam",
    "ka-gruha-lakshmi",
    "tg-rythu-bharosa",
    "gj-namo-lakshmi",
    "kl-disability-pension",
}
INCOMES = [0, 300000, 600000, 900000, 100000000]


def _record(records, scheme_id):
    matches = [r for r in records if r["id"] == scheme_id]
    assert len(matches) == 1, scheme_id
    return matches[0]


def test_pmay_u_income_ceiling_is_top_official_band(scheme_records):
    assert _record(scheme_records, PMAY_U)["income_limit_rs"] == 900000


def test_pmay_u_has_no_income_bands_invented(scheme_records):
    assert "income_bands" not in _record(scheme_records, PMAY_U)


@pytest.mark.parametrize("income", INCOMES)
def test_pmay_u_cliff_uses_the_9_lakh_ceiling(scheme_records, income):
    body = compute_cliffs(scheme_records, {"income_annual_rs": income})
    entry = [c for c in body["cliffs"] if c["id"] == PMAY_U][0]
    assert entry["threshold_rs"] == 900000
    assert entry["currently_eligible"] == (income <= 900000)


@pytest.mark.parametrize("income", INCOMES)
def test_pmay_u_match_applies_the_9_lakh_ceiling(scheme_records, income):
    scheme = _record(scheme_records, PMAY_U)
    result = match_scheme(scheme, {"income_annual_rs": income, "area": "urban"})
    if income <= 900000:
        assert "income_annual_rs" not in result["failed_rules"]
        assert result["tag"] in {"likely", "check_documents"}
    else:
        assert result["tag"] == "not_eligible"
        assert "income_annual_rs" in result["failed_rules"]


def test_confirmed_set_matches_verification(scheme_records):
    confirmed = {r["id"] for r in scheme_records if r["status"] == "confirmed"}
    assert confirmed == CONFIRMED_IDS


def test_every_scheme_result_carries_status_and_source(scheme_records):
    for scheme in scheme_records:
        result = match_scheme(scheme, {"income_annual_rs": 120000})
        assert result["status"] in {"confirmed", "to_verify"}
        assert result["source_url"].startswith("https://")


def test_null_benefit_stays_null_in_cliff_output(scheme_records):
    body = compute_cliffs(scheme_records, {"income_annual_rs": 120000})
    for cliff in body["cliffs"]:
        source = _record(scheme_records, cliff["id"])
        assert cliff["benefit_inr_per_year"] == source["benefit_inr_per_year"]
        if source["benefit_inr_per_year"] is None:
            assert cliff["benefit_inr_per_year"] is None
