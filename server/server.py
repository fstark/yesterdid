#!/usr/bin/env python3
"""The yesterdid server: keeps copies of each person's hours, sent by the app after each change.

    server.py --db FILE serve [--port 8790] [--app FOLDER]   (--app also serves the app itself, for development)
    server.py --db FILE add NAME         a new person; prints their code, which is not kept and can't be shown again
    server.py --db FILE new-code NAME    replaces a lost code; the copies stay
    server.py --db FILE people           who there is, and their latest copy
    server.py --db FILE copies NAME      the copies kept for someone
    server.py --db FILE show NAME [N]    a copy (the latest by default), as a file the app can restore

GET /api/copy gives the latest copy; PUT /api/copy adds one: { device, base, data }, where base is the version the
device last saw. If another device has sent one since, the answer is 409 and nothing is stored."""
import argparse
import contextlib
import gzip
import hashlib
import json
import re
import secrets
import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # without those that look alike
MAX_BODY = 5_000_000
ID = re.compile(r"[\w-]{1,40}", re.ASCII)
SCHEMA = """
CREATE TABLE IF NOT EXISTS people (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, code TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS copies (version INTEGER PRIMARY KEY AUTOINCREMENT, person INTEGER NOT NULL REFERENCES people,
  device TEXT NOT NULL, saved_at TEXT NOT NULL, hours REAL NOT NULL, data BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS latest ON copies (person, version);
"""


def hash_code(code):
    """Codes are long and random, so a plain hash is enough. Spaces, dashes and case don't matter."""
    return hashlib.sha256(re.sub(r"[^A-Z0-9]", "", code.upper()).encode()).hexdigest()


def is_valid(data):
    """A rough check that this is the app's data; the app checks everything before using it."""
    if not isinstance(data, dict) or data.get("format") != "yesterdid" or data.get("version") != 1:
        return False
    for kind in ("projects", "entries"):
        records = data.get(kind)
        if not isinstance(records, list):
            return False
        if not all(isinstance(r, dict) and isinstance(r.get("id"), str) and ID.fullmatch(r["id"]) for r in records):
            return False
    return all(type(e.get("hours")) in (int, float) and 0 < e["hours"] <= 24 for e in data["entries"])


def to_forget(copies, now):
    """Which copies to drop, given (version, saved_at) from the latest to the oldest. Keeps one per hour for a day,
    then one per day for 60 days, then one per month, and always the latest."""
    kept, dropped = set(), []
    for version, saved_at in copies:
        age = now - datetime.fromisoformat(saved_at)
        period = saved_at[:13] if age < timedelta(days=1) else saved_at[:10] if age < timedelta(days=60) else saved_at[:7]
        if period in kept:
            dropped.append(version)
        kept.add(period)
    return dropped


class Store:
    def __init__(self, path):
        self.path = path
        with self.open() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(SCHEMA)

    @contextlib.contextmanager
    def open(self):
        db = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        try:
            yield db
        finally:
            db.close()

    @contextlib.contextmanager
    def change(self):
        with self.open() as db:
            db.execute("BEGIN IMMEDIATE")
            try:
                yield db
            except BaseException:
                db.execute("ROLLBACK")
                raise
            db.execute("COMMIT")

    def set_code(self, name, new):
        code = "".join(secrets.choice(LETTERS) for _ in range(16))
        with self.change() as db:
            if new:
                db.execute("INSERT INTO people (name, code) VALUES (?, ?)", (name, hash_code(code)))
            elif not db.execute("UPDATE people SET code = ? WHERE name = ?", (hash_code(code), name)).rowcount:
                raise KeyError(name)
        return "-".join(code[i:i + 4] for i in range(0, 16, 4))

    def person(self, code):
        with self.open() as db:
            row = db.execute("SELECT id FROM people WHERE code = ?", (hash_code(code),)).fetchone()
        return row and row[0]

    def named(self, name):
        with self.open() as db:
            row = db.execute("SELECT id FROM people WHERE name = ?", (name,)).fetchone()
        if not row:
            raise KeyError(name)
        return row[0]

    def people(self):
        with self.open() as db:
            return db.execute("""SELECT name, saved_at, hours FROM people LEFT JOIN copies ON version =
                (SELECT max(version) FROM copies WHERE person = people.id) ORDER BY name""").fetchall()

    def copies(self, person):
        with self.open() as db:
            return db.execute("SELECT version, saved_at, hours, length(data) FROM copies WHERE person = ? ORDER BY version DESC", (person,)).fetchall()

    def copy(self, person, version=None):
        with self.open() as db:
            row = db.execute("""SELECT version, saved_at, data FROM copies WHERE person = ? AND (version = ? OR ? IS NULL)
                ORDER BY version DESC LIMIT 1""", (person, version, version)).fetchone()
        if not row:
            return None
        return {"version": row[0], "savedAt": row[1], "data": json.loads(gzip.decompress(row[2]))}

    def add_copy(self, person, device, base, data, now=None):
        """The new copy's version, or None if another device has sent one that this device hasn't seen."""
        now = now or datetime.now(timezone.utc)
        hours = sum(e["hours"] for e in data["entries"] if not e.get("deleted"))
        packed = gzip.compress(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode())
        with self.change() as db:
            latest = db.execute("SELECT version, device FROM copies WHERE person = ? ORDER BY version DESC LIMIT 1", (person,)).fetchone()
            # The same device may be behind: it didn't get the answer to its last copy
            if latest and latest[0] != base and latest[1] != device:
                return None
            version = db.execute("INSERT INTO copies (person, device, saved_at, hours, data) VALUES (?, ?, ?, ?, ?)",
                                 (person, device, now.isoformat(timespec="seconds"), hours, packed)).lastrowid
            all_copies = db.execute("SELECT version, saved_at FROM copies WHERE person = ? ORDER BY version DESC", (person,)).fetchall()
            db.executemany("DELETE FROM copies WHERE version = ?", [(v,) for v in to_forget(all_copies, now)])
        return version


