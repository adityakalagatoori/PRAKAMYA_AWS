"""Build web/lang/<code>.js from i18n/keys.txt and i18n/<code>.txt.

Each translation line is "<key line number>|<text>". The build fails if a key has no
translation, or a translation changes a placeholder or a number.
Usage: python scripts/build_lang.py [codes...]   (add --list to print numbered keys)
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CODES = ["te", "ta", "kn", "bn", "ml", "gu"]


def keys():
    lines = (ROOT / "i18n" / "keys.txt").read_text(encoding="utf-8").splitlines()
    if len(lines) != len(set(lines)):
        raise SystemExit("duplicate keys: %s" % sorted({k for k in lines if lines.count(k) > 1}))
    return lines


def marks(text):
    """Placeholders and numbers (any Indian script digit counts as a difference)."""
    holes = sorted(re.findall(r"\{\w+\}", text))
    numbers = sorted(re.findall(r"\d+(?:[.,]\d+)*", re.sub(r"\{\w+\}", " ", text)))
    return holes, numbers


def load(code, source):
    table, errors = {}, []
    for raw in (ROOT / "i18n" / (code + ".txt")).read_text(encoding="utf-8").splitlines():
        if not raw.strip():
            continue
        number, _, text = raw.partition("|")
        index = int(number) - 1
        key = source[index]
        if key in table:
            errors.append("%s: line %s given twice" % (code, number))
        table[key] = text.strip()
        if not text.strip():
            errors.append("%s: %s is empty" % (code, number))
        elif marks(key) != marks(text):
            errors.append("%s: %s placeholders/numbers differ: %r -> %r" % (code, number, key, text))
    missing = [str(i + 1) for i, key in enumerate(source) if key not in table]
    if missing:
        errors.append("%s: %d missing, e.g. %s" % (code, len(missing), ",".join(missing[:20])))
    return table, errors


def main():
    source = keys()
    if "--list" in sys.argv:
        for i, key in enumerate(source, 1):
            print("%d|%s" % (i, key))
        return 0
    failed = []
    out = ROOT / "web" / "lang"
    out.mkdir(exist_ok=True)
    for code in sys.argv[1:] or CODES:
        table, errors = load(code, source)
        if errors:
            failed += errors
            continue
        body = json.dumps(table, ensure_ascii=False, indent=0, sort_keys=False)
        (out / (code + ".js")).write_text(
            "/* Machine translation, not yet reviewed. Built by scripts/build_lang.py. */\n"
            '(window.SAATHI_DICTS = window.SAATHI_DICTS || {})["%s"] = %s;\n' % (code, body),
            encoding="utf-8")
        print("%s: %d strings" % (code, len(table)))
    for line in failed[:40]:
        print(line)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
