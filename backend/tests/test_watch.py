"""Rule Watch tests. No network: fetch_page is only exercised on paths that return before any socket opens."""

import json
import urllib.request

import pytest

from src import watch
from src.watch import (
    ANCHORS,
    clause_hash,
    compare,
    extract_clause,
    fetch_page,
    staged_source,
)
from pathlib import Path

SCHEMES_DIR = Path(__file__).resolve().parents[2] / "data" / "schemes"

PAGE = (
    "Eligibility.   Cultivable land in family name,\n\n  no size cap.  "
    "Applicants must hold valid documents. Other text follows here."
)


def test_hash_stable_across_whitespace_changes():
    a = "Cultivable land in family name, no size cap."
    b = "  Cultivable   land\tin family\n name,  no size cap.  "
    assert clause_hash(a) == clause_hash(b)


def test_hash_is_hex_sha256():
    digest = clause_hash("abc")
    assert len(digest) == 64
    assert all(c in "0123456789abcdef" for c in digest)


def test_one_word_edit_changes_hash():
    before = "Cultivable land in family name, no size cap."
    after = "Cultivable land in joint name, no size cap."
    assert clause_hash(before) != clause_hash(after)


def test_extract_is_case_insensitive_and_whitespace_tolerant():
    clause = extract_clause(PAGE, "cultivable   LAND in family")
    assert clause is not None
    assert clause.startswith("Cultivable land in family name, no size cap.")


def test_extract_returns_span_length_limit():
    clause = extract_clause(PAGE, "Cultivable land", span_chars=20)
    assert clause == "Cultivable land in f"


def test_extract_returns_none_when_anchor_missing():
    assert extract_clause(PAGE, "Income limit Rs 2 lakh") is None


def test_extract_returns_none_for_empty_anchor():
    assert extract_clause(PAGE, "   ") is None


def test_compare_baseline_when_no_previous():
    rec = compare(None, PAGE, "Cultivable land", "2026-11-22")
    assert rec["status"] == "baseline"
    assert rec["changed"] is False
    assert rec["sha256"] == clause_hash(rec["clause_text"])
    assert rec["checked_at"] == "2026-11-22"


def test_compare_unchanged():
    prev = compare(None, PAGE, "Cultivable land", "2026-11-21")
    rec = compare(prev, PAGE.replace("  ", " "), "Cultivable land", "2026-11-22")
    assert rec["status"] == "unchanged"
    assert rec["changed"] is False


def test_compare_changed_on_one_word_edit():
    prev = compare(None, PAGE, "Cultivable land", "2026-11-21")
    edited = PAGE.replace("family name", "joint name")
    rec = compare(prev, edited, "Cultivable land", "2026-11-22")
    assert rec["status"] == "changed"
    assert rec["changed"] is True
    assert rec["sha256"] != prev["sha256"]


def test_compare_anchor_not_found():
    prev = compare(None, PAGE, "Cultivable land", "2026-11-21")
    rec = compare(prev, PAGE, "Income limit Rs 2 lakh", "2026-11-22")
    assert rec["status"] == "anchor_not_found"
    assert rec["changed"] is False
    assert rec["sha256"] is None
    assert rec["clause_text"] is None


def test_compare_fetch_failed():
    prev = compare(None, PAGE, "Cultivable land", "2026-11-21")
    rec = compare(prev, None, "Cultivable land", "2026-11-22")
    assert rec["status"] == "fetch_failed"
    assert rec["changed"] is False
    assert rec["sha256"] is None


def test_compare_previous_without_hash_is_baseline():
    failed = compare(None, None, "Cultivable land", "2026-11-21")
    rec = compare(failed, PAGE, "Cultivable land", "2026-11-22")
    assert rec["status"] == "baseline"
    assert rec["changed"] is False


@pytest.mark.parametrize(
    "url",
    [
        "https://example.com/scheme.html",
        "https://gov.in.evil.example/x",
        "https://evilgov.in.example.com/",
        "https://pmkisan.gov.in.attacker.net/",
        "ftp://pmkisan.gov.in/file",
        "file:///etc/passwd",
        "https:///nohost",
        "not a url",
        "",
        None,
    ],
)
def test_fetch_page_rejects_disallowed_urls_without_network(monkeypatch, url):
    def no_network(*args, **kwargs):
        raise AssertionError("network must not be touched for disallowed URLs")

    monkeypatch.setattr(urllib.request, "build_opener", no_network)
    monkeypatch.setattr(urllib.request, "urlopen", no_network)
    assert fetch_page(url, env={}) is None


def test_host_check_accepts_gov_and_nic_hosts():
    assert watch._is_allowed_url("https://pmkisan.gov.in/", {})
    assert watch._is_allowed_url("http://pmaymis.nic.in/page", {})
    assert not watch._is_allowed_url("https://gov.in/", {})


def test_host_check_accepts_only_configured_staging_base():
    env = {"WATCH_STAGING_BASE": "https://staging.example.org/rules"}
    assert watch._is_allowed_url("https://staging.example.org/rules/pm-kisan.html", env)
    assert not watch._is_allowed_url("https://other.example.org/rules/pm-kisan.html", env)
    assert not watch._is_allowed_url("http://staging.example.org/rules/pm-kisan.html", env)


def test_staged_source_builds_url_from_env():
    env = {"WATCH_STAGING_BASE": "https://staging.example.org/rules/"}
    assert staged_source("pm-kisan", env) == "https://staging.example.org/rules/pm-kisan.html"


def test_staged_source_none_without_env():
    assert staged_source("pm-kisan", {}) is None


def test_staged_source_rejects_bad_scheme_id():
    env = {"WATCH_STAGING_BASE": "https://staging.example.org"}
    assert staged_source("../etc", env) is None
    assert staged_source("PM-KISAN", env) is None


def test_anchors_are_verbatim_from_scheme_clauses():
    for path in sorted(SCHEMES_DIR.glob("*.json")):
        record = json.loads(path.read_text(encoding="utf-8"))
        anchor = ANCHORS.get(record["id"])
        if anchor is None:
            continue
        clause = " ".join(record["source_clause"].split())
        assert anchor in clause, f"anchor for {record['id']} not in its source_clause"


def test_anchors_only_reference_known_schemes():
    known = {json.loads(p.read_text(encoding="utf-8"))["id"] for p in SCHEMES_DIR.glob("*.json")}
    assert set(ANCHORS) <= known