class Handler(SimpleHTTPRequestHandler):
    store, app = None, None
    timeout = 30
    server_version, sys_version = "yesterdid", ""

    def __init__(self, *args):
        super().__init__(*args, directory=self.app)

    def log_message(self, *args):
        pass  # no trace of who does what

    def answer(self, status, **content):
        body = json.dumps(content, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def signed_in(self):
        kind, _, code = self.headers.get("Authorization", "").partition(" ")
        person = self.store.person(code) if kind == "Bearer" and code else None
        if not person:
            self.answer(401, error="unknown code")
        return person

    def do_GET(self):
        path = self.path.partition("?")[0]
        if path == "/api/health":
            return self.answer(200, ok=True)
        if path == "/api/copy":
            person = self.signed_in()
            return person and self.answer(200, **(self.store.copy(person) or {"version": 0}))
        if self.app and not path.startswith("/api/"):
            return super().do_GET()
        self.answer(404, error="not found")

    def do_HEAD(self):
        if self.app:
            return super().do_HEAD()
        self.answer(404, error="not found")

    def do_PUT(self):
        length = self.headers.get("Content-Length", "")
        if not length.isdecimal():
            return self.answer(411, error="length required")
        if int(length) > MAX_BODY:
            self.close_connection = True
            return self.answer(413, error="too big")
        body = self.rfile.read(int(length))
        if self.path != "/api/copy":
            return self.answer(404, error="not found")
        person = self.signed_in()
        if not person:
            return
        try:
            sent = json.loads(body)
            device, base, data = sent["device"], sent["base"], sent["data"]
            good = isinstance(device, str) and ID.fullmatch(device) and type(base) is int and is_valid(data)
        except (ValueError, KeyError, TypeError, RecursionError):
            good = False
        if not good:
            return self.answer(400, error="not a copy")
        version = self.store.add_copy(person, device, base, data)
        if version is None:
            return self.answer(409, error="another device sent a copy")
        self.answer(200, version=version)


def make_server(store, port, app=None):
    handler = type("Bound", (Handler,), {"store": store, "app": app and str(app)})
    return ThreadingHTTPServer(("127.0.0.1", port), handler)


def main(args=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--db", required=True, type=Path)
    commands = parser.add_subparsers(dest="command", required=True)
    serve = commands.add_parser("serve")
    serve.add_argument("--port", type=int, default=8790)
    serve.add_argument("--app", type=Path)
    commands.add_parser("people")
    for name in ("add", "new-code", "copies", "show"):
        commands.add_parser(name).add_argument("name")
    commands.choices["show"].add_argument("version", type=int, nargs="?")
    options = parser.parse_args(args)
    store = Store(options.db)
    try:
        if options.command == "serve":
            make_server(store, options.port, options.app).serve_forever()
        elif options.command in ("add", "new-code"):
            print(store.set_code(options.name, options.command == "add"))
        elif options.command == "people":
            for name, saved_at, hours in store.people():
                print(f"{name}: {f'{hours:g}h, saved {saved_at}' if saved_at else 'no copy yet'}")
        elif options.command == "copies":
            for version, saved_at, hours, size in store.copies(store.named(options.name)):
                print(f"{version}: {saved_at}  {hours:g}h  {size / 1000:.1f} kB")
        else:
            copy = store.copy(store.named(options.name), options.version)
            if not copy:
                return "no such copy"
            print(json.dumps(copy["data"], ensure_ascii=False, indent=1))
    except KeyError as error:
        return f"nobody is called {error}"
    except sqlite3.IntegrityError:
        return f"there is already someone called {options.name}"
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
