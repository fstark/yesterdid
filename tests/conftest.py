"""Serves the app on this machine and opens it in Chromium and in WebKit (Safari's engine)."""
import contextlib
import functools
import http.server
import json
import threading
from datetime import datetime
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parent.parent
NOW = datetime(2026, 12, 23, 10, 0)  # a Wednesday


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextlib.contextmanager
def serving(folder):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=folder))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}/"
    server.shutdown()


@pytest.fixture(scope="session")
def url():
    with serving(ROOT) as address:
        yield address


@pytest.fixture(scope="session")
def browsers():
    with sync_playwright() as p:
        opened = {}

        def get(name):
            if name not in opened:
                opened[name] = getattr(p, name).launch()
            return opened[name]

        yield get
        for browser in opened.values():
            browser.close()


class App:
    """The open app, with shortcuts to act on it and to look at its days."""

    def __init__(self, context, url, now=NOW, data=None):
        self.context, self.url, self.errors = context, url, []
        self.page = context.new_page()
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.clock.set_fixed_time(now)
        if data is not None:
            text = data if isinstance(data, str) else json.dumps(data)
            self.page.add_init_script(f"if (!sessionStorage.seeded) {{ sessionStorage.seeded = 1; localStorage.setItem('yesterdid', {json.dumps(text)}); }}")
        self.page.goto(url)

    def settle(self):
        self.page.wait_for_function("document.getAnimations().every(a => a.playState !== 'running')")

    def day(self, day):
        """The day's blocks from the floor up, as (name, hours)."""
        return [tuple(x) for x in self.page.evaluate("day => entriesOf(day).map(e => [projectById(e.project).name, e.hours])", day)]

    def on_screen(self, day):
        """The same, read from the blocks' places on the screen."""
        self.settle()
        return self.page.evaluate("""day => [...document.querySelectorAll(`[data-day="${day}"] .block`)]
            .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top).map(b => b.querySelector('span').textContent)""", day)

    def tiles(self):
        return self.page.locator("#projects .name").all_inner_texts()

    def add(self, name):
        """Finds or creates a project with the keyboard, which adds 2h to the big day."""
        self.page.fill("#find", name)
        self.page.press("#find", "Enter")
        self.settle()

    def tile(self, name):
        return self.page.locator("#projects .project", has_text=name).first

    def block(self, day, name):
        return self.page.locator(f'[data-day="{day}"] .block', has_text=name).first

    def column(self, day):
        return self.page.locator(f'[data-day="{day}"]')

    def drag(self, source, target, at=0.5, drop=True):
        """Drags to a height in the target: 0 is its top, 1 its bottom."""
        self.settle()
        a, b, mouse = source.bounding_box(), target.bounding_box(), self.page.mouse
        mouse.move(a["x"] + 30, a["y"] + a["height"] / 2)
        mouse.down()
        mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] * at, steps=6)
        if drop:
            mouse.up()
            self.settle()

    def reload(self):
        self.page.reload()


@pytest.fixture(params=["chromium", "webkit"])
def engine(request):
    return request.param


@pytest.fixture
def start(browsers, url, engine):
    contexts, apps = [], []

    def go(now=NOW, data=None, **options):
        settings = {"viewport": {"width": 1280, "height": 820}, "locale": "en-GB", "timezone_id": "Europe/Paris", "service_workers": "block"}
        context = browsers(engine).new_context(**{**settings, **options})
        context.set_default_timeout(5000)
        contexts.append(context)
        apps.append(App(context, url, now, data))
        return apps[-1]

    yield go
    errors = [e for app in apps for e in app.errors]
    for context in contexts:
        context.close()
    assert not errors


@pytest.fixture
def app(start):
    return start()
