"""POST /match: each result carries its rule list and only the profile values those rules use."""

from src.schemes import get_schemes

PROFILE = {
    "state": "MH",
    "age": 52,
    "gender": "female",
    "category": "sc",
    "income_annual_rs": 120000,
    "area": "rural",
    "owns_land": True,
    "has_ration_card": True,
    "has_bank_account": False,
    "women_headed": True,
    "documents_held": ["land_record"],
    "lang": "hi",
}


def _match(call, profile):
    status, _, body, text = call("POST", "/match", profile)
    assert status == 200
    return body, text


def _scheme(scheme_id):
    return next(s for s in get_schemes() if s["id"] == scheme_id)


def test_every_result_has_rules_and_profile_fields(call):
    body, _ = _match(call, PROFILE)
    assert len(body["results"]) == len([s for s in get_schemes() if s["level"] == "central"])
    for r in body["results"]:
        assert isinstance(r["rules"], list)
        assert isinstance(r["profile_fields"], dict)


def test_rules_match_scheme_record_with_only_field_op_value(call):
    body, _ = _match(call, PROFILE)
    for r in body["results"]:
        scheme = _scheme(r["id"])
        expected = [{"field": x["field"], "op": x["op"], "value": x["value"]} for x in scheme["rules"]]
        assert r["rules"] == expected


def test_profile_fields_are_only_rule_fields_with_request_values(call):
    body, _ = _match(call, PROFILE)
    for r in body["results"]:
        used = {x["field"] for x in _scheme(r["id"])["rules"]}
        assert set(r["profile_fields"]) <= used
        for key, value in r["profile_fields"].items():
            assert value == PROFILE[key]


def test_pm_kisan_echoes_only_owns_land(call):
    body, _ = _match(call, PROFILE)
    r = next(x for x in body["results"] if x["id"] == "pm-kisan")
    assert r["rules"] == [{"field": "owns_land", "op": "eq", "value": True}]
    assert r["profile_fields"] == {"owns_land": True}


def test_income_is_not_echoed_even_with_an_income_ceiling(call):
    body, _ = _match(call, PROFILE)
    sc = next(x for x in body["results"] if x["id"] == "post-matric-sc")
    assert _scheme("post-matric-sc")["income_limit_rs"] == 250000
    assert "income_annual_rs" not in sc["profile_fields"]


def test_no_other_profile_value_is_echoed(call):
    body, text = _match(call, PROFILE)
    # Only keys a rule tests may appear as profile_fields.
    for r in body["results"]:
        assert "documents_held" not in r["profile_fields"]
        assert "lang" not in r["profile_fields"]
        assert "income_annual_rs" not in r["profile_fields"]
    # The only top-level keys are the results and the existing count.
    assert set(body) == {"results", "profile_echo_count"}
    assert body["profile_echo_count"] == len(PROFILE)
    # The request's own document list and language are not echoed anywhere.
    assert '"documents_held"' not in text
    assert '"lang"' not in text
