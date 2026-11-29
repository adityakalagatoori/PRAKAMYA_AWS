"""Live end-to-end smoke test for the deployed Sarkari Saathi prototype.

Standard library only. Prints PASS/FAIL per check and a summary.
Usage: python scripts/smoke_live.py
"""
import json
import os
import sys
import urllib.error
import urllib.request

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

API = "https://66x3dqw6h0.execute-api.ap-southeast-2.amazonaws.com"
SITE = os.environ.get("SITE_URL", "http://sarkari-saathi-sitebucket-4hbxxj51m3kr.s3-website-ap-southeast-2.amazonaws.com")
WEB_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "web")
TIMEOUT = 25
UA = "smoke-test/1.0"

RURAL_PROFILE = {
    "state": "MH",
    "age": 52,
    "gender": "female",
    "category": "sc",
    "income_annual_rs": 120000,
    "area": "rural",
    "owns_land": True,
    "has_ration_card": True,
    "has_bank_account": True,
    "women_headed": True,
    "documents_held": ["land_record"],
    "lang": "hi",
}

results = []  # (name, ok, detail)
info_lines = []


def record(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  [{detail}]" if detail else ""))


def request(method, url, body=None, raw=None):
    data = None
    headers = {"User-Agent": UA, "Accept": "*/*"}
    if raw is not None:
        data = raw.encode("utf-8")
        headers["Content-Type"] = "application/json"
    elif body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            return resp.status, dict(resp.headers), resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode("utf-8", errors="replace")


def get_json(path):
    status, headers, text = request("GET", API + path)
    return status, json.loads(text) if text else None, text


def post_json(path, body=None, raw=None):
    status, headers, text = request("POST", API + path, body=body, raw=raw)
    try:
        parsed = json.loads(text)
    except ValueError:
        parsed = None
    return status, parsed, text


def as_list(obj):
    if isinstance(obj, list):
        return obj
    if isinstance(obj, dict):
        for v in obj.values():
            if isinstance(v, list):
                return v
    return None


def guard(name, fn):
    try:
        fn()
    except Exception as exc:  # any unexpected error is a FAIL, never a crash
        record(name, False, f"exception: {type(exc).__name__}: {exc}")


SCHEME_IDS = []


def check_1_health():
    status, obj, _ = get_json("/health")
    ok = status == 200 and isinstance(obj, dict) and obj.get("ok") is True
    record("1 GET /health ok true", ok, f"HTTP {status}")


def check_2_schemes():
    global SCHEME_IDS
    status, obj, _ = get_json("/schemes")
    items = as_list(obj) if status == 200 else None
    if items is None:
        record("2 GET /schemes returns 16 valid items", False, f"HTTP {status}, no list")
        return
    SCHEME_IDS = [i.get("id") for i in items if isinstance(i, dict) and i.get("id")]
    bad_status = [i.get("id") for i in items if i.get("status") not in ("confirmed", "to_verify")]
    bad_src = [i.get("id") for i in items if not str(i.get("source_url", "")).startswith("https")]
    ok = len(items) == 16 and not bad_status and not bad_src
    record(
        "2 GET /schemes returns 16 valid items",
        ok,
        f"count={len(items)} bad_status={bad_status} non_https={bad_src}",
    )


def check_3_state_filter():
    status, obj, _ = get_json("/schemes")
    full = as_list(obj) if status == 200 else None
    central_ids = set()
    if full:
        central_ids = {i.get("id") for i in full if isinstance(i, dict) and i.get("level") == "central"}
    s_mh, obj_mh, _ = get_json("/schemes?state=MH")
    mh = as_list(obj_mh) if s_mh == 200 else None
    mh_ids = {i.get("id") for i in mh} if mh else set()
    if not mh:
        record("3 /schemes?state=MH returns central schemes", False, f"HTTP {s_mh}, empty or no list")
    else:
        missing = central_ids - mh_ids
        detail = f"count={len(mh)} central_known={len(central_ids)} central_missing={sorted(missing)}"
        if not central_ids:
            detail += " (summaries carry no level field; only non-empty checked)"
        record("3 /schemes?state=MH returns central schemes", not missing, detail)
    s_zz, _, _ = get_json("/schemes?state=ZZ")
    record("3 /schemes?state=ZZ returns 400", s_zz == 400, f"HTTP {s_zz}")


def check_4_rural_match():
    status, obj, text = post_json("/match", RURAL_PROFILE)
    results_list = obj.get("results") if isinstance(obj, dict) else None
    if status != 200 or not isinstance(results_list, list) or not results_list:
        record("4 POST /match rural profile returns tagged results", False, f"HTTP {status}, no results")
        return
    bad_tags = [r.get("id") for r in results_list if r.get("tag") not in ("likely", "check_documents", "not_eligible")]
    echoed = "120000" in text
    ok = not bad_tags and not echoed
    record(
        "4 POST /match rural profile returns tagged results, no income echoed",
        ok,
        f"count={len(results_list)} bad_tags={bad_tags} income_in_body={echoed}",
    )


def check_5_income_cutoff():
    body = {"income_annual_rs": 300000, "category": "sc"}
    status, obj, text = post_json("/match", body)
    results_list = obj.get("results") if isinstance(obj, dict) else None
    if status != 200 or not isinstance(results_list, list):
        record("5 post-matric-sc not_eligible at Rs 300000 SC", False, f"HTTP {status}")
        return
    hit = next((r for r in results_list if r.get("id") == "post-matric-sc"), None)
    if hit is None:
        record("5 post-matric-sc not_eligible at Rs 300000 SC", False, "post-matric-sc not in results")
        return
    record("5 post-matric-sc not_eligible at Rs 300000 SC", hit.get("tag") == "not_eligible",
           f"tag={hit.get('tag')}")


def check_6_unknown_field():
    body = {"income_annual_rs": 120000, "aadhaar": "123412341234"}
    status, _, text = post_json("/match", body)
    low = text.lower()
    leaks = [s for s in ("traceback", "stack", 'file "', ".py", "site-packages") if s in low]
    record(
        "6 POST /match unknown field returns 400, no stack trace",
        status == 400 and not leaks,
        f"HTTP {status} trace_markers={leaks}",
    )


def check_7_cliff():
    status, obj, _ = post_json("/cliff", RURAL_PROFILE)
    cliffs = obj.get("cliffs") if isinstance(obj, dict) else None
    record("7 POST /cliff returns cliffs list", status == 200 and isinstance(cliffs, list),
           f"HTTP {status} count={len(cliffs) if isinstance(cliffs, list) else 'n/a'}")


def check_8_compare():
    if len(SCHEME_IDS) < 2:
        record("8 POST /compare returns verdict_text and disclaimer", False, "fewer than 2 scheme ids known")
        return
    body = {**RURAL_PROFILE, "a": SCHEME_IDS[0], "b": SCHEME_IDS[1]}
    status, obj, _ = post_json("/compare", body)
    ok = (status == 200 and isinstance(obj, dict) and bool(obj.get("verdict_text"))
          and bool(obj.get("disclaimer")))
    record("8 POST /compare returns verdict_text and disclaimer", ok,
           f"HTTP {status} pair={SCHEME_IDS[0]},{SCHEME_IDS[1]}")


def check_cors():
    """A browser blocks every call without these headers; plain HTTP clients do not notice."""
    for path in ("/match", "/cliff", "/compare", "/scamcheck"):
        req = urllib.request.Request(API + path, method="OPTIONS", headers={
            "Origin": SITE, "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type"})
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                allowed = resp.headers.get("access-control-allow-origin")
        except urllib.error.HTTPError as e:
            allowed = e.headers.get("access-control-allow-origin")
        record(f"CORS preflight {path} allows the website", allowed == SITE, f"allow-origin={allowed}")


def check_scamcheck():
    status, obj, _ = post_json("/scamcheck", {"text": "Share your OTP immediately"})
    record("POST /scamcheck flags an OTP request",
           status == 200 and isinstance(obj, dict) and obj.get("level") == "danger", f"HTTP {status}")


SITE_FILES = [
    "scam.js", "scam.css", "scam_samples.json",
    "index.html", "app.js", "styles.css", "kagaz.js", "sunao.js", "qr.js", "explainer.js",
    "dastavez.js", "saaf.js", "compare.js", "mera.js", "yaad.js", "yatra.js", "naksha.js",
    "vendor/qrcode-generator.js",
]


def check_9_site_files():
    for name in SITE_FILES:
        def one(name=name):
            status, _, _ = request("GET", SITE + "/" + name)
            record(f"9 GET site {name} returns 200", status == 200, f"HTTP {status}")
        guard(f"9 GET site {name} returns 200", one)


def check_info_contract_fields():
    # CONTRACT.md's example profile includes occupation and education, but the live API
    # rejects them as unknown fields. Reported as INFO only; not counted.
    notes = []
    for field, value in (("occupation", "farmer"), ("education", "primary")):
        status, _, _ = post_json("/match", {"income_annual_rs": 120000, field: value})
        notes.append(f"{field}=HTTP {status}")
    line = f"INFO  contract-example fields accepted by live /match? {', '.join(notes)} (informational, not counted)"
    print(line)
    info_lines.append(line)


def check_10_csp_info():
    path = os.path.join(WEB_DIR, "index.html")
    with open(path, "r", encoding="utf-8", errors="replace") as fh:
        html = fh.read()
    has_csp = "content-security-policy" in html.lower()
    line = f"INFO  10 index.html has Content-Security-Policy meta tag: {'yes' if has_csp else 'no'} (informational, not counted)"
    print(line)
    info_lines.append(line)


EMOJI_SET = {0x2713, 0x2714, 0x2716, 0x2717, 0x2705, 0x274C}


def check_11_emoji_scan():
    hits = []
    scanned = 0
    for root, _, files in os.walk(WEB_DIR):
        for fn in sorted(files):
            full = os.path.join(root, fn)
            rel = os.path.relpath(full, os.path.join(WEB_DIR, ".."))
            scanned += 1
            with open(full, "r", encoding="utf-8", errors="replace") as fh:
                for lineno, line in enumerate(fh, start=1):
                    for ch in line:
                        cp = ord(ch)
                        if cp in EMOJI_SET or cp > 0x1F000:
                            hits.append(f"{rel}:{lineno} U+{cp:04X}")
    for h in hits:
        print(f"      hit {h}")
    record("11 no emoji or check/cross symbols under web/", not hits,
           f"files_scanned={scanned} hits={len(hits)}")


def main():
    guard("1 GET /health ok true", check_1_health)
    guard("2 GET /schemes returns 16 valid items", check_2_schemes)
    guard("3 state filter", check_3_state_filter)
    guard("4 rural match", check_4_rural_match)
    guard("5 income cutoff", check_5_income_cutoff)
    guard("6 unknown field", check_6_unknown_field)
    guard("7 cliff", check_7_cliff)
    guard("8 compare", check_8_compare)
    guard("CORS preflight", check_cors)
    guard("POST /scamcheck", check_scamcheck)
    check_9_site_files()
    guard("info contract fields", check_info_contract_fields)
    guard("10 csp info", check_10_csp_info)
    guard("11 emoji scan", check_11_emoji_scan)

    passed = sum(1 for _, ok, _ in results if ok)
    failed = [name for name, ok, _ in results if not ok]
    print()
    print(f"SUMMARY: PASS={passed} FAIL={len(failed)} TOTAL={len(results)}")
    if failed:
        print("FAILED CHECKS:")
        for name in failed:
            print(f"  - {name}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
