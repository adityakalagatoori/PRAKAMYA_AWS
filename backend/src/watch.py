"""Rule Watch: detects when an official scheme clause changes.

Pure logic first (hashing, clause extraction, state comparison). Network I/O is
confined to fetch_page() and is gated by a host allowlist that is checked
before any socket is opened. Nothing here stores personal data.
"""

import hashlib
import os
import re
import urllib.error
import urllib.request
from collections.abc import Mapping
from urllib.parse import urlparse

USER_AGENT = "SarkariSaathi-RuleWatch/1.0"
MAX_READ_BYTES = 2 * 1024 * 1024
ALLOWED_HOST_SUFFIXES = (".gov.in", ".nic.in")
STAGING_ENV_VAR = "WATCH_STAGING_BASE"
_SCHEME_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
_WS_RE = re.compile(r"\s+")

# Known phrases, each copied verbatim from the scheme's source_clause in data/schemes/*.json.
ANCHORS = {
    "pm-kisan": "definition of farmer's family",
    "pm-svanidhi": "Target Beneficiaries",
    "pm-ujjwala": "The adult woman must belong to a poor household",
    "pm-vishwakarma": "The minimum age of the beneficiary should be 18 years",
    "pmay-g": "identified through SECC 2011 and Awaas+ (2018) surveys",
    "pmay-u": "EWS households: Annual income up to 3 lakh",
    "post-matric-sc": "Post Matric Scholarships to the Students belonging to Scheduled Castes",
    "post-matric-st": "Post Matric Scholarship (Centrally Sponsored Scheme)",
}


# Official PDF documents that are reachable by the watcher. Each is fingerprinted
# as a whole file; reference_sha256 is the copy downloaded on 2026-11-28 (the
# PM-KISAN one is byte-identical to the file the rules were read from).
WATCH_DOCUMENTS = {
    "pm-kisan": {
        "url": "https://pmkisan.gov.in/Documents/RevisedPM-KISANOperationalGuidelines(English).pdf",
        "reference_sha256": "ae82cac83f61a5fa5049387a7c13e00c6d55cef0e9163deb5497dc86c86d697f",
    },
    "pmay-g": {
        "url": "https://static.pib.gov.in/WriteReadData/specificdocs/documents/2024/nov/doc20241119437801.pdf",
        "reference_sha256": "b4462f26fa3d12c2ba9625c78e91d31cffbe4b07c641f429482f07d36e5b2750",
    },
    "pmay-u": {
        "url": "https://static.pib.gov.in/WriteReadData/specificdocs/documents/2024/aug/doc2024810372701.pdf",
        "reference_sha256": "16628cdb0f8566b91fa05cf7c9ecfc2ce950f1c55a91fe7a96ea7e06bffee80c",
    },
}


def _normalise(text: str) -> str:
    return _WS_RE.sub(" ", text).strip()


def clause_hash(text: str) -> str:
    """Hex SHA-256 of whitespace-normalised text."""
    return hashlib.sha256(_normalise(text).encode("utf-8")).hexdigest()


def extract_clause(page_text: str, anchor: str, span_chars: int = 600) -> str | None:
    """Return up to span_chars normalised characters starting at the anchor.

    Matching is case-insensitive and treats any whitespace run in the anchor as
    matching any whitespace run in the page. Returns None if the anchor is absent
    or empty.
    """
    anchor_words = _normalise(anchor).split()
    if not anchor_words or span_chars <= 0:
        return None
    page = _normalise(page_text)
    pattern = r"\s+".join(re.escape(w) for w in anchor_words)
    match = re.search(pattern, page, flags=re.IGNORECASE)
    if match is None:
        return None
    return _normalise(page[match.start() : match.start() + span_chars])


