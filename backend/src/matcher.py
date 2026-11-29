"""Pure matching functions: rule evaluation, tags, missing documents and cliffs.

No I/O. Inputs are validated scheme records and validated profiles. A profile
field that is absent means "unknown" for any rule that tests it.
"""

from urllib.parse import quote, urlparse


def evaluate_rule(rule, profile):
    """Return True, False, or None (unknown: profile field missing)."""
    value = profile.get(rule["field"])
    if value is None:
        return None
    op = rule["op"]
    expected = rule["value"]
    if op == "eq":
        return value == expected
    if op == "neq":
        return value != expected
    if op == "lte":
        return value <= expected
    if op == "gte":
        return value >= expected
    if op == "in":
        return value in expected
    raise ValueError("unsupported rule op")


def missing_documents(scheme, profile):
    held = set(profile.get("documents_held") or [])
    return [
        {
            "code": doc["code"],
            "name_en": doc["name_en"],
            "name_hi": doc["name_hi"],
            "where_en": doc["where_en"],
            "where_hi": doc["where_hi"],
        }
        for doc in scheme["documents"]
        if doc["code"] not in held
    ]


def source_fragment(scheme):
    """Return a text-fragment link to the verified quote, or None.

    Only for confirmed schemes with a quote on an https .gov.in or .nic.in host.
    """
    quote_text = scheme.get("source_quote")
    if scheme["status"] != "confirmed" or not quote_text:
        return None
    parts = urlparse(scheme["source_url"])
    host = parts.hostname or ""
    if parts.scheme != "https" or not host.endswith((".gov.in", ".nic.in")):
        return None
    return scheme["source_url"] + "#:~:text=" + quote(quote_text, safe="")


def match_scheme(scheme, profile):
    """Build one /match result entry for a scheme."""
    outcomes = [evaluate_rule(rule, profile) for rule in scheme["rules"]]

    failed = []
    for rule, outcome in zip(scheme["rules"], outcomes):
        if outcome is False and rule["field"] not in failed:
            failed.append(rule["field"])

    # An official income ceiling is an eligibility rule too. Income is always
    # provided (validated as required), so this check is always known.
    limit = scheme.get("income_limit_rs")
    if limit is not None and profile["income_annual_rs"] > limit:
        failed.append("income_annual_rs")

    missing = missing_documents(scheme, profile)

    if failed:
        tag = "not_eligible"
    elif any(outcome is None for outcome in outcomes) or missing or scheme.get("needs_manual_check"):
        tag = "check_documents"
    else:
        tag = "likely"

    return {
        "id": scheme["id"],
        "name_en": scheme["name_en"],
        "name_hi": scheme["name_hi"],
        "tag": tag,
        "status": scheme["status"],
        "source_url": scheme["source_url"],
        "document_url": scheme.get("document_url"),
        "source_clause": scheme["source_clause"],
        "last_checked": scheme["last_checked"],
        "missing_documents": missing,
        "failed_rules": failed,
        # Conditions the form cannot test, shown to the user as "Also check".
        "needs_manual_check": [dict(item) for item in scheme.get("needs_manual_check", [])],
        "source_quote": scheme.get("source_quote"),
        "source_fragment": source_fragment(scheme),
        "level": scheme.get("level", "central"),
        # Conditions the form cannot check; shown to the user next to the result.
        "extra_conditions_en": scheme.get("extra_conditions_en"),
        "extra_conditions_hi": scheme.get("extra_conditions_hi"),
        # Scheme facts only (from data/schemes), never profile values.
        "benefit_inr_per_year": scheme.get("benefit_inr_per_year"),
        "benefit_text_en": scheme.get("benefit_text_en"),
        "benefit_text_hi": scheme.get("benefit_text_hi"),
        "income_limit_rs": scheme.get("income_limit_rs"),
    }


