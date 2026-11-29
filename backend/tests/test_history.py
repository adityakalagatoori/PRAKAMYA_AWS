"""Change history: fakes only, no AWS and no network."""

import hashlib
import io
import json
import logging
import re
from datetime import datetime, timezone
from pathlib import Path

import pytest
from botocore.exceptions import ClientError

from src import handler, history, watch_handler
from src.schemes import get_schemes

TEMPLATE = Path(__file__).resolve().parents[2] / "infra" / "template.yaml"
PDF_OLD = b"%PDF-1.4 old"
PDF_NEW = b"%PDF-1.4 new"
URL = "https://static.pib.gov.in/doc.pdf"
TOPIC = "arn:aws:sns:ap-southeast-2:000000000000:alerts"
TABLE = "history-table"
NOW = datetime(2026, 11, 28, 6, 0, 5, tzinfo=timezone.utc)
ALLOWED_ATTRS = {"pk", "sk", "scheme_id", "checked_at", "status", "changed", "hash", "expires_at"}


class FakeDynamo:
    def __init__(self):
        self.items = []
        self.queries = []
        self.broken = False
        self.put_attempts = 0

    def _fail(self, operation):
        raise ClientError({"Error": {"Code": "ResourceNotFoundException",
                                     "Message": "arn:aws:dynamodb:secret"}}, operation)

    def put_item(self, TableName, Item):
        self.put_attempts += 1
        if self.broken:
            self._fail("PutItem")
        assert TableName == TABLE
        self.items.append(Item)

    def query(self, **kwargs):
        if self.broken:
            self._fail("Query")
        self.queries.append(kwargs)
        newest = sorted(self.items, key=lambda i: i["sk"]["S"],
                        reverse=not kwargs["ScanIndexForward"])
        return {"Items": newest[: kwargs["Limit"]]}


class FakeS3:
    def __init__(self):
        self.objects = {}

    def get_object(self, Bucket, Key):
        if Key not in self.objects:
            raise ClientError({"Error": {"Code": "NoSuchKey"}}, "GetObject")
        return {"Body": io.BytesIO(self.objects[Key])}

    def put_object(self, Bucket, Key, Body, **kwargs):
        self.objects[Key] = Body


class FakeSNS:
    def __init__(self):
        self.sent = []

    def publish(self, **kwargs):
        self.sent.append(kwargs)


@pytest.fixture
def world(monkeypatch):
    """A watcher run over three schemes: two documents and one with no check."""
    s3, sns, dynamo = FakeS3(), FakeSNS(), FakeDynamo()
    clients = {"s3": s3, "sns": sns, "dynamodb": dynamo}
    pages = {}
    monkeypatch.setenv("WATCH_BUCKET", "bucket")
    monkeypatch.setenv("ALERT_TOPIC_ARN", TOPIC)
    monkeypatch.setenv("HISTORY_TABLE", TABLE)
    monkeypatch.setattr(watch_handler.boto3, "client", lambda name, **kwargs: clients[name])
    schemes = [{"id": i, "source_url": URL} for i in ("pmay-g", "pmay-u", "tn-kmut")]
    monkeypatch.setattr(watch_handler, "get_schemes", lambda: schemes)
    reference = hashlib.sha256(PDF_OLD).hexdigest()
    monkeypatch.setattr(watch_handler, "WATCH_DOCUMENTS", {
        i: {"url": URL + "?" + i, "reference_sha256": reference} for i in ("pmay-g", "pmay-u")})
    monkeypatch.setattr(watch_handler, "ANCHORS", {})
    monkeypatch.setattr(watch_handler, "fetch_bytes", lambda url, **k: pages[url.split("?")[1]])

    def run(g=PDF_OLD, u=None):
        pages.update({"pmay-g": g, "pmay-u": u})
        return watch_handler.lambda_handler({}, None)

    return run, dynamo, sns, s3


def _by_scheme(items):
    return {i["scheme_id"]["S"]: i for i in items}


def test_run_records_every_scheme_including_failures(world):
    run, dynamo, _, _ = world
    run(g=PDF_NEW, u=None)
    items = _by_scheme(dynamo.items)
    assert set(items) == {"pmay-g", "pmay-u", "tn-kmut"}
    assert items["pmay-g"]["status"] == {"S": "changed"}
    assert items["pmay-g"]["changed"] == {"BOOL": True}
    assert items["pmay-g"]["hash"] == {"S": hashlib.sha256(PDF_NEW).hexdigest()[:12]}
    assert items["pmay-u"]["status"] == {"S": "fetch_failed"}
    assert items["tn-kmut"]["status"] == {"S": "no_anchor"}
    for failed in ("pmay-u", "tn-kmut"):
        assert "hash" not in items[failed] and "changed" not in items[failed]
    for item in dynamo.items:
        assert set(item) <= ALLOWED_ATTRS
        assert item["pk"] == {"S": "check"}


def test_failed_check_does_not_repeat_the_last_good_hash(world):
    run, dynamo, _, s3 = world
    run(u=PDF_OLD)
    dynamo.items.clear()
    run(u=None)
    assert json.loads(s3.objects["watch/pmay-u.json"])["sha256"]  # state keeps it
    item = _by_scheme(dynamo.items)["pmay-u"]
    assert "hash" not in item and "changed" not in item


def test_item_times_ttl_and_baseline():
    state = {"status": "baseline", "sha256": "a" * 64, "changed": False,
             "clause_text": "official text that must not be stored"}
    item = history.make_item("pm-kisan", state, NOW)
    assert item["checked_at"] == {"S": "2026-11-28T06:00:05Z"}
    assert item["sk"] == {"S": "2026-11-28T06:00:05Z#pm-kisan"}
    assert int(item["expires_at"]["N"]) - int(NOW.timestamp()) == 90 * 86400
    assert item["hash"] == {"S": "a" * 12}
    assert "changed" not in item  # nothing to compare with
    assert "official text" not in json.dumps(item)


