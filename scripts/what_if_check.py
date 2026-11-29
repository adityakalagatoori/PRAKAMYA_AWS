"""Repeatable live check of the income what-if (POST /cliff) against the deployed API.

Standard library only. Prints PASS/FAIL per check, a summary, and saves the same
output to scripts/what_if_check_result.txt.
Usage: python scripts/what_if_check.py
"""
import json
import os
import sys
import urllib.error
import urllib.request

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

API = "https://66x3dqw6h0.execute-api.ap-southeast-2.amazonaws.com"
TIMEOUT = 25
UA = "what-if-check/1.0"
HERE = os.path.dirname(os.path.abspath(__file__))
RESULT_PATH = os.path.join(HERE, "what_if_check_result.txt")

# Profile field names from CONTRACT.md. None may be echoed back by /cliff.
PROFILE_FIELDS = {
    "state", "age", "gender", "category", "income_annual_rs", "area", "occupation",
    "owns_land", "education", "has_ration_card", "has_bank_account", "women_headed",
    "documents_held", "lang",
}
TRACE_MARKERS = ("traceback", "stack", 'file "', ".py", "site-packages")

results = []  # (name, ok, detail)
output_lines = []


def emit(line=""):
    print(line)
    output_lines.append(line)


def record(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    emit(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  [{detail}]" if detail else ""))


def post_cliff(body=None, raw=None):
    data = None
    if raw is not None:
        data = raw.encode("utf-8")
    elif body is not None:
        data = json.dumps(body).encode("utf-8")
    headers = {"User-Agent": UA, "Accept": "application/json", "Content-Type": "application/json"}
    req = urllib.request.Request(API + "/cliff", data=data, method="POST", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
            status, text = resp.status, resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        status, text = e.code, e.read().decode("utf-8", errors="replace")
    try:
        parsed = json.loads(text)
    except ValueError:
        parsed = None
    return status, parsed, text


def find_keys(obj, keys):
    """Return every key in `keys` found anywhere in a nested JSON structure."""
    found = set()
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in keys:
                found.add(k)
            found |= find_keys(v, keys)
    elif isinstance(obj, list):
        for v in obj:
            found |= find_keys(v, keys)
    return found


def guard(name, fn):
    try:
        fn()
    except Exception as exc:  # unexpected error is a FAIL, never a crash
        record(name, False, f"exception: {type(exc).__name__}: {exc}")


# Check 1: post-matric-sc threshold behaviour at three incomes.
POST_MATRIC_CASES = [
    (240000, True),
    (250001, False),
    (300000, False),
]
echo_checked = {}  # income -> parsed body, used by check 5


def check_1_threshold(income, expect_eligible):
    name = f"1 /cliff income={income} sc: current_income_rs echoed, post-matric-sc eligible={expect_eligible}, headroom correct"
    status, obj, text = post_cliff({"income_annual_rs": income, "category": "sc"})
    echo_checked[income] = obj
    if status != 200 or not isinstance(obj, dict):
        record(name, False, f"HTTP {status}, no JSON object")
        return
    cur = obj.get("current_income_rs")
    cliffs = obj.get("cliffs")
    hit = next((c for c in cliffs if isinstance(c, dict) and c.get("id") == "post-matric-sc"), None) \
        if isinstance(cliffs, list) else None
    if hit is None:
        record(name, False, f"current_income_rs={cur}, post-matric-sc not in cliffs")
        return
    elig = hit.get("currently_eligible")
    threshold = hit.get("threshold_rs")
    headroom = hit.get("headroom_rs")
    headroom_ok = (isinstance(threshold, (int, float)) and isinstance(headroom, (int, float))
                   and headroom == threshold - income)
    ok = cur == income and elig is expect_eligible and headroom_ok
    record(name, ok, f"current_income_rs={cur} eligible={elig} threshold={threshold} headroom={headroom}")


# Check 2: boundary values.
def check_2a_zero():
    status, obj, _ = post_cliff({"income_annual_rs": 0, "category": "sc"})
    record("2a /cliff income=0 returns HTTP 200", status == 200, f"HTTP {status}")


def check_2b_upper_bound():
    status, obj, _ = post_cliff({"income_annual_rs": 100000000, "category": "sc"})
    record("2b /cliff income=100000000 (upper bound) returns HTTP 200", status == 200, f"HTTP {status}")


def check_2c_out_of_range():
    status, obj, text = post_cliff({"income_annual_rs": 100000001, "category": "sc"})
    low = text.lower()
    leaks = [m for m in TRACE_MARKERS if m in low]
    ok = status == 400 and not leaks
    record("2c /cliff income=100000001 returns clear 400, no stack trace", ok,
           f"HTTP {status} trace_markers={leaks} body_len={len(text)}")


# Check 3: non-integer income.
def check_3_non_integer():
    status, _, text = post_cliff(raw='{"income_annual_rs": 240000.5, "category": "sc"}')
    record("3 /cliff income=240000.5 (non-integer) returns HTTP 400", status == 400, f"HTTP {status}")


# Check 4: missing income.
def check_4_missing():
    status, _, text = post_cliff({"category": "sc"})
    record("4 /cliff missing income_annual_rs returns HTTP 400", status == 400, f"HTTP {status}")


# Check 5: no profile fields echoed back except current_income_rs.
def check_5_no_echo():
    obj = echo_checked.get(240000)
    if not isinstance(obj, dict):
        record("5 /cliff response echoes no profile fields except current_income_rs", False,
               "no 240000 response to inspect")
        return
    leaked = find_keys(obj, PROFILE_FIELDS)
    top_extra = set(obj.keys()) - {"current_income_rs", "cliffs", "stacked_loss_rs"}
    ok = not leaked and not top_extra
    record("5 /cliff response echoes no profile fields except current_income_rs", ok,
           f"profile_keys_found={sorted(leaked)} unexpected_top_keys={sorted(top_extra)}")


def main():
    emit("What-if check: POST /cliff against live API")
    emit(f"API: {API}")
    emit("")
    for income, expect in POST_MATRIC_CASES:
        guard(f"1 /cliff income={income}", lambda i=income, e=expect: check_1_threshold(i, e))
    guard("2a zero income", check_2a_zero)
    guard("2b upper bound", check_2b_upper_bound)
    guard("2c out of range", check_2c_out_of_range)
    guard("3 non-integer", check_3_non_integer)
    guard("4 missing income", check_4_missing)
    guard("5 no echo", check_5_no_echo)

    passed = sum(1 for _, ok, _ in results if ok)
    failed = [name for name, ok, _ in results if not ok]
    emit("")
    emit(f"SUMMARY: PASS={passed} FAIL={len(failed)} TOTAL={len(results)}")
    if failed:
        emit("FAILED CHECKS:")
        for name in failed:
            emit(f"  - {name}")

    with open(RESULT_PATH, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(output_lines) + "\n")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
