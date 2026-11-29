"""Change history: one small DynamoDB item per scheme per watcher run.

An item holds only facts about a public official source: scheme id, time, check
status, whether a change was found and a short content hash. It never holds user
data or page text. Items expire after RETENTION_DAYS through the table's TTL.

History is a side record. Nothing here may stop the watcher or its alerts, so
write errors are logged (exception type only) and swallowed.
"""

import logging
import re
from datetime import datetime, timedelta, timezone

import boto3
from botocore.config import Config

logger = logging.getLogger(__name__)
logger.setLevel(logging.INFO)

TABLE_ENV = "HISTORY_TABLE"
PARTITION = "check"  # one partition, so "most recent" is a single Query
RETENTION_DAYS = 90
RECENT_LIMIT = 55  # five full runs of 11 schemes
HASH_CHARS = 12
COMPARED_STATUSES = frozenset({"unchanged", "changed"})
CHECKED_STATUSES = COMPARED_STATUSES | {"baseline"}
STATUSES = CHECKED_STATUSES | {"fetch_failed", "anchor_not_found", "no_anchor"}

_ID_RE = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
_HASH_RE = re.compile(r"[0-9a-f]{%d}" % HASH_CHARS)
_TIME_RE = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z")


def _client():
    # Short timeouts: an unreachable table must not use up the Lambda's run time.
    config = Config(connect_timeout=2, read_timeout=2,
                    retries={"total_max_attempts": 2, "mode": "standard"})
    return boto3.client("dynamodb", config=config)


def make_item(scheme_id, state, now):
    """The DynamoDB item for one check. Only the fields listed here are stored.

    A failed check gets no hash and no changed flag: the watcher's state still
    holds the last good hash then, and recording it would suggest a fresh read.
    A baseline has nothing to compare with, so it has no changed flag either.
    """
    status = state["status"]
    checked_at = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    item = {
        "pk": {"S": PARTITION},
        "sk": {"S": f"{checked_at}#{scheme_id}"},
        "scheme_id": {"S": scheme_id},
        "checked_at": {"S": checked_at},
        "status": {"S": status},
        "expires_at": {"N": str(int((now + timedelta(days=RETENTION_DAYS)).timestamp()))},
    }
    if status in COMPARED_STATUSES:
        item["changed"] = {"BOOL": state.get("changed") is True}
    if status in CHECKED_STATUSES and state.get("sha256"):
        item["hash"] = {"S": state["sha256"][:HASH_CHARS]}
    return item


class Recorder:
    """Writes check results for one watcher run. record() never raises.

    After the first failure it stops trying for the rest of the run, so a broken
    table costs one timeout and not one per scheme.
    """

    def __init__(self, env):
        self._table = env.get(TABLE_ENV) or None
        self._dynamodb = None

    def record(self, scheme_id, state):
        if not self._table:
            return
        try:
            if self._dynamodb is None:
                self._dynamodb = _client()
            self._dynamodb.put_item(
                TableName=self._table,
                Item=make_item(scheme_id, state, datetime.now(timezone.utc)),
            )
        except Exception as exc:
            # The exception text can contain the table ARN, so only its type is logged.
            logger.warning("watch scheme=%s history=failed error=%s", scheme_id, type(exc).__name__)
            self._table = None


def _entry(item, schemes):
    """One public entry from a stored item, or None if the item is malformed."""
    scheme_id = item.get("scheme_id", {}).get("S", "")
    checked_at = item.get("checked_at", {}).get("S", "")
    status = item.get("status", {}).get("S", "")
    if not (_ID_RE.fullmatch(scheme_id) and _TIME_RE.fullmatch(checked_at) and status in STATUSES):
        return None
    scheme = schemes.get(scheme_id, {})
    digest = item.get("hash", {}).get("S", "")
    changed = item.get("changed", {}).get("BOOL")
    return {
        "scheme_id": scheme_id,
        "name_en": scheme.get("name_en"),
        "name_hi": scheme.get("name_hi"),
        "level": scheme.get("level"),
        "checked_at": checked_at,
        "status": status,
        "changed": changed if isinstance(changed, bool) else None,
        "hash": digest if _HASH_RE.fullmatch(digest) else None,
    }


def recent_history(env, schemes):
    """Body for GET /history, newest first. None if history cannot be read."""
    table = env.get(TABLE_ENV)
    if not table:
        return None
    try:
        reply = _client().query(
            TableName=table,
            KeyConditionExpression="pk = :pk",
            ExpressionAttributeValues={":pk": {"S": PARTITION}},
            ScanIndexForward=False,
            Limit=RECENT_LIMIT,
        )
    except Exception as exc:
        logger.warning("history read=failed error=%s", type(exc).__name__)
        return None
    by_id = {s["id"]: s for s in schemes}
    entries = [_entry(item, by_id) for item in reply.get("Items", [])]
    return {
        "entries": [e for e in entries if e],
        "central_total": sum(1 for s in schemes if s["level"] == "central"),
        "retention_days": RETENTION_DAYS,
    }
