---
paths:
  - 'docs/adr/**/*'
  - 'vite.config.ts'
  - 'playwright.config.ts'
  - 'scripts/check-import-boundaries.mjs'
  - 'src/**/routes/**/*'
  - 'src/shared/importBoundaries.test.ts'
  - 'workers/**/*'
---

<!-- AUTO-GENERATED from .agents/rules/architecture-decisions.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you change routing, hosting, sign-in, storage, sync contracts or import boundaries, or add a server route, proxy, cache or library to get around a limit. Search docs/adr, then record the decision

# Architecture Decision Records

When you introduce or change a **material** cross-cutting behavior—**client routing vs static hosting**, **OAuth / storage / sync contracts**, **new micro-app or import-layer rules**—add **`docs/adr/NNNN-short-title.md`** in the same PR when practical, following [`docs/adr/README.md`](../../docs/adr/README.md). Update [`DEVELOPMENT.md`](../../DEVELOPMENT.md) if repo-wide policy text should point at the ADR.

Before you add a server route, proxy, cache or dependency to get around an outside limit, search `docs/adr/` for it, rejected alternatives included. Then show the limit is real: save the raw failure beside a control that works, from where the user is. If your change has to reword the sentence that forbids it, stop and change the ADR first.

Do not use ADRs for routine features or small refactors unless they establish a new pattern others must follow.
