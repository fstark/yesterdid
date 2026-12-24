"""The server by itself, and the app's automatic backup with it."""
import json
import re
import subprocess
import sys
import threading
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import pytest
from conftest import ROOT, App
from test_app import TODAY, sample

sys.path.insert(0, str(ROOT / "server"))
import server as backend  # noqa: E402


class Site:
    """A running server, which also serves the app, with one person."""

    def __init__(self, folder):
        self.db = folder / "hours.db"
        self.store = backend.Store(self.db)
        self.code = self.store.set_code("Ann", new=True)
        self.start(0)
        self.port = self.http.server_port
        self.url = f"http://127.0.0.1:{self.port}/"

    def start(self, port=None):
        self.http = backend.make_server(self.store, self.port if port is None else port, ROOT)
        threading.Thread(target=self.http.serve_forever, daemon=True).start()

    def stop(self):
        self.http.shutdown()
        self.http.server_close()

    def ask(self, method="GET", body=None, code=None, path="api/copy"):
        data = body if body is None or isinstance(body, bytes) else json.dumps(body).encode()
        request = urllib.request.Request(self.url + path, data, {"Authorization": f"Bearer {code or self.code}"}, method=method)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def hours(self, name="Ann"):
        copy = self.store.copy(self.store.named(name))
        return copy and sum(e["hours"] for e in copy["data"]["entries"] if not e["deleted"])


@pytest.fixture
def site(tmp_path):
    site = Site(tmp_path)
    yield site
    site.stop()


def sent(hours=2, device="ipad", base=0):
    return {"device": device, "base": base, "data": sample([("Acme", TODAY, hours)])}


# ---- The server

def test_a_copy_goes_and_comes_back(site):
    assert site.ask() == (200, {"version": 0})
    body = sent()
    body["data"]["projects"][0]["name"] = "Réunion “x” 😀"
    status, answer = site.ask("PUT", body)
    assert status == 200 and answer["version"] > 0
    status, copy = site.ask()
    assert (status, copy["version"], copy["data"]) == (200, answer["version"], body["data"])


def test_only_with_the_code(site):
    assert site.ask(code="nope")[0] == site.ask("PUT", sent(), code="nope")[0] == 401
    assert site.ask(code=site.code.lower().replace("-", " "))[0] == 200
    assert site.code.replace("-", "").encode() not in site.db.read_bytes()
    other = site.store.set_code("Bob", new=True)
    site.ask("PUT", sent())
    assert site.ask(code=other) == (200, {"version": 0})  # each their own
    renewed = site.store.set_code("Ann", new=False)
    assert site.ask()[0] == 401 and site.ask(code=renewed)[1]["version"] > 0


def test_a_device_does_not_replace_what_it_has_not_seen(site):
    first = site.ask("PUT", sent(2))[1]["version"]
    assert site.ask("PUT", sent(3, "phone"))[0] == 409
    assert site.hours() == 2
    second = site.ask("PUT", sent(3, "phone", first))[1]["version"]
    assert site.ask("PUT", sent(4, "ipad", first))[0] == 409
    assert site.ask("PUT", sent(4, "phone", first))[0] == 200  # the answer to its last copy was lost
    assert second > first and site.hours() == 4


@pytest.mark.parametrize("body", [
    b"", b"{", b"[]", b"\xff\xfe", b"[" * 100000, {"device": "a", "base": 0}, {**sent(), "device": "a b"}, {**sent(), "base": "0"},
    {**sent(), "data": {**sent()["data"], "format": "other"}}, {**sent(), "data": {**sent()["data"], "entries": [1]}}, sent(0), sent(25), sent("2"),
])
def test_anything_else_is_refused(site, body):
    assert site.ask("PUT", body)[0] == 400
    assert site.ask() == (200, {"version": 0})


