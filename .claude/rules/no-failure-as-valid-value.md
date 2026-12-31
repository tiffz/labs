---
paths:
  - 'src/**/*.ts'
  - 'src/**/*.tsx'
  - 'scripts/**'
  - 'workers/**'
---

<!-- AUTO-GENERATED from .agents/rules/no-failure-as-valid-value.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you write a catch, fallback or default, use useLiveQuery or show stored data, and when a request or probe comes back empty. Unknown, loading, failed or stale must never look like a real answer

# Failure must not look like data

The most common bug here: a function answers an error with a value that looks real. Types, tests and reviews all pass it. Ask of every fallback whether a caller could take it for a real answer.

- **Numbers:** return `null` or `NaN`, never `0`. `catch { return 0 }` told section loops that a dead player was at the start.
- **Lookups:** return `undefined` when nothing is found, never a default that acts like a record.
- **State:** derive it. A remembered flag outlives what it describes.
- **Filled-in values:** mark them (`Note.isPadding`), and report how far you got, not how far you were asked to go.
- **Bounds:** never derive a limit from the thing you test against it. A song length taken from its last marker deleted that marker.

## Stored data: loading is not empty

`useLiveQuery` returns `undefined` until the first answer. Use [`resolveDexieLiveQuery`](../../src/shared/dexie/resolveDexieLiveQuery.ts) or the app's `*Hydrated` flag, never `raw ?? []`.

- Show a spinner (`aria-busy`, `aria-label="Loading …"`), then the empty state only once hydrated, then the list. "Not found" waits too.
- Reindex, sync and auto-select also wait: `[]` before that is not an empty library.

## Your tools fail the same way

- An empty answer from a host means nothing until a host you know is up answers the same command.
- Text missing from a fetched file? Check `Content-Encoding` first: the bytes may be compressed.
- A dead local server is yours to fix, not a reason to ask someone else to look.
