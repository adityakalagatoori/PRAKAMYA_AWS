"""Shared fixtures. Tests import the backend package from the backend directory root."""

import json
import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_DIR = BACKEND_DIR.parent
SCHEMES_DIR = REPO_DIR / "data" / "schemes"

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def make_event(method, path, body=None, raw=None, is_base64=False):
    """Build an API Gateway HTTP API (payload format 2.0) event.

    body: a Python object, serialised to JSON. raw: a str sent verbatim.
    """
    if raw is not None:
        event_body = raw
    elif body is not None:
        event_body = json.dumps(body)
    else:
        event_body = None
    event = {
        "version": "2.0",
        "rawPath": path,
        "requestContext": {"http": {"method": method, "path": path}},
        "headers": {"content-type": "application/json"},
        "isBase64Encoded": is_base64,
    }
    if event_body is not None:
        event["body"] = event_body
    return event


@pytest.fixture
def call():
    """Invoke the Lambda handler. Returns (status, headers, parsed_body, raw_body_text)."""
    from src.handler import lambda_handler

    def _call(method, path, body=None, raw=None, is_base64=False):
        resp = lambda_handler(make_event(method, path, body, raw, is_base64), None)
        text = resp["body"]
        return resp["statusCode"], resp["headers"], json.loads(text), text

    return _call


@pytest.fixture
def scheme_files():
    return sorted(SCHEMES_DIR.glob("*.json"))


@pytest.fixture
def scheme_records():
    from src.schemes import get_schemes

    return list(get_schemes())


@pytest.fixture
def base_profile():
    return {"income_annual_rs": 120000}
