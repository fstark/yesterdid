# yesterdid

**[Try the mockup](https://fstark.github.io/yesterdid/mockups/projects.html)** (made-up data, nothing is saved)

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

The mockups are done and the first version is next. The reference design is [mockups/projects.html](mockups/projects.html). See the [roadmap](ROADMAP.md) for what comes next.