def test_limits_and_unknown_addresses(site):
    request = urllib.request.Request(site.url + "api/copy", b"x", {"Content-Length": "5000001"}, method="PUT")
    with pytest.raises(urllib.error.HTTPError) as error:
        urllib.request.urlopen(request, timeout=10)
    assert error.value.code == 413
    assert site.ask(path="api/other")[0] == 404 and site.ask("PUT", sent(), path="api/other")[0] == 404
    assert site.ask(path="api/health") == (200, {"ok": True})
    alone = backend.make_server(site.store, 0)  # as in production: only the API
    threading.Thread(target=alone.serve_forever, daemon=True).start()
    with pytest.raises(urllib.error.HTTPError) as error:
        urllib.request.urlopen(f"http://127.0.0.1:{alone.server_port}/server/server.py", timeout=10)
    assert error.value.code == 404
    alone.shutdown()


def test_two_devices_at_the_same_moment(site):
    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(lambda n: site.ask("PUT", sent(2, f"device{n}"))[0], range(8)))
    assert sorted(results) == [200] + [409] * 7


def test_older_copies_are_thinned_out(site):
    person, now = site.store.named("Ann"), datetime(2026, 12, 23, 12, tzinfo=timezone.utc)
    moments = [now - timedelta(minutes=20 * n) for n in range(3 * 24 * 3)] + [now - timedelta(days=n) for n in range(4, 200)]
    for moment in sorted(moments):
        assert site.store.add_copy(person, "ipad", 0, sent()["data"], moment)
    ages = [now - datetime.fromisoformat(saved_at) for _, saved_at, *_ in site.store.copies(person)]
    assert ages[0] == timedelta(0)
    assert 23 <= sum(a < timedelta(days=1) for a in ages) <= 25
    assert 58 <= sum(timedelta(days=1) <= a < timedelta(days=60) for a in ages) <= 61
    assert 4 <= sum(a >= timedelta(days=60) for a in ages) <= 6


def test_the_commands(tmp_path):
    def run(*args):
        return subprocess.run([sys.executable, ROOT / "server" / "server.py", "--db", tmp_path / "x.db", *args], capture_output=True, text=True)
    code = run("add", "Zoé").stdout.strip()
    assert re.fullmatch(r"(\w{4}-){3}\w{4}", code)
    assert run("add", "Zoé").returncode == 1 and run("show", "Zoé").returncode == 1 and run("copies", "Bob").returncode == 1
    store = backend.Store(tmp_path / "x.db")
    store.add_copy(store.person(code), "ipad", 0, sent()["data"])
    assert "Zoé: 2h" in run("people").stdout and "2h" in run("copies", "Zoé").stdout
    assert json.loads(run("show", "Zoé").stdout) == sent()["data"]
    assert run("new-code", "Zoé").stdout.strip() != code


# ---- The app

@pytest.fixture
def device(site, browsers, engine):
    """Opens the app, from the site, on as many devices as needed."""
    opened = []

    def go(data=None, **options):
        context = browsers(engine).new_context(**{"locale": "en-GB", "service_workers": "block", "viewport": {"width": 1280, "height": 900}, **options})
        context.set_default_timeout(5000)
        opened.append(App(context, site.url, data=data))
        return opened[-1]

    yield go
    errors = [e for app in opened for e in app.errors]
    for app in opened:
        app.context.close()
    assert not errors


def turn_on(app, code):
    app.page.click("#open-menu")
    app.page.click("#open-server")
    app.page.fill("#code", code)
    app.page.click("#connect")


def all_sent(app):
    app.page.wait_for_function("remote() && !remote().pending && !sendingCopy")


def hours(app):
    return app.page.evaluate("sumHours(liveEntries())")


def test_each_change_is_sent(site, device):
    app = device(sample([("Acme", TODAY, 2)]))
    turn_on(app, "ABCD-1234")
    app.page.locator("#server-error", has_text="isn’t known").wait_for()
    app.page.fill("#code", f" {site.code.lower()} ")
    app.page.press("#code", "Enter")
    app.page.locator("#message", has_text="Automatic backup is on.").wait_for()
    all_sent(app)
    assert site.hours() == 2
    app.add("Garden")
    app.page.click("#open-menu")
    assert "haven’t been sent" in app.page.locator("#last-backup").inner_text()
    all_sent(app)
    assert site.hours() == 4
    app.page.keyboard.press("Escape")
    app.page.click("#undo")
    all_sent(app)
    assert site.hours() == 2
    assert site.code.replace("-", "") not in app.page.evaluate("backupText()")
    app.page.click("#open-menu")
    assert "Last copy sent: 23 December 2026" in app.page.locator("#last-backup").inner_text()
    app.page.click("#open-server")
    app.page.click("#disconnect")
    app.add("Admin")
    app.page.wait_for_timeout(2000)
    assert site.hours() == 2 and app.page.evaluate("remote()") is None


