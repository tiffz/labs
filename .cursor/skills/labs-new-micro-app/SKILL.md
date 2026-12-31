---
name: labs-new-micro-app
description: Wires a new app into Labs once Tiff says keep going or asks for an empty app. Covers day one, then what it needs before it is listed or saves data. Use when adding an app folder under src.
---

<!-- AUTO-GENERATED from .agents/skills/labs-new-micro-app/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# Labs new micro-app

**Only after Tiff said "keep going"** to a [`labs-first-draft`](../labs-first-draft/SKILL.md) toy, or asked for an empty app in so many words. Otherwise go there first: a toy needs none of this.

`<app>` is the folder name and the address. Do only the list the app needs now.

## Day one: live at its address, listed nowhere

1. **Page.** Copy [`app-index.starter.html`](../../../src/shared/templates/app-index.starter.html) to `src/<app>/index.html`. Fill in the title, description, colours and cookie lines, and add `public/icons/favicon-<app>.svg`. Put `<meta name="robots" content="noindex" />` in the head to keep it out of search. Rules: [`app-entry-html.mdc`](../../rules/app-entry-html.mdc).
2. **Code.** Copy [`app-main.starter.tsx`](../../../src/shared/templates/app-main.starter.tsx) to `main.tsx` and [`app-layout.starter.css`](../../../src/shared/templates/app-layout.starter.css) to `<app>-layout.css`, replace every `TODO_APP`, and write `App.tsx` and `<app>.css`. The starter brings the error screen, the crash log and the shortcuts help. Move the whole `<main>` block, header and shell included, into `App.tsx`, as in [`src/lyrefly/App.tsx`](../../../src/lyrefly/App.tsx). `spaGuardrails.test.ts` looks for it there, and the layout file reaches the shell only from inside it.
3. **Docs.** `README.md`, `CUJs.md` and `DESIGN.md`. Start them from the card and what Tiff chose, in your own words: the card quotes Tiff, and this repo is public.
4. **Theme.** Add the app to [`appTheme.ts`](../../../src/shared/ui/theme/appTheme.ts). The starter reads it with `getAppTheme('<app>')`.
5. **Build.** Add a line to `MULTI_APP_INPUTS` in `vite.config.ts`, and `index.html` and `main.tsx` to [`knip.config.ts`](../../../knip.config.ts). Nothing finds a new app for you.
6. **Imports.** Add the name to both lists: [`importBoundaries.test.ts`](../../../src/shared/importBoundaries.test.ts) and [`check-import-boundaries.mjs`](../../../scripts/check-import-boundaries.mjs). Forget one and nothing fails; the app just goes unchecked.
7. **Browser tests.** Add a row with `smoke: true, visual: false` to [`routeRegistry.ts`](../../../e2e/routeRegistry.ts), and a row to `APP_SMOKE_SPECS` in [`run-scoped-e2e.mjs`](../../../scripts/run-scoped-e2e.mjs) with both `app-shells.spec.ts` and `responsive-all-apps.spec.ts`, each with `grep: '/<app>/'`. Without the row, every later change to the app runs the whole suite. Without the second file, it skips the phone check.
8. **Phone.** The main job must work at 390px ([`RESPONSIVE_DESIGN.md`](../../../docs/RESPONSIVE_DESIGN.md)). An app with no row in [`phoneFloorBaseline.json`](../../../e2e/smoke/phoneFloorBaseline.json) may have no accessibility faults and at most 3% small text. Fix them; do not add a row to pass.
9. **Tier.** Add a row to [`app-quality-tiers.json`](../../../docs/app-quality-tiers.json), `experimental` unless Tiff says otherwise. Nothing fails without it, but the nightly run and the reviewers read it.
10. **Size.** Both size checks fail on an app with no line. This writes them. It rewrites every app, so keep only your line in [`bundle-size-baseline.json`](../../../docs/bundle-size-baseline.json) and [`page-load-baseline.json`](../../../docs/page-load-baseline.json).

    ```bash
    node scripts/with-gate-lock.mjs sh -c 'npm run build && npm run report:bundle-size -- --skip-build --update-baseline && npm run check:page-load -- --update-baseline'
    ```

11. **Files it loads.** Commit anything under `public/<app>/` in the same pull request. Borrowed work needs its license and credit (`AGENTS.md` § Never).
12. **Check.** `npm run check:app-quality`, then `npm run presubmit`.

## Before it is listed

1. **Catalog.** Add it to [`labsCatalog.manifest.json`](../../../src/labsHome/labsCatalog.manifest.json) and its icon to [`index.css`](../../../public/styles/index.css) as `.app-icon.<app>`, then run `npm run generate:labs-catalog`. Stages: `in-development` (shown on localhost only), `private` (shown when signed in to a private app), `experimental` and `stable` (public).
2. **Analytics.** Give it a group in `APP_MAP` in [`analytics.js`](../../../public/scripts/analytics.js). A test fails if an app in the catalog has none.
3. **Search.** If it is public, take out `noindex` and add it to [`sitemap.xml`](../../../public/sitemap.xml).
4. **Pictures.** Set `visual: true` in the route row once the look is settled. A new catalog card also changes the home page pictures. Take both from the Linux run in CI, with skill [`labs-visual-regression`](../labs-visual-regression/SKILL.md).
5. **Main journey.** Add `e2e/smoke/<app>-<journey>.spec.ts` with skill [`labs-e2e-smoke`](../labs-e2e-smoke/SKILL.md). That name joins the app's own run without a list.
6. **Links and keys.** Put what is worth sharing in the address ([`labs-url-state`](../labs-url-state/SKILL.md)), and the app's shortcuts in the `Ctrl/Cmd + ?` list.

## Before it saves data

1. **Undo.** `LabsUndoProvider`, and changes that can be undone ([how](../../../src/shared/undo/README.md)).
2. **Long jobs.** [`LabsBlockingJobProvider`](../../../src/shared/jobs/LabsBlockingJobContext.tsx) around imports, uploads and backup.
3. **Google Drive.** Skill [`labs-drive-backup`](../labs-drive-backup/SKILL.md), plus the app's rows in [`labsDrivePortfolioLayout.ts`](../../../src/shared/drive/labsDrivePortfolioLayout.ts) and [`labsGoogleSessionConsumers.ts`](../../../src/shared/google/labsGoogleSessionConsumers.ts).
4. **Synced data.** Run [`labs-architecture-review`](../labs-architecture-review/SKILL.md) on the data model before you build it.

## If it plays sound on a clock

Add a row to [`audioPatternRegistry.ts`](../../../src/shared/audio/platform/audioPatternRegistry.ts) and read [`SHARED_AUDIO_PLATFORM.md`](../../../docs/SHARED_AUDIO_PLATFORM.md).

## Copy from

**Maqam** (small, saves nothing), **Lyrefly** (Drive), **Zine Box** (long jobs), **Muscle Memory** (large files).

If CI catches a step this page missed, fix the page in the same pull request.
