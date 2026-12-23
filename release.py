#!/usr/bin/env python3
"""Stamps sw.js with the app's files and a version made from their contents. Run it before pushing a change to the
app: ./release.py. With --check, only says whether that was done."""
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).parent


def stamped(text):
    files = ["index.html", "style.css", "manifest.webmanifest"]
    for folder in ("lang", "js", "icons"):
        files += sorted(str(p.relative_to(ROOT)) for p in (ROOT / folder).iterdir() if not p.name.startswith("."))
    digest = hashlib.sha256()
    for name in files:
        digest.update(name.encode() + b"\0" + (ROOT / name).read_bytes() + b"\0")
    text = re.sub(r"const VERSION = '.*?';", f"const VERSION = '{digest.hexdigest()[:12]}';", text)
    return re.sub(r"const FILES = \[.*?\];", lambda _: f"const FILES = {json.dumps(['./'] + files)};", text)


if __name__ == "__main__":
    worker = ROOT / "sw.js"
    old = worker.read_text()
    new = stamped(old)
    if "--check" in sys.argv:
        sys.exit("sw.js is out of date: run ./release.py" if new != old else 0)
    worker.write_text(new)
    print(re.search(r"const VERSION = .*", new)[0])