def test_dynamodb_failure_does_not_stop_run_state_or_alerts(world, caplog):
    run, dynamo, sns, s3 = world
    dynamo.broken = True
    caplog.set_level(logging.INFO)
    result = run(g=PDF_NEW)
    assert result == {"checked": 3, "changed": ["pmay-g"], "failed": ["pmay-u", "tn-kmut"]}
    assert len(sns.sent) == 1
    assert {"watch/pmay-g.json", "watch/pmay-u.json"} <= set(s3.objects)
    assert dynamo.put_attempts == 1  # gives up for this run after one failure
    assert "history=failed" in caplog.text
    assert "arn:aws:dynamodb" not in caplog.text


def test_client_creation_failure_is_swallowed(world, monkeypatch):
    run, _, sns, _ = world

    def boom():
        raise RuntimeError("no client")

    monkeypatch.setattr(history, "_client", boom)
    assert run(g=PDF_NEW)["checked"] == 3
    assert len(sns.sent) == 1


def test_next_run_tries_again_after_a_failure(world):
    run, dynamo, _, _ = world
    dynamo.broken = True
    run()
    dynamo.broken = False
    run()
    assert len(dynamo.items) == 3


def test_without_table_nothing_is_written(world, monkeypatch):
    run, dynamo, _, _ = world
    monkeypatch.delenv("HISTORY_TABLE")
    run()
    assert dynamo.put_attempts == 0


def test_client_has_short_timeouts(monkeypatch):
    seen = {}
    monkeypatch.setattr(history.boto3, "client", lambda name, config: seen.update(config=config))
    history._client()
    assert seen["config"].connect_timeout <= 2 and seen["config"].read_timeout <= 2
    assert seen["config"].retries["total_max_attempts"] <= 2


def _store(dynamo, scheme_id, minute, state):
    dynamo.items.append(history.make_item(scheme_id, state, NOW.replace(minute=minute)))


def test_get_history_returns_newest_first_with_public_fields_only(world, call):
    _, dynamo, _, _ = world
    _store(dynamo, "pm-kisan", 1, {"status": "unchanged", "sha256": "b" * 64, "changed": False})
    _store(dynamo, "pmay-g", 2, {"status": "fetch_failed"})
    dynamo.items[0]["email"] = {"S": "someone@example.com"}  # must never be passed through
    status, _, body, raw = call("GET", "/history")
    assert status == 200
    assert [e["scheme_id"] for e in body["entries"]] == ["pmay-g", "pm-kisan"]
    assert set(body["entries"][0]) == {"scheme_id", "name_en", "name_hi", "level",
                                       "checked_at", "status", "changed", "hash"}
    assert body["entries"][0]["changed"] is None and body["entries"][0]["hash"] is None
    assert body["entries"][1]["changed"] is False and body["entries"][1]["hash"] == "b" * 12
    assert body["entries"][1]["name_en"]
    assert body["central_total"] == sum(1 for s in get_schemes() if s["level"] == "central")
    assert body["retention_days"] == 90
    assert "someone@example.com" not in raw
    query = dynamo.queries[0]
    assert query["ScanIndexForward"] is False and query["Limit"] == history.RECENT_LIMIT


def test_get_history_is_bounded_and_skips_malformed_items(world, call):
    _, dynamo, _, _ = world
    for minute in range(60):
        _store(dynamo, "pm-kisan", minute, {"status": "fetch_failed"})
    dynamo.items.append({"pk": {"S": "check"}, "sk": {"S": "9999"},
                         "scheme_id": {"S": "<script>"}, "status": {"S": "unchanged"}})
    _, _, body, _ = call("GET", "/history")
    assert len(body["entries"]) == history.RECENT_LIMIT - 1


def test_get_history_empty(world, call):
    assert call("GET", "/history")[2]["entries"] == []


def test_get_history_503_when_unreadable(world, call, caplog):
    _, dynamo, _, _ = world
    dynamo.broken = True
    status, _, body, raw = call("GET", "/history")
    assert (status, body) == (503, {"error": "service_unavailable"})
    assert "arn:aws" not in raw and "arn:aws" not in caplog.text


def test_get_history_503_when_not_configured(call, monkeypatch):
    monkeypatch.delenv("HISTORY_TABLE", raising=False)
    assert call("GET", "/history")[0] == 503


def test_history_is_get_only(call):
    assert call("POST", "/history", body={})[0] == 404


def _block(name):
    """The text of one top-level resource in the template."""
    text = TEMPLATE.read_text(encoding="utf-8")
    match = re.search(rf"^  {name}:\n(.*?)(?=^  [A-Za-z#]|^[A-Za-z])", text, re.M | re.S)
    return match.group(1)


def test_template_table_is_on_demand_encrypted_and_expiring():
    table = _block("HistoryTable")
    assert "BillingMode: PAY_PER_REQUEST" in table
    assert "SSEEnabled: true" in table
    assert re.search(r"AttributeName: expires_at\s+Enabled: true", table)


@pytest.mark.parametrize("function, action", [
    ("WatchFunction", "dynamodb:PutItem"),
    ("MatcherFunction", "dynamodb:Query"),
])
def test_template_least_privilege(function, action):
    block = _block(function)
    assert re.findall(r"dynamodb:[A-Za-z*]+", block) == [action]
    assert "HISTORY_TABLE: !Ref HistoryTable" in block
    assert "DynamoDBCrudPolicy" not in block and "DynamoDBReadPolicy" not in block
