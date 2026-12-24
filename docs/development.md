# Development

yesterdid is a static app in plain HTML, CSS and JavaScript, with no framework or build step. A small server, in Python with only its standard library and SQLite, keeps copies of the data. What comes next is in the [roadmap](../ROADMAP.md).

## Working on the app

There is nothing to build: open `index.html`. To have the automatic backup too, run the server with the app, then open http://localhost:8790:

```sh
server/server.py --db /tmp/hours.db add me      # prints a code to enter in the app
server/server.py --db /tmp/hours.db serve --app .
```

| Path | What |
|---|---|
| `js/store.js` | The data, saving and undo |
| `js/app.js`, `js/drag.js`, `js/motion.js` | The screen, dragging, animations |
| `js/panel.js` | The projects panel |
| `js/files.js`, `js/xlsx.js` | Excel export, backup and restore |
| `js/remote.js` | Automatic backup, to the server |
| `server/` | The server, its setup and its deployment |
| `lang/` | The texts, one file per language |
| `sw.js`, `js/update.js` | Offline use, and switching to new versions by itself |
| `mockups/` | The design mockups, for reference |

A few choices keep syncing between devices possible later:

- The interface reaches its data through a small storage layer.
- Every drop is its own entry. Records have random unique IDs and an "updated at" time, and are marked as deleted rather than removed.

## Tests

```sh
python3 -m venv .venv && .venv/bin/pip install -r tests/requirements.txt   # once
.venv/bin/playwright install chromium webkit                              # once
.venv/bin/pytest -n 5 tests
```

## Releasing

Before putting a change online, make a new version, run the tests and commit. Then deploy. Installed apps switch to the new version by themselves.

```sh
./release.py
./server/deploy.sh
```

## The server

It runs on `yesterdid.stark.fr`, which also serves the app. [`server/setup.sh`](../server/setup.sh) prepares the machine once, as root; [`server/deploy.sh`](../server/deploy.sh) does the rest, with an account that can only restart its own service and read its log.

- Each person has a code, with no account or password. The server keeps only its hash.
- It keeps one copy per hour for a day, then one per day for 60 days, then one per month.
- The copies aren't encrypted: whoever runs the server can read them.
- The start of [`server/server.py`](../server/server.py) lists the commands to add someone, replace a lost code, or get an old copy back as a file the app can restore.