def compare(
    previous: dict | None,
    current_text: str | None,
    anchor: str,
    checked_at: str,
) -> dict:
    """Build the state record for one scheme check.

    status is one of: "baseline", "unchanged", "changed", "anchor_not_found",
    "fetch_failed". "changed" requires a previous record that holds a hash.
    A previous record without a hash (earlier failure) is treated as a fresh baseline.
    """
    if current_text is None:
        return _record("fetch_failed", None, None, checked_at, False)

    clause = extract_clause(current_text, anchor)
    if clause is None:
        return _record("anchor_not_found", None, None, checked_at, False)

    digest = clause_hash(clause)
    prev_hash = previous.get("sha256") if previous else None
    if previous is None or not prev_hash:
        return _record("baseline", digest, clause, checked_at, False)

    if digest == prev_hash:
        return _record("unchanged", digest, clause, checked_at, False)
    return _record("changed", digest, clause, checked_at, True)


def _record(status, sha256, clause_text, checked_at, changed) -> dict:
    return {
        "status": status,
        "sha256": sha256,
        "clause_text": clause_text,
        "checked_at": checked_at,
        "changed": changed,
    }


def _is_allowed_url(url: object, env: Mapping | None = None) -> bool:
    """True if url is http(s) and its host is a .gov.in/.nic.in host, or matches the staging base."""
    if not isinstance(url, str) or not url:
        return False
    try:
        parsed = urlparse(url)
        host = parsed.hostname
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https") or not host:
        return False
    if host.endswith(ALLOWED_HOST_SUFFIXES):
        return True

    base = (env or {}).get(STAGING_ENV_VAR)
    if not base:
        return False
    try:
        base_parsed = urlparse(base)
        base_host = base_parsed.hostname
    except ValueError:
        return False
    return (
        base_parsed.scheme in ("http", "https")
        and parsed.scheme == base_parsed.scheme
        and parsed.netloc == base_parsed.netloc
        and bool(base_host)
    )


class _HostCheckedRedirect(urllib.request.HTTPRedirectHandler):
    """Re-applies the host allowlist to every redirect target."""

    def __init__(self, env):
        self._env = env

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not _is_allowed_url(newurl, self._env):
            raise urllib.error.URLError("redirect to disallowed host")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_page(url: str, timeout: int = 10, env: Mapping | None = None) -> str | None:
    """Like fetch_bytes, decoded as text."""
    data = fetch_bytes(url, timeout=timeout, env=env)
    return None if data is None else data.decode("utf-8", errors="replace")


def compare_document(data: bytes | None, reference_sha256: str, checked_at: str) -> dict:
    """Compare a whole PDF with its reference fingerprint.

    A reply that is not a complete PDF (an error or block page, or a file cut off
    at the read cap) counts as a failed fetch, never as a change.
    """
    if data is None or not data.startswith(b"%PDF") or len(data) >= MAX_READ_BYTES:
        return _record("fetch_failed", None, None, checked_at, False)
    digest = hashlib.sha256(data).hexdigest()
    if digest == reference_sha256:
        return _record("unchanged", digest, None, checked_at, False)
    return _record("changed", digest, None, checked_at, True)


def fetch_bytes(url: str, timeout: int = 10, env: Mapping | None = None) -> bytes | None:
    """Fetch from an allowed host. Returns the body bytes, or None on any failure.

    The host check runs before any network call. TLS verification stays on (the
    default urllib context). Reads are capped at 2 MB.
    """
    if env is None:
        env = os.environ
    if not _is_allowed_url(url, env):
        return None
    try:
        opener = urllib.request.build_opener(_HostCheckedRedirect(env))
        request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with opener.open(request, timeout=timeout) as resp:
            return resp.read(MAX_READ_BYTES)
    except Exception:
        return None


def staged_source(scheme_id: str, env: Mapping) -> str | None:
    """Staging URL for a scheme's demo page, or None if no staging base is configured."""
    base = env.get(STAGING_ENV_VAR)
    if not base or not isinstance(scheme_id, str) or not _SCHEME_ID_RE.match(scheme_id):
        return None
    return f"{base.rstrip('/')}/{scheme_id}.html"
