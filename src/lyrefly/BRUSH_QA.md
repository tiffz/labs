# Lyrefly Brush Engine QA Guide

How we verify ink feel, prevent regressions, and tune brushes against Procreate on real hardware.

## Automated QA tiers (run on every PR)

1. **Tier 1 — Physics & Sample-Rate Invariance (`src/lyrefly/studio/engine/pentelBrushPhysics.test.ts`)**
   - Checks dynamic range (`maxWidth / minWidth > 8x` on Pentel), pressure monotonicity, velocity flick taper, dry-brush filament split, and adversarial inputs (`dt = 0`, `NaN`, `pressure = 0`, 180° reversals).
   - Feeds the same analytical curve at **60 Hz, 120 Hz, and 240 Hz** and verifies tip path, peak belly, and mean width converge within `< 4%`.
2. **Tier 2 — 8-Stroke Golden Brush Test Sheet (`src/lyrefly/e2e/lyrefly-brush-qa.spec.ts`)**
   - Renders the canonical 8-stroke sheet (`brushQaCorpus.ts`) through the live Chromium canvas pipeline across Pentel Pocket Brush, G-Pen, Paper-Tooth Ink, and Rough Pencil.
   - Verifies anti-beading on a single-pass 50% opacity glaze stroke (peak alpha stays `<= 142 / 255`, never compounding toward 255).
   - Verifies 60 Hz vs 240 Hz rendered pixel SSIM `>= 0.96`.
3. **Tier 3 — Real Apple Pencil Trace Corpus (`src/lyrefly/studio/engine/__fixtures__/pencilTraces/`)**
   - Replays captured iPad Apple Pencil traces (`pressure`, `altitude`, `azimuth`, `twist`, coalesced timestamps) through the live engine.
4. **Tier 4 — Frame-Time & Memory Budget**
   - Asserts `< 0.1 ms/sample` physics math in Vitest and verifies 200 consecutive strokes stay within bounded tile allocation without frame stalls in Playwright.

## Tier 5 — Real-iPad Blind A/B Feel Rubric (2 minutes)

Open `https://labs.tiffzhang.com/lyrefly/#/sketch/new?debug=1` on iPad Safari next to Procreate. Turn on **Palm lock**, select **Pentel Pocket Brush**, and score 1–5 on each mark:

1. **Hairline entry:** Does a feather-light touch land a crisp `< 1.5 px` hairline without a fat start blob?
2. **Belly control:** Can you press smoothly from hairline to thick shadow on one curve without stepping?
3. **Lift taper snap:** Does a quick upward flick snap to a razor needle tip instead of a blunt sausage end?
4. **Dry-brush flick:** Do fast angled strokes split into organic nylon bristles over paper tooth?
5. **Perceived lag:** Does the ink stay glued under the Pencil nib during rapid crosshatching?

### Recording your real Apple Pencil trace for CI

1. Open Lyrefly with `?debug=1`, tap **Brush -> Feel Lab**.
2. In the **Brush QA (Debug)** section, tap **Record trace**, draw 10–15 seconds of typical _Slant of Rain_ marks (eyes, hair flicks, jacket folds, crosshatch), then tap **Stop & download JSON**.
3. Drop the exported JSON into `src/lyrefly/studio/engine/__fixtures__/pencilTraces/` so every future brush change replays your exact hand kinematics in CI.
4. Use **Run 8-stroke sheet** in the same debug panel to inspect all 8 canonical strokes live on your iPad screen at 100% zoom.
