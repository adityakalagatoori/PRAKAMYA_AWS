"""POST /cliff: threshold math, headroom sign, stacked loss."""

import pytest

from src.matcher import compute_cliffs, stacked_loss

LIMIT = 250000  # post-matric-sc income_limit_rs in data/schemes


def _cliff(call, income, scheme_id="post-matric-sc"):
    status, _, body, _ = call("POST", "/cliff", {"income_annual_rs": income})
    assert status == 200
    matches = [c for c in body["cliffs"] if c["id"] == scheme_id]
    assert len(matches) == 1
    return body, matches[0]


def test_income_exactly_at_limit_is_eligible(call):
    _, c = _cliff(call, LIMIT)
    assert c["threshold_rs"] == LIMIT
    assert c["currently_eligible"] is True
    assert c["headroom_rs"] == 0


def test_one_rupee_above_limit_is_not_eligible(call):
    _, c = _cliff(call, LIMIT + 1)
    assert c["currently_eligible"] is False
    assert c["headroom_rs"] == -1


def test_headroom_positive_below_limit(call):
    _, c = _cliff(call, 120000)
    assert c["currently_eligible"] is True
    assert c["headroom_rs"] == 130000


@pytest.mark.parametrize("income", [0, 1, LIMIT - 1, LIMIT, LIMIT + 1, 5_000_000])
def test_headroom_sign_matches_eligibility(call, income):
    _, c = _cliff(call, income)
    assert (c["headroom_rs"] >= 0) == c["currently_eligible"]


def test_only_schemes_with_income_limit_are_listed(call, scheme_records):
    expected = {s["id"] for s in scheme_records if s["income_limit_rs"] is not None and s["level"] == "central"}
    _, _, body, _ = call("POST", "/cliff", {"income_annual_rs": 1})
    assert {c["id"] for c in body["cliffs"]} == expected
    assert expected, "expected at least one scheme with an income limit"


def test_cliff_entry_fields_and_status_passthrough(call):
    _, c = _cliff(call, 120000)
    assert set(c) == {
        "id", "name_en", "name_hi", "threshold_rs", "status", "source_url", "document_url",
        "source_clause", "currently_eligible", "benefit_inr_per_year", "headroom_rs",
    }
    assert c["status"] in {"confirmed", "to_verify"}
    assert c["source_url"].startswith("https://")


def test_stacked_loss_null_when_benefit_amount_unknown(call):
    # post-matric-sc has benefit_inr_per_year null, so the sum cannot be stated.
    body, _ = _cliff(call, 120000)
    assert body["stacked_loss_rs"] is None


def test_stacked_loss_zero_when_nothing_currently_eligible(call):
    body, _ = _cliff(call, 900001)
    assert body["stacked_loss_rs"] == 0


def _synthetic(scheme_id, limit, benefit):
    return {
        "id": scheme_id, "name_en": scheme_id, "name_hi": scheme_id,
        "income_limit_rs": limit, "status": "confirmed",
        "source_url": "https://" + scheme_id + ".gov.in", "source_clause": "clause",
        "benefit_inr_per_year": benefit,
    }


def test_stacked_loss_is_sum_when_all_amounts_known():
    schemes = [_synthetic("a", 300000, 1000), _synthetic("b", 200000, 2500)]
    result = compute_cliffs(schemes, {"income_annual_rs": 150000})
    assert result["stacked_loss_rs"] == 3500


def test_stacked_loss_ignores_schemes_already_lost():
    schemes = [_synthetic("a", 300000, 1000), _synthetic("b", 200000, None)]
    # At 250000, b is already lost, so its unknown amount must not make the total null.
    assert compute_cliffs(schemes, {"income_annual_rs": 250000})["stacked_loss_rs"] == 1000


def test_stacked_loss_null_if_any_eligible_amount_unknown():
    cliffs = [
        {"currently_eligible": True, "benefit_inr_per_year": 1000},
        {"currently_eligible": True, "benefit_inr_per_year": None},
    ]
    assert stacked_loss(cliffs) is None


@pytest.mark.parametrize("income", [0, 1, LIMIT, 100_000_000])
def test_income_boundaries_accepted(call, income):
    status, _, _, _ = call("POST", "/cliff", {"income_annual_rs": income})
    assert status == 200
