#!/usr/bin/env python3
"""Makes a new version of the app, if its files have changed: ./release.py, before pushing.

It adds 1 to the last number of the version (or ./release.py 0.2.0 chooses one), writes it in js/version.js, and lists
the files with their hashes in sw.js, which is how browsers find out. With --check, only says whether that was done."""
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).parent
WORKER, VERSION = ROOT / "sw.js", ROOT / "js" / "version.js"


def hashes():
    names = ["index.html", "style.css", "manifest.webmanifest"]
    for folder in ("lang", "js", "icons"):
        names += sorted(str(p.relative_to(ROOT)) for p in (ROOT / folder).iterdir() if not p.name.startswith("."))
    found = {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in names}
    return {"./": found["index.html"], **found}


def main(args):
    worker = WORKER.read_text()
    version = re.search(r"'(.*)'", VERSION.read_text())[1]
    listed = json.loads(re.search(r"const FILES = (\{.*?\});", worker, re.S)[1])
    # The worker's own code counts too
    logic = hashlib.sha256(re.sub(r"const (VERSION|FILES) = .*?;\n", "", worker, flags=re.S).encode()).hexdigest()[:8]
    done = listed == hashes() and f"'{version}-{logic}'" in worker
    if "--check" in args:
        return 0 if done else "sw.js is out of date: run ./release.py"
    if done and not args:
        print(f"nothing new since {version}")
        return 0
    if args:
        version = args[0]
    elif listed:
        major, minor, patch = version.split(".")
        version = f"{major}.{minor}.{int(patch) + 1}"
    VERSION.write_text(f"// Written by release.py\nconst APP_VERSION = '{version}';\n")
    worker = re.sub(r"const VERSION = '.*?';", f"const VERSION = '{version}-{logic}';", worker)
    files = json.dumps(hashes(), indent=2)
    WORKER.write_text(re.sub(r"const FILES = \{.*?\};", lambda _: f"const FILES = {files};", worker, flags=re.S))
    print(f"version {version}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
