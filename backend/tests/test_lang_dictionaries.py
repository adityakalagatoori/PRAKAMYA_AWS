"""Every translated language covers every key, with the same placeholders and numbers."""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_dictionaries_are_complete_and_built():
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "build_lang.py")],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
        env={"PYTHONIOENCODING": "utf-8", "SYSTEMROOT": __import__("os").environ.get("SYSTEMROOT", "")},
    )
    assert result.returncode == 0, result.stdout + result.stderr
    for code in ["te", "ta", "kn", "bn", "ml", "gu"]:
        assert (ROOT / "web" / "lang" / (code + ".js")).is_file()
