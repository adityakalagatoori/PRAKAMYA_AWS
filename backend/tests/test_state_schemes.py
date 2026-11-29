"""Tamil Nadu state schemes show only for Tamil Nadu and never as plain "likely"."""

TN = {"tn-kmut", "tn-pudhumai-penn", "tn-kanavu-illam"}
WOMAN = {
    "income_annual_rs": 100000, "age": 30, "gender": "female", "area": "rural",
    "has_ration_card": True,
    "documents_held": ["bpl_or_ration_card"],
}


def _results(call, profile):
    _, _, body, _ = call("POST", "/match", profile)
    return {r["id"]: r for r in body["results"]}


def test_state_schemes_hidden_without_a_state(call):
    assert not TN & set(_results(call, WOMAN))


def test_state_schemes_hidden_for_another_state(call):
    assert not TN & set(_results(call, dict(WOMAN, state="MH")))


def test_state_schemes_shown_for_tamil_nadu(call):
    found = _results(call, dict(WOMAN, state="TN"))
    assert TN <= set(found)
    assert len(found) == 11


def test_unchecked_conditions_never_give_likely(call):
    found = _results(call, dict(WOMAN, state="TN"))
    for scheme_id in TN:
        assert found[scheme_id]["tag"] == "check_documents"
        assert found[scheme_id]["extra_conditions_en"]


def test_kmut_income_ceiling(call):
    below = _results(call, dict(WOMAN, state="TN", income_annual_rs=249999))
    above = _results(call, dict(WOMAN, state="TN", income_annual_rs=250000))
    assert below["tn-kmut"]["tag"] == "check_documents"
    assert above["tn-kmut"]["tag"] == "not_eligible"


def test_kmut_on_income_screen_only_for_tamil_nadu(call):
    _, _, tn, _ = call("POST", "/cliff", dict(WOMAN, state="TN"))
    _, _, other, _ = call("POST", "/cliff", WOMAN)
    assert "tn-kmut" in {c["id"] for c in tn["cliffs"]}
    assert "tn-kmut" not in {c["id"] for c in other["cliffs"]}
