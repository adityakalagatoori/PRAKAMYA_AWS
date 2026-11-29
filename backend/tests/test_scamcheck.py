"""Scam check: seed messages, link rules, validation and privacy."""

import hashlib
import json
import logging
from pathlib import Path

import pytest

from src.scamcheck import check_message, find_links
from src.schemes import get_schemes
from src.watch import compare_document
from src.watch_handler import keep_last_good

SAMPLES = json.loads(
    (Path(__file__).resolve().parents[2] / "web" / "scam_samples.json").read_text(encoding="utf-8")
)["samples"]


# web/scam_samples.json predates ASKS_BANK_CARD; that code is allowed as an extra.
NEW_CODES = {"ASKS_BANK_CARD"}


@pytest.mark.parametrize("sample", SAMPLES, ids=[s["id"] for s in SAMPLES])
def test_seed_message(sample):
    result = check_message(sample["text"], get_schemes())
    found = {s["code"] for s in result["signals"]}
    expected = set(sample["expected_signals"])
    assert expected <= found
    assert found - expected <= NEW_CODES
    assert result["level"] == sample["expected_level"]


def test_result_never_says_safe():
    result = check_message("hello")
    assert result["level"] == "no_signs"
    assert "never confirms that a message is safe" in result["disclaimer_en"]


@pytest.mark.parametrize("url,kind", [
    ("https://pmkisan.gov.in/x", "official"),
    ("https://scholarships.gov.in", "official"),
    ("https://x.nic.in", "official"),
    ("https://pmkisan.gov.in.example", "lookalike"),
    ("https://notgov.in", "lookalike"),
    ("https://evil.example\\@pmkisan.gov.in", "not_official"),
    ("https://pmkisan.gov.in@evil.example", "disguised"),
    ("http://192.168.1.10/pay", "ip_address"),
    ("https://xn--pmkisan-abc.in", "lookalike"),
    ("bit.ly/abc", "shortened"),
    ("www.somesite.com", "not_official"),
])
def test_link_kinds(url, kind):
    links, _ = find_links("see " + url)
    assert [link["kind"] for link in links] == [kind], links


def test_email_and_missing_space_are_not_links():
    assert find_links("write to factcheck@pib.gov.in")[0] == []
    assert find_links("pay the fee.Thank you")[0] == []


def test_long_hostile_input_is_quick():
    for text in ("a." * 500, "http://" + "a" * 990, "otp share " * 100, "1," * 500):
        check_message(text[:1000])


def test_route_does_not_echo_or_log_the_message(call, caplog):
    message = "my neighbour Ramesh says send OTP 482913 now"
    with caplog.at_level(logging.DEBUG):
        status, headers, body, text = call("POST", "/scamcheck", {"text": message})
    assert status == 200 and body["level"] == "danger"
    assert headers["Cache-Control"] == "no-store"
    for fragment in ("Ramesh", "482913"):
        assert fragment not in text and fragment not in caplog.text


@pytest.mark.parametrize("payload", [
    {}, {"text": ""}, {"text": "   "}, {"text": 5}, {"text": "x" * 1001}, {"text": "a", "name": "b"}, [1],
])
def test_route_rejects_bad_input(call, payload):
    status, _, body, _ = call("POST", "/scamcheck", payload)
    assert status == 400 and "error" in body


def test_failed_watch_keeps_last_good_record():
    good = {"status": "baseline", "sha256": "abc", "clause_text": "x", "checked_at": "2026-11-28"}
    stored = keep_last_good(None, good)
    assert stored["last_ok_at"] == "2026-11-28"
    failed = {"status": "fetch_failed", "sha256": None, "clause_text": None,
              "checked_at": "2026-11-29", "changed": False}
    kept = keep_last_good(stored, failed)
    assert kept["sha256"] == "abc" and kept["last_ok_at"] == "2026-11-28"
    assert kept["checked_at"] == "2026-11-29"


def test_document_fingerprint_check():
    pdf = b"%PDF-1.7 sample"
    reference = hashlib.sha256(pdf).hexdigest()
    assert compare_document(pdf, reference, "2026-11-28")["status"] == "unchanged"
    assert compare_document(pdf + b"!", reference, "2026-11-28")["changed"] is True
    for bad in (None, b"<html>blocked</html>"):
        state = compare_document(bad, reference, "2026-11-28")
        assert state["status"] == "fetch_failed" and state["changed"] is False
