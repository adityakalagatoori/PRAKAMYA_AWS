"""Regression: an official income ceiling must affect the match tag, not only the cliff view."""

from src.matcher import match_scheme


def _scheme(limit):
    return {
        "id": "test-scheme",
        "name_en": "Test",
        "name_hi": "परीक्षण",
        "status": "to_verify",
        "source_url": "https://example.gov.in/test",
        "source_clause": "test clause",
        "last_checked": "2026-11-21",
        "rules": [],
        "documents": [],
        "income_limit_rs": limit,
    }


def test_income_above_limit_is_not_eligible():
    result = match_scheme(_scheme(250000), {"income_annual_rs": 250001})
    assert result["tag"] == "not_eligible"
    assert "income_annual_rs" in result["failed_rules"]


def test_income_at_limit_is_eligible():
    result = match_scheme(_scheme(250000), {"income_annual_rs": 250000})
    assert result["tag"] == "likely"
    assert result["failed_rules"] == []


def test_no_limit_means_no_income_check():
    result = match_scheme(_scheme(None), {"income_annual_rs": 99999999})
    assert result["tag"] == "likely"
