---
name: labs-new-micro-app
description: Wires a new app into Labs once Tiff says keep going or asks for an empty app. Covers day one, then what it needs before it is listed or saves data. Use when adding an app folder under src.
---

<!-- AUTO-GENERATED from .agents/skills/labs-new-micro-app/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# Labs new micro-app

**Only after Tiff said "keep going"** to a [`labs-first-draft`](../labs-first-draft/SKILL.md) toy, or asked for an empty app in so many words. Otherwise go there first: a toy needs none of this.

## Day one: live at its address, listed nowhere

```bash
npm run new:app -- <app> "<Name>"
```

`<app>` is the folder name and the address. The script makes an empty app that passes presubmit, and prints every file it made or edited. Then, by hand:

1. **Words and look.** Write the description in `index.html`. Draw the icon. Choose the colours in `index.html`, [`appTheme.ts`](../../../src/shared/ui/theme/appTheme.ts) and `<app>.css`: the three must match.
2. **Docs.** Fill `README.md`, `CUJs.md` and `DESIGN.md` from the card and what Tiff chose, in your own words: the card quotes Tiff, and this repo is public.
3. **Phone.** The main job must work at 390px ([`RESPONSIVE_DESIGN.md`](../../../docs/RESPONSIVE_DESIGN.md)). A new app may have no accessibility faults and at most 3% small text. Fix them; do not add a row to [`phoneFloorBaseline.json`](../../../e2e/smoke/phoneFloorBaseline.json) to pass.
4. **Size.** The script records what the empty app weighs. When a size check says the app grew and the growth is needed, record it again. This rewrites every app, so keep only your line in [`bundle-size-baseline.json`](../../../docs/bundle-size-baseline.json) and [`page-load-baseline.json`](../../../docs/page-load-baseline.json).

   ```bash
   node scripts/with-gate-lock.mjs sh -c 'npm run build && npm run report:bundle-size -- --skip-build --update-baseline && npm run check:page-load -- --update-baseline'
   ```

5. **Files it loads.** Commit anything under `public/<app>/` in the same pull request. Borrowed work needs its license and credit (`AGENTS.md` § Never).
6. **Check.** `npm run presubmit`.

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
4. **Synced data.** Send the data model to `labs-review-architecture` (skill [`labs-review`](../labs-review/SKILL.md)) before you build it.

## If it plays sound on a clock

Add a row to [`audioPatternRegistry.ts`](../../../src/shared/audio/platform/audioPatternRegistry.ts) and read [`SHARED_AUDIO_PLATFORM.md`](../../../docs/SHARED_AUDIO_PLATFORM.md).

## Copy from

**Maqam** (small, saves nothing), **Lyrefly** (Drive), **Zine Box** (long jobs), **Muscle Memory** (large files).

If CI catches a step the script missed, fix the script in the same pull request.
