# yesterdid

**[Open yesterdid](https://yesterdid.stark.fr)** (your hours stay on your device), or [try the mockup](https://yesterdid.stark.fr/mockups/projects.html) with made-up data.

On an iPad, open it in Safari, tap Share, then "Add to Home Screen", and use it from there.

A very simple way to record which projects your time went to, after the fact: "oh, I worked 2 hours on this yesterday".

There are no timers to start or stop. You drag a project onto a day, and that allocates 2 hours to it.

## Principles

- **After the fact, and roughly.** An entry is a duration on a day ("2h on Tuesday"), not a start and end time.
- **Quick to fill in.** A drop adds 2 hours, which you can then adjust in 30-minute steps.
- **Local first.** No accounts and no sharing in the first version. Data stays on your machine.

## Approach

1. **Static page first.** Plain HTML, CSS and JavaScript, with no server, framework or build step. We iterate until the interaction feels right.
2. **Server later.** Written in Python, to sync between devices, and perhaps to manage accounts.

A few choices keep the second step easy:

- The interface reaches its data through a small storage layer: browser storage now, the server later.
- Every drop is its own entry. Records have random unique IDs and an "updated at" time, and are marked as deleted rather than removed.
- Data can be exported and imported as JSON, for backups and for the later move to the server. The Excel export is for people to read.

## Status

The first version is being built and tried out; see the [roadmap](ROADMAP.md) and the [issues](https://github.com/fstark/yesterdid/issues).

## Working on it

There is nothing to build: open `index.html`, or run `python3 -m http.server` and open http://localhost:8000.

| Path | What |
|---|---|
| `js/store.js` | The data, saving and undo |
| `js/app.js`, `js/drag.js`, `js/motion.js` | The screen, dragging, animations |
| `js/panel.js` | The projects panel |
| `js/files.js`, `js/xlsx.js` | Excel export, backup and restore |
| `lang/` | The texts, one file per language |
| `sw.js`, `js/update.js` | Offline use, and switching to new versions by itself |
| `mockups/` | The design mockups, for reference |

Before pushing a change to the app, make a new version and run the tests. Once pushed, installed apps switch to it by themselves:

```sh
./release.py
python3 -m venv .venv && .venv/bin/pip install -r tests/requirements.txt   # once
.venv/bin/playwright install chromium webkit                              # once
.venv/bin/pytest -n 5 tests
```
