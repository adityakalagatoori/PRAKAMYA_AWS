"""Scheme data validity: every file parses and meets the contract."""

import json
import re
from urllib.parse import urlparse

import pytest

from conftest import SCHEMES_DIR
from src.schemes import load_schemes_from_dir

ALLOWED_OPS = {"eq", "neq", "lte", "gte", "in"}
ALLOWED_STATUS = {"confirmed", "to_verify"}
FILES = sorted(SCHEMES_DIR.glob("*.json"))


def _load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def test_scheme_files_exist():
    assert FILES, "no scheme files found in data/schemes"


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_file_parses_as_json(path):
    _load(path)


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_id_equals_filename(path):
    assert _load(path)["id"] == path.stem


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_source_url_is_https_on_gov_or_nic_domain(path):
    parts = urlparse(_load(path)["source_url"])
    assert parts.scheme == "https"
    host = parts.hostname or ""
    assert host.endswith(".gov.in") or host.endswith(".nic.in"), host


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_status_in_allowed_set(path):
    assert _load(path)["status"] in ALLOWED_STATUS


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_rule_ops_in_allowed_set(path):
    for rule in _load(path)["rules"]:
        assert rule["op"] in ALLOWED_OPS
        assert set(rule) == {"field", "op", "value"}


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_last_checked_is_iso_date(path):
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", _load(path)["last_checked"])


def test_loader_accepts_directory_as_a_whole():
    records = load_schemes_from_dir(SCHEMES_DIR)
    assert len(records) == len(FILES)
    assert len({r["id"] for r in records}) == len(records)


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.name)
def test_every_scheme_has_an_https_document_link(path):
    parts = urlparse(_load(path)["document_url"])
    assert parts.scheme == "https"
    assert parts.hostname.endswith((".gov.in", ".nic.in")) or parts.hostname == "www.cgtmse.in"
