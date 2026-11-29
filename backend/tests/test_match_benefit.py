"""POST /match carries each scheme's benefit facts, never profile values."""

from src.schemes import get_schemes

# Distinctive income so it cannot collide with any scheme number.
ODD_INCOME = 123457


def _results(call, profile):
    status, _, body, text = call("POST", "/match", profile)
    assert status == 200
    return body, text


def _by_id(body, scheme_id):
    return next(r for r in body["results"] if r["id"] == scheme_id)


def test_pm_kisan_returns_confirmed_benefit_amount(call):
    body, _ = _results(call, {"income_annual_rs": 120000, "owns_land": True})
    r = _by_id(body, "pm-kisan")
    assert r["benefit_inr_per_year"] == 6000
    assert r["income_limit_rs"] is None


def test_scheme_with_null_benefit_returns_null(call):
    body, _ = _results(call, {"income_annual_rs": 120000})
    r = _by_id(body, "pm-ujjwala")
    assert r["benefit_inr_per_year"] is None


def test_benefit_fields_match_scheme_data(call):
    body, _ = _results(call, {"income_annual_rs": 120000})
    for scheme in [s for s in get_schemes() if s["level"] == "central"]:
        r = _by_id(body, scheme["id"])
        assert r["benefit_inr_per_year"] == scheme["benefit_inr_per_year"]
        assert r["benefit_text_en"] == scheme["benefit_text_en"]
        assert r["benefit_text_hi"] == scheme["benefit_text_hi"]
        assert r["income_limit_rs"] == scheme["income_limit_rs"]
        assert r["benefit_text_en"] and r["benefit_text_hi"]


def test_income_limit_returned_for_scheme_with_ceiling(call):
    body, _ = _results(call, {"income_annual_rs": 120000})
    assert _by_id(body, "post-matric-sc")["income_limit_rs"] == 250000


def test_profile_income_never_appears_in_match_body(call):
    _, text = _results(call, {"income_annual_rs": ODD_INCOME, "owns_land": True})
    assert str(ODD_INCOME) not in text
