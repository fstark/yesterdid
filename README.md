# yesterdid

**[Open yesterdid](https://yesterdid.stark.fr)** (your hours stay on your device, unless you turn on the automatic backup), or [try the mockup](https://yesterdid.stark.fr/mockups/projects.html) with made-up data.

On an iPad, open it in Safari, tap Share, then "Add to Home Screen", and use it from there.

A very simple way to record which projects your time went to, after the fact: "oh, I worked 2 hours on this yesterday".

There are no timers to start or stop. You drag a project onto a day, and that allocates 2 hours to it.

## Principles

- **After the fact, and roughly.** An entry is a duration on a day ("2h on Tuesday"), not a start and end time.
- **Quick to fill in.** A drop adds 2 hours, which you can then adjust in 30-minute steps.
- **Local first.** No accounts and no sharing. The app works offline, and its data is on the device. If you enter a code, a copy also goes to the server after each change.

## Approach

1. **A static app.** Plain HTML, CSS and JavaScript, with no framework or build step.
2. **A small server.** Python's standard library and SQLite, nothing to install. It keeps copies of the data; syncing between devices comes next.

A few choices keep syncing easy:

- The interface reaches its data through a small storage layer.
- Every drop is its own entry. Records have random unique IDs and an "updated at" time, and are marked as deleted rather than removed.
- Data can be exported and imported as JSON, for backups by hand. The Excel export is for people to read.

## Status

The first version is in use, and the server is being added; see the [roadmap](ROADMAP.md) and the [issues](https://github.com/fstark/yesterdid/issues).

## Working on it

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

Before putting a change online, make a new version and run the tests. Once deployed, installed apps switch to it by themselves:

```sh
./release.py
python3 -m venv .venv && .venv/bin/pip install -r tests/requirements.txt   # once
.venv/bin/playwright install chromium webkit                              # once
.venv/bin/pytest -n 5 tests
./server/deploy.sh                                                         # once committed
```

## The server

It runs on `yesterdid.stark.fr`, which also serves the app. [`server/setup.sh`](server/setup.sh) prepares the machine once, as root; `server/deploy.sh` does the rest, with an account that can only restart its own service.

- Each person has a code, with no account or password. The server keeps only its hash.
- It keeps one copy per hour for a day, then one per day for 60 days, then one per month.
- The copies aren't encrypted: whoever runs the server can read them.
- `server/server.py --help` lists the commands to add someone, replace a lost code, or get an old copy back as a file the app can restore.