def cliff_for(scheme, profile):
    """Build one cliff entry. Caller must ensure scheme["income_limit_rs"] is set."""
    income = profile["income_annual_rs"]
    threshold = scheme["income_limit_rs"]
    return {
        "id": scheme["id"],
        "name_en": scheme["name_en"],
        "name_hi": scheme["name_hi"],
        "threshold_rs": threshold,
        "status": scheme["status"],
        "source_url": scheme["source_url"],
        "document_url": scheme.get("document_url"),
        "source_clause": scheme["source_clause"],
        "currently_eligible": income <= threshold,
        "benefit_inr_per_year": scheme["benefit_inr_per_year"],
        "headroom_rs": threshold - income,
    }


def stacked_loss(cliffs):
    """Sum of benefits lost if income rises past each currently-eligible threshold.

    Returns None if any of those benefit amounts is unknown. Returns 0 if none apply.
    """
    amounts = [c["benefit_inr_per_year"] for c in cliffs if c["currently_eligible"]]
    if any(amount is None for amount in amounts):
        return None
    return sum(amounts)


def compute_cliffs(schemes, profile):
    """Build the /cliff response body."""
    cliffs = [
        cliff_for(scheme, profile)
        for scheme in schemes
        if scheme["income_limit_rs"] is not None
    ]
    return {
        "current_income_rs": profile["income_annual_rs"],
        "cliffs": cliffs,
        "stacked_loss_rs": stacked_loss(cliffs),
    }


DISCLAIMER = "यह केवल सूचना है। अंतिम पात्रता आधिकारिक विभाग तय करता है।"

_APPLIES_TAGS = frozenset({"likely", "check_documents"})

# Fixed verdict templates. Scheme names are taken from the scheme data, never from input.
_VERDICT_TEMPLATES = {
    "hi": {
        "both_apply": "दोनों योजनाएँ लागू हो सकती हैं।",
        "same": "दोनों योजनाओं का परिणाम एक जैसा है।",
        "one_not_eligible": "{no} आपकी जानकारी के अनुसार पात्र नहीं लगती; {yes} लागू हो सकती है।",
        "docs_differ": "{ready} के लिए सभी ज्ञात शर्तें पूरी होती हैं; {pending} के लिए दस्तावेज़ या जानकारी की जाँच बाकी है।",
    },
    "en": {
        "both_apply": "Both schemes may apply.",
        "same": "Both schemes give the same result.",
        "one_not_eligible": "{no} does not appear to apply to you based on the information given; {yes} may apply.",
        "docs_differ": "{ready}: all known conditions are met; {pending}: documents or information still need to be checked.",
    },
}


def _applies(entry):
    return entry["tag"] in _APPLIES_TAGS


def compare_entries(a_entry, b_entry, lang):
    """Return (only_a, only_b, changed, verdict_text) for two /match result entries.

    only_a / only_b: ids of the compared scheme that applies (likely or check_documents)
    while the other does not. changed: one entry when the two tags differ.
    The verdict is chosen from fixed templates only.
    """
    templates = _VERDICT_TEMPLATES["en" if lang == "en" else "hi"]
    name_key = "name_en" if lang == "en" else "name_hi"
    a_name, b_name = a_entry[name_key], b_entry[name_key]
    a_tag, b_tag = a_entry["tag"], b_entry["tag"]

    only_a = [a_entry["id"]] if _applies(a_entry) and not _applies(b_entry) else []
    only_b = [b_entry["id"]] if _applies(b_entry) and not _applies(a_entry) else []
    changed = []
    if a_tag != b_tag:
        changed.append({"id": a_entry["id"], "from_tag": a_tag, "to_tag": b_tag})

    if a_tag == "likely" and b_tag == "likely":
        verdict = templates["both_apply"]
    elif a_tag == b_tag:
        verdict = templates["same"]
    elif a_tag == "not_eligible" or b_tag == "not_eligible":
        if a_tag == "not_eligible":
            no_name, yes_name = a_name, b_name
        else:
            no_name, yes_name = b_name, a_name
        verdict = templates["one_not_eligible"].format(no=no_name, yes=yes_name)
    else:
        # Both apply but one is still pending documents or unknown rules.
        if a_tag == "likely":
            ready, pending = a_name, b_name
        else:
            ready, pending = b_name, a_name
        verdict = templates["docs_differ"].format(ready=ready, pending=pending)
    return only_a, only_b, changed, verdict