def test_changes_wait_for_the_server(site, device):
    app = device(sample([("Acme", TODAY, 2)]))
    turn_on(app, site.code)
    all_sent(app)
    site.stop()
    app.add("Garden")
    app.page.wait_for_timeout(2000)
    assert app.page.evaluate("remote().pending") and app.page.locator("#banner").is_hidden()
    site.start()
    app.reload()  # nothing is forgotten when the app closes
    all_sent(app)
    assert site.hours() == 4


def test_a_new_device_gets_the_hours_back(site, device):
    site.ask("PUT", sent(3))
    app = device()
    turn_on(app, site.code)
    app.page.locator("#message", has_text="Backup restored.").wait_for()
    assert app.day(TODAY) == [("Acme", 3)] and app.page.locator("#week .block").count() == 1
    app.add("Garden")
    all_sent(app)
    assert site.hours() == 5


@pytest.mark.parametrize("choice, expected", [("#take-server", 3), ("#keep-device", 2)])
def test_choosing_between_two_sets_of_hours(site, device, choice, expected):
    site.ask("PUT", sent(3))
    app = device(sample([("Acme", TODAY, 2)]))
    turn_on(app, site.code)
    app.page.locator("#which").wait_for()
    text = app.page.locator("#which-text").inner_text()
    assert "The server has 3h" in text and "This device has 2h" in text
    app.page.click("#which [data-close]")
    app.reload()  # still undecided: nothing may be replaced
    app.page.locator("#banner-text", has_text="another device").wait_for()
    assert (site.hours(), hours(app)) == (3, 2)
    app.page.click("#banner-act")
    app.page.click(choice)
    all_sent(app)
    assert (site.hours(), hours(app)) == (expected, expected)
    assert app.page.locator("#banner").is_hidden()
    app.add("Garden")
    all_sent(app)
    assert site.hours() == expected + 2


def test_two_devices_with_the_same_code(site, device):
    ipad = device(sample([("Acme", TODAY, 2)]))
    turn_on(ipad, site.code)
    all_sent(ipad)
    phone = device()
    turn_on(phone, site.code)
    all_sent(phone)
    phone.add("Garden")
    all_sent(phone)
    ipad.add("Admin")
    ipad.page.locator("#banner-text", has_text="another device").wait_for()
    assert site.hours() == 4 and hours(ipad) == 4
    assert [n for n, _ in ipad.day(TODAY)] == ["Acme", "Admin"]


def test_a_refused_code(site, device):
    app = device(sample([("Acme", TODAY, 2)]), locale="fr-FR")
    turn_on(app, site.code)
    all_sent(app)
    code = site.store.set_code("Ann", new=False)
    app.add("Jardin")
    app.page.locator("#banner-text", has_text="n’accepte plus le code").wait_for()
    app.page.click("#banner-act")
    app.page.fill("#code", code)
    app.page.click("#connect")
    app.page.click("#keep-device")
    all_sent(app)
    assert site.hours() == 4 and app.page.locator("#banner").is_hidden()


def test_no_reminder_when_backups_are_automatic(site, device):
    data = {**sample([("Acme", TODAY, 2)]), "settings": {"firstUse": "2026-12-01"}}
    app = device(data)
    assert app.page.locator("#banner").is_visible()
    turn_on(app, site.code)
    all_sent(app)
    assert app.page.locator("#banner").is_hidden()
    app.page.evaluate("data.settings.server.pending = true; data.settings.server.sentAt = '2026-12-10T10:00:00Z'; showBanner()")
    assert app.page.locator("#banner").is_visible()
