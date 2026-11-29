import hashlib
import io
import json
import logging

import pytest
from botocore.exceptions import ClientError

from src import watch_handler

PDF_OLD = b"%PDF-1.4 old"
PDF_NEW = b"%PDF-1.4 new"
URL = "https://static.pib.gov.in/doc.pdf"
TOPIC = "arn:aws:sns:ap-southeast-2:000000000000:alerts"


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
        self.broken = False

    def publish(self, **kwargs):
        if self.broken:
            raise ClientError({"Error": {"Code": "AuthorizationError", "Message": TOPIC}}, "Publish")
        self.sent.append(kwargs)


@pytest.fixture
def world(monkeypatch):
    s3, sns = FakeS3(), FakeSNS()
    page = {"data": PDF_OLD}
    monkeypatch.setenv("WATCH_BUCKET", "bucket")
    monkeypatch.setenv("ALERT_TOPIC_ARN", TOPIC)
    monkeypatch.setattr(watch_handler.boto3, "client", lambda name: {"s3": s3, "sns": sns}[name])
    monkeypatch.setattr(watch_handler, "get_schemes",
                        lambda: [{"id": "pmay-g", "source_url": URL}])
    monkeypatch.setattr(watch_handler, "WATCH_DOCUMENTS", {
        "pmay-g": {"url": URL, "reference_sha256": hashlib.sha256(PDF_OLD).hexdigest()}})
    monkeypatch.setattr(watch_handler, "fetch_bytes", lambda *a, **k: page["data"])

    def run(data):
        page["data"] = data
        return watch_handler.lambda_handler({}, None)

    return run, sns, s3


def test_no_alert_when_unchanged_or_fetch_failed(world):
    run, sns, _ = world
    run(PDF_OLD)
    run(None)
    run(b"<html>blocked</html>")
    assert sns.sent == []


def test_one_alert_per_change_with_only_id_url_time(world):
    run, sns, _ = world
    run(PDF_NEW)
    run(PDF_NEW)
    run(None)
    run(PDF_NEW)
    assert len(sns.sent) == 1
    lines = sns.sent[0]["Message"].strip().split("\n")
    assert lines[:2] == ["Scheme: pmay-g", "Source: " + URL]
    assert len(lines) == 3 and lines[2].startswith("Detected: ")


def test_change_after_revert_alerts_again(world):
    run, sns, _ = world
    for data in (PDF_NEW, PDF_OLD, PDF_NEW):
        run(data)
    assert len(sns.sent) == 2


def test_publish_failure_does_not_stop_run_and_is_retried(world, caplog):
    run, sns, s3 = world
    sns.broken = True
    caplog.set_level(logging.INFO)
    result = run(PDF_NEW)
    assert result == {"checked": 1, "changed": ["pmay-g"], "failed": []}
    assert json.loads(s3.objects["watch/pmay-g.json"])["pending_alert_sha256"]
    assert TOPIC not in caplog.text
    sns.broken = False
    run(None)  # source unreachable that day: the unsent alert still goes out
    run(PDF_NEW)
    assert len(sns.sent) == 1


def test_without_topic_nothing_is_published(world, monkeypatch):
    run, sns, _ = world
    monkeypatch.delenv("ALERT_TOPIC_ARN")
    run(PDF_NEW)
    assert sns.sent == []


def test_anchor_change_is_alerted_once_even_if_first_publish_fails(world, monkeypatch):
    run, sns, _ = world
    text = {"value": "Target Beneficiaries: vendors"}
    monkeypatch.setattr(watch_handler, "WATCH_DOCUMENTS", {})
    monkeypatch.setattr(watch_handler, "ANCHORS", {"pmay-g": "Target Beneficiaries"})
    monkeypatch.setattr(watch_handler, "fetch_page", lambda *a, **k: text["value"])
    run(None)  # first run is a baseline, not a change
    assert sns.sent == []
    text["value"] = "Target Beneficiaries: hawkers"
    sns.broken = True
    run(None)
    sns.broken = False
    run(None)
    run(None)
    assert len(sns.sent) == 1
