---
paths:
  - 'src/**/index.html'
  - 'docs/adr/**/*'
  - 'vite.config.ts'
  - 'playwright.config.ts'
  - 'scripts/check-import-boundaries.mjs'
  - 'src/**/routes/**/*'
  - 'src/shared/importBoundaries.test.ts'
  - 'workers/**/*'
  - 'src/shared/debug/**'
  - 'src/shared/utils/serverLogger.ts'
---

<!-- AUTO-GENERATED from .agents/rules/platform.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you edit an app's index.html, routing, hosting, sign-in, storage, sync contracts, import boundaries or a worker, add a server route, proxy, cache or library to get around a limit, or need data from a running app

# Platform

## Decisions

- A change to routing or hosting, sign-in, storage, sync contracts, or the rules for new apps or import layers gets an ADR in the same pull request ([how](../../docs/adr/README.md), skill `labs-write-adr`). Point `DEVELOPMENT.md` at it if it states repo policy. Routine features and small refactors get none.
- Before you add a server route, proxy, cache or library to get around an outside limit, search `docs/adr/`, rejected options included. Then show the limit is real: keep the raw failure beside a control that works, from where the user is.
- If your change has to reword the sentence that forbids it, stop and change the ADR first.

## An app's `index.html`

Copy [`app-index.starter.html`](../../src/shared/templates/app-index.starter.html), and add the page to `MULTI_APP_INPUTS` in `vite.config.ts` (skill `labs-new-micro-app` has the rest). `spaGuardrails.test.ts` checks most of the head. It does not check that:

- `color-scheme` and the inline critical `<style>` match the app's resting background, and that style stays under 400 bytes.
- The page keeps the starter's `lang`, charset, viewport and `no-cache` tags.
- `theme-color` is set, and `--labs-cc-accent` matches it.
- The favicon and touch icon are the app's own, and public pages have a canonical URL and share tags.
- The cookie consent stylesheet, accent and script are all there. Never load `/scripts/analytics.js` yourself: consent does.
- Fonts come from `@fontsource/*` (`src/shared/ui/fonts/appFonts.ts`). The build adds the install block; never add a manifest or service worker.

## Data from a running app

In local dev, read it yourself through a `/__debug_*` endpoint. Never ask the user to forward it.

- `/__debug_log` prints to the dev console, `/__debug_snapshot` writes `.debug-snapshots/`, `/__debug_audio_trace` writes `.debug-audio-traces/`.
- To add one, copy `/__debug_snapshot`: register it in `configureServer` so it never reaches a build, post only when `import.meta.env.DEV` with `keepalive` or `sendBeacon`, and ignore its folder in git.
- Strip tokens and personal data, and scrub URLs as `sanitizeRouteForBeacon` does.
- In production there is only **Copy bundle** in LabsDebugDock ([ADR 0026](../../docs/adr/0026-tiered-debug-access.md)).
