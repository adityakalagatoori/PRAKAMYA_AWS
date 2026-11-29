"""Show Me The Source: verified quotes and text-fragment links in /match results."""

import pytest

from src.matcher import match_scheme
from src.schemes import SchemeDataError, _validate_record

QUOTE = "The adult woman must belong to a poor household based on submission of a deprivation declaration (as per prescribed format)."


def _scheme(status="confirmed", quote=QUOTE, url="https://pmuy.gov.in"):
    record = {
        "id": "test-scheme",
        "name_en": "Test",
        "name_hi": "परीक्षण",
        "status": status,
        "source_url": url,
        "source_clause": "test clause",
        "last_checked": "2026-11-21",
        "rules": [],
        "documents": [],
    }
    if quote is not None:
        record["source_quote"] = quote
    return record


def _full_record(**overrides):
    record = {
        "id": "test-scheme",
        "name_en": "Test",
        "name_hi": "परीक्षण",
        "level": "central",
        "state": None,
        "benefit_text_en": "Benefit",
        "benefit_text_hi": "लाभ",
        "benefit_inr_per_year": None,
        "income_limit_rs": None,
        "status": "to_verify",
        "source_url": "https://pmuy.gov.in",
        "source_clause": "test clause",
        "last_checked": "2026-11-21",
        "rules": [],
        "documents": [],
    }
    record.update(overrides)
    return record


PROFILE = {"income_annual_rs": 100000}


def test_null_quote_gives_null_fragment():
    result = match_scheme(_scheme(quote=None), PROFILE)
    assert result["source_quote"] is None
    assert result["source_fragment"] is None


def test_confirmed_scheme_with_quote_gives_fragment():
    result = match_scheme(_scheme(status="confirmed"), PROFILE)
    assert result["source_quote"] == QUOTE
    assert result["source_fragment"] is not None
    assert "#:~:text=" in result["source_fragment"]
    assert result["source_fragment"].startswith("https://pmuy.gov.in#:~:text=")
    assert " " not in result["source_fragment"]


def test_to_verify_scheme_gives_null_fragment():
    result = match_scheme(_scheme(status="to_verify"), PROFILE)
    assert result["source_quote"] == QUOTE
    assert result["source_fragment"] is None


def test_non_gov_host_gives_null_fragment():
    result = match_scheme(_scheme(status="confirmed", url="https://example.com"), PROFILE)
    assert result["source_fragment"] is None


def test_overlong_quote_is_rejected_by_validation():
    long_quote = "a" * 400
    with pytest.raises(SchemeDataError):
        _validate_record(_full_record(source_quote=long_quote), "test-scheme")


def test_empty_quote_is_rejected_by_validation():
    with pytest.raises(SchemeDataError):
        _validate_record(_full_record(source_quote="   "), "test-scheme")


def test_quote_is_optional_in_validation():
    _validate_record(_full_record(), "test-scheme")
    _validate_record(_full_record(source_quote=None), "test-scheme")
    _validate_record(_full_record(source_quote=QUOTE), "test-scheme")
