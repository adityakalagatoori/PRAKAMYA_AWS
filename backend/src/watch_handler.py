"""Scheduled Rule Watch run (EventBridge Scheduler, daily).

For each scheme, reads the official clause, compares it with the stored state
and writes the new state to the private WatchBucket under watch/<id>.json.
When a source really changes, publishes one alert to the SNS topic in
ALERT_TOPIC_ARN (scheme id, source URL and time only).
Never logs page text or profile data: only scheme ids and statuses.
"""

import json
import logging
import os
from datetime import datetime, timezone

import boto3
from botocore.exceptions import ClientError

from .history import Recorder
from .schemes import get_schemes
from .watch import (ANCHORS, WATCH_DOCUMENTS, compare, compare_document,
                    fetch_bytes, fetch_page, staged_source)

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)  # Lambda's default level drops info lines

STATE_KEY_FMT = "watch/{}.json"
FAILED_STATUSES = frozenset({"fetch_failed", "anchor_not_found"})


def state_key(scheme_id):
    return STATE_KEY_FMT.format(scheme_id)


def load_state(s3, bucket, scheme_id):
    try:
        obj = s3.get_object(Bucket=bucket, Key=state_key(scheme_id))
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "NoSuchKey":
            return None
        raise
    return json.loads(obj["Body"].read().decode("utf-8"))


def _source_text(scheme, env):
    url = staged_source(scheme["id"], env)
    if url is None:
        url = scheme["source_url"]
    return fetch_page(url, env=env)


def keep_last_good(previous, state):
    """A failed check must not erase the last good hash, or a later change is missed."""
    previous = previous or {}
    if state["status"] in FAILED_STATUSES:
        return {**state, "sha256": previous.get("sha256"),
                "clause_text": previous.get("clause_text"),
                "last_ok_at": previous.get("last_ok_at")}
    return {**state, "last_ok_at": state["checked_at"]}


def track_alert(previous, state):
    """Carry the alert bookkeeping forward.

    pending_alert_sha256 is a detected change that has not been emailed yet, so a
    failed publish is retried on the next run. alerted_sha256 is the last change
    emailed, so the same change is not sent every day.
    """
    previous = previous or {}
    alerted = previous.get("alerted_sha256")
    pending = previous.get("pending_alert_sha256")
    if state["changed"]:
        if state["sha256"] != alerted:
            pending = state["sha256"]
    elif state["status"] == "unchanged" and not pending:
        alerted = None  # back to the known copy: a later change is news again
    return {**state, "alerted_sha256": alerted, "pending_alert_sha256": pending}


def publish_alert(scheme_id, source_url, env):
    """Email the change through SNS. Returns True only if SNS accepted it."""
    topic = env.get("ALERT_TOPIC_ARN")
    if not topic:
        return False
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    try:
        boto3.client("sns").publish(
            TopicArn=topic,
            Subject="Sarkari Saathi: official source changed",
            Message=f"Scheme: {scheme_id}\nSource: {source_url}\nDetected: {now}\n",
        )
    except Exception as exc:  # an alert problem must never stop the watcher
        # The exception text can contain the topic ARN, so only its type is logged.
        logger.warning("watch scheme=%s alert=failed error=%s", scheme_id, type(exc).__name__)
        return False
    logger.info("watch scheme=%s alert=sent", scheme_id)
    return True


def lambda_handler(event, context):
    env = os.environ
    bucket = env.get("WATCH_BUCKET") or None
    s3 = boto3.client("s3") if bucket else None
    checked_at = datetime.now(timezone.utc).date().isoformat()
    history = Recorder(env)

    checked, changed, failed = 0, [], []
    for scheme in get_schemes():
        scheme_id = scheme["id"]
        checked += 1
        document = WATCH_DOCUMENTS.get(scheme_id)
        anchor = ANCHORS.get(scheme_id)
        if document is None and anchor is None:
            logger.info("watch scheme=%s status=no_anchor", scheme_id)
            history.record(scheme_id, {"status": "no_anchor"})
            failed.append(scheme_id)
            continue

        previous = load_state(s3, bucket, scheme_id) if s3 else None
        if document is not None:
            source_url = document["url"]
            data = fetch_bytes(source_url, timeout=20, env=env)
            state = compare_document(data, document["reference_sha256"], checked_at)
        else:
            source_url = staged_source(scheme_id, env) or scheme["source_url"]
            state = compare(previous, _source_text(scheme, env), anchor, checked_at)
        state = track_alert(previous, keep_last_good(previous, state))
        pending = state["pending_alert_sha256"]
        if pending and publish_alert(scheme_id, source_url, env):
            state = {**state, "alerted_sha256": pending, "pending_alert_sha256": None}

        if s3:
            s3.put_object(
                Bucket=bucket,
                Key=state_key(scheme_id),
                Body=json.dumps(state, ensure_ascii=False).encode("utf-8"),
                ContentType="application/json",
                ServerSideEncryption="AES256",
            )

        logger.info("watch scheme=%s status=%s", scheme_id, state["status"])
        history.record(scheme_id, state)
        if state["changed"]:
            changed.append(scheme_id)
        if state["status"] in FAILED_STATUSES:
            failed.append(scheme_id)

    return {"checked": checked, "changed": changed, "failed": failed}
