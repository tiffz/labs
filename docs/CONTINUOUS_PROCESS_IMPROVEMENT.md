# Continuous process improvement

Labs treats **how we work** as a product surface alongside the apps. After meaningful sessions, agents and humans should look for durable improvements—not one-off fixes buried in chat history.

**Agent workflow:** skill `labs-session-retrospective` (`.cursor/skills/labs-session-retrospective/SKILL.md`); always-on rule `.cursor/rules/session-retrospective-mandatory.mdc`.  
**Where to put new artifacts:** [`DOCUMENTATION_STRATEGY.md`](DOCUMENTATION_STRATEGY.md).

## When to run a session retrospective

Run a lightweight review when **any** of these apply:

- The session fixed **two or more** bugs or spanned **multiple** subsystems (playback + UI + async I/O, etc.).
- The same **symptom class** appeared more than once (stale state, portal styling drift, render order, async race, empty-state logic).
- Investigation took noticeably longer because **docs, tests, or rules were missing**.
- The user asks for process feedback—or says the session is complete.

Skip or keep it to one sentence when the task was a single, obvious change with no friction.

## What to review

| Question                            | Look for                                                              |
| ----------------------------------- | --------------------------------------------------------------------- |
| What slowed us down?                | Wrong first hypothesis, refactor churn, flaky repro, missing fixtures |
| What was misread?                   | Symptom vs root cause (e.g. “styling” vs portaled menu skin)          |
| What would have **prevented** this? | Rule, doc checklist, shared helper, smoke test, typed state machine   |
| What is already encoded?            | Point to existing tests/rules—avoid duplicate policy                  |

Structure findings as **symptom → root cause class → durable fix** (same fields as [`.github/pull_request_template.md`](../.github/pull_request_template.md) bug handoff).

## Root cause classes (reuse these labels)

- `stale state` — `useEffect` lag, unstable inline props, derived display one frame behind
- `portal styling` — trigger skin ≠ portaled menu skin; click-outside not allowlisted. Audited 2026-07: Piano/Chords/Stanza document-dismiss handlers each scope to their own small ref-contained UI and none embed the portaled drum Edit; re-check when a dismiss handler wraps a surface that portals pickers.
- `render order` — VexFlow beams/highlights at wrong lifecycle step
- `async race` — schedule after stop; missing generation token
- `empty-state logic` — `!data` treated as missing instead of loading
- `fake stopAll` — gain duck without abandoning scheduled voices
- `missing invariant` — undocumented model rule (e.g. selection by id not index)
- `test gap` — logic covered but not user-visible integration
- `ux revision churn` — many human cycles on basic gestalt/theme parity; fix with scoped rule + living checklist
- `hmr false confidence` — presubmit green but dev shell broken after hot reload; hard-refresh affected route
- `wrong-io-tier` — preview UI used session-weight I/O (e.g. Drive `alt=media` before thumbnails, or full-res `dataUrl`s in Zine Studio grids); fix with tier policy + regression test / app rule (`gesture-media-tiers.mdc`, `zines-image-display-tiers.mdc`)
- `revoked-blob-display` — UI showed `blob:` URLs that LRU/cache eviction revoked (`ERR_FILE_NOT_FOUND`, blank thumbs, tab OOM); fix with https-only grid display + invariant tests (see [`GESTURE_MEDIA_STABILITY.md`](GESTURE_MEDIA_STABILITY.md))
- `ux-gestalt` — related controls separated or parallel surfaces use different shells/verbs
- `ux-redundancy` — duplicate copy, progress bars, or controls in one viewport
- `ux-visual-weight` — excessive borders, shadows, card-in-card nesting
- `ux-spec-violation` — padding, contrast, alignment grid breaks
- `ux-journey-overload` — unclear primary action; too many equal CTAs
- `optimistic-ui-gap` — local edit updates chips but shared suggestions/filters read only persisted state; fix with session registry or parent merge (see `gestureTagRegistry.ts`)
- `render-cascade` — lightweight control state in parent re-renders heavy grid/list (fix: isolate state + memo)
- `main-thread-jank` — O(n) sort/shuffle/index on interaction path
- `warmup-storm` — prefetch or queue rebuild on unrelated config changes
- `pedagogy-reveal-gap` — quiz feedback shows ground truth that contradicts the lesson (e.g. identical chips on gray after a perceived-contrast item); fix with induced-read reveal + copy + minimum perceptual delta gates
- `static-hosting-cors` — the local Vite proxy can hide browser CORS or referrer failures on GitHub Pages, so test the direct call from the live site. A CORS failure has no status code: a 404 is an answer from the server, not CORS. That mix-up put guest Drive reads behind a server for six months (see `buildPublicDriveAltMediaUrl.ts`)
- `feasibility-misjudged` — heavy investment in an approach that needed significant **manual human labor** (3D modeling, rigging, pose-matching, asset cleanup) to reach the required quality, when the labor cost and low automation-yield should have been **flagged up front** so the user could choose. Fix: feasibility gate before big new asks — see [`.cursor/rules/feasibility-first.mdc`](../.cursor/rules/feasibility-first.mdc). Prefer a cheap falsifying spike (one import + alignment screenshot) over building the full pipeline first.
- `ci-blocking-idle` — session time burned watching a CI/CD run (≈8–15 min) instead of backgrounding it. Fix: presubmit is the gate; after push arm auto-merge + background `npm run ci:watch` with a failure-only notification and keep working — see [`.cursor/rules/ci-background-watch.mdc`](../.cursor/rules/ci-background-watch.mdc), [`docs/PR_WORKFLOW.md`](PR_WORKFLOW.md) § CI without blocking.
- `css-import-order` — extracted or moved `@import` below other rules; browsers silently drop the import and large UI regions lose all styles. Fix: keep `@import` at file top (after `@charset`/comments only); `npm run check:css-import-order`; document in app `DESIGN.md` when splitting CSS files.
- `css-syntax-error` — orphan braces or missing selector from a partial CSS edit; Vite/PostCSS blocks the app shell at dev time. Fix: `npm run check:css-import-order` (PostCSS parse pass on every `src/**/*.css`).
- `html5-duration-shrink` — media `timeupdate` / `durationchange` / `ended` writers overwrite transport duration with short HTML5 metadata below a longer decoded/fingerprint horizon, cutting off song tails. Fix: sticky max via `resolveStickyTransportDurationSec`; see [`STANZA_PLAYBACK.md`](STANZA_PLAYBACK.md) § Duration trust.
- `warm-state-optimisation` — an optimisation whose correctness depends on state the developer's machine happens to have and a fresh CI runner never does. Parallelising `skills-ref validate` fired 27 concurrent `npx --yes` processes into one shared npx cache; on a warm cache (any machine that has run it before) they all hit and it looks fine, on a cold cache they race and npm dies with `ENOTEMPTY`. Passed locally, failed on CI's first run. Fix: warm the shared resource once serially before fanning out — and when validating a concurrency or caching change, reproduce the COLD path (`npm_config_cache=<empty dir>`, a clean clone, a fresh container), never the path your machine already primed. Related: `fixture-shares-the-bug`, but the missing dimension is environment state rather than fixture data.
- `local-ci-gate-drift` — a blocking CI job with no presubmit counterpart, so a locally-green run still fails the push ~10 minutes later on a gate the author never saw. `check:react-hooks-ratchet` and `check:agent-guidance` both drifted this way and kept CI red on `main` and `dev-integration` for many consecutive runs; re-adding them cost 7 seconds of presubmit. Now machine-enforced by [`src/shared/ciPresubmitParity.test.ts`](../src/shared/ciPresubmitParity.test.ts). Watch for a stale _reason_ in the exclusion comment — this one said the check "takes >3 min" long after `--cache` had made it ~6s.
- `gate-discovered-by-failing` — learning what a gate wants by tripping it in an expensive hook instead of running the cheap check first. Fix: `npm run verify:quick` (~7s) before committing; treat hooks as a backstop, not a discovery mechanism.
- `guardrail-cannot-fail` — a regression test that passes whether or not the bug is present: constant-vs-constant assertions, circular scoring (judging an output with the machinery that produced it), or a "behavioural" check that silently matches nothing. Four instances shipped real bugs in one session. Fix: [`guardrails-must-be-falsifiable.md`](../.agents/rules/guardrails-must-be-falsifiable.md) — break the code, watch the test fail, then restore.
- `guardrail-proxy-assertion` — a guardrail that is falsifiable and well-scoped, and still wrong, because it asserts a **stand-in** for the property rather than the property, and the broken case satisfies the stand-in. Maqam's arpeggio described "tonic, third, fifth, octave" on Saba, which has no octave; the guard asserted the top degree's `octaveOffset === 1`, but Saba's _seventh_ is also written in the next octave, so it passed while the claim stayed false. Asserting the real property — the top note is the tonic an octave up — failed immediately, on exactly that one preset. Fix: before landing a guard, ask what ELSE makes the assertion true; if the answer includes the bug, it is a proxy. Rule: [`guardrails-must-be-falsifiable.md`](../.agents/rules/guardrails-must-be-falsifiable.md) § A fifth shape.
- `guardrail-wrong-referent` — a guardrail asserting the right property against the wrong thing to compare it to. Three shipped in one session, all green while a visible bug sat underneath: "twelve levers, none overlapping" measured the lever bank against **itself**, so a bank at two thirds the octave's scale passed while every lever drifted off the key it labels; "every key name stays readable" measured each colour against its own **background**, which answers "can you read it" and never "do two different meanings look different", so a cell tone sat at CIE76 dE 0.0 from the tonic — the same colour doing four jobs; "the keycap text fits" measured `badge`, a field retired from the UI, while `label` printed `B −503` on the app's central control. The test that catches all three: **if this assertion passes, can a person still see the bug?** The wrong referent is usually the one easier to reach from the module under test, so assert at the last hand before a person sees it. Rule: [`guardrails-must-be-falsifiable.md`](../.agents/rules/guardrails-must-be-falsifiable.md) § A sixth shape.
- `inferred-not-observed` — concluding what a running system DOES from reading its source, when a browser could have answered it. Three times in one session: "`analytics.js` returns an empty file" (it is ~21.6 KB every day — **the sandbox cannot resolve that host**, and a blocked host is indistinguishable from a dead one); "the traffic cannot be in GA4, there is no GA4 tag in the page source" (it plainly was, in the user's screenshot); "the fix is not deployed, `pointercancel` is not in the bundle" (it was — the response was gzipped and the grep ran on compressed bytes). Two were written into a public README and a PR before the user pushed back. Fix: before concluding a remote thing is broken, prove the environment can reach it (`dig +short`, `curl -sI`, `curl --compressed`); hook the call and watch it rather than reading the function; and state which instrument produced a finding, because a reader can discount an inference but not one they think is a measurement. Rule: [`no-failure-as-valid-value.md`](../.agents/rules/no-failure-as-valid-value.md) § Your instrument fails the same way the system does, and [`major-change-review-gates.md`](../.agents/rules/major-change-review-gates.md) § What actually gates a merge (name the instrument).
- `fixture-shares-the-bug` — the test fixture encodes the same wrong assumption as the code, so coverage looks high and the defect is invisible. Every beat fixture was generated at exactly 44100 Hz, the one rate where an 8%-wrong-on-every-song bug cancels; the AudioContext-leak soak seeded a song with no metronome, drums or stems, so it never ran the leaking code. Fix: parametrise over the dimension the bug lives in; seed soak fixtures with the features enabled.
- `silent-wrong-answer` — the system returns a confidently-presented wrong value instead of failing. Essentia read 48 kHz audio as 44.1 kHz and reported every tempo 8% low with **no error and undiminished confidence**; `playNowIfReady` dropped un-decoded hits while the scheduler advanced its cursor. Fix: fail closed at the boundary (assert the precondition and throw), and never let a "skip" advance a cursor. A wrong number presented confidently is worse than no number.
- `per-repeat-allocation` — a loop-repeatable path allocates a scarce resource without releasing it. Stanza minted an `AudioContext` per play **and** per loop wrap in two separate places, and one-shot audio nodes were never disconnected; browsers cap contexts per document, so aux audio went permanently silent before the tab crashed. Fix: allocate once per session, release explicitly, and add a **count-based** test that drives N repeats and asserts the count does not grow.
- `wrapper-worse-than-wrapped` — homegrown post-processing that degrades the library it wraps. 950 lines of tempo heuristics scored 18 points _below_ the single Essentia call underneath them, breaking 9 cases it got right. Fix: measure the wrapper against the bare call before defending it; each heuristic was added to fix one song and never re-validated.
- `two-stores-one-control` — one user-visible control backed by two persisted values that are combined at read time. Stanza's metronome level multiplied a per-song Dexie gain by a global localStorage `masterVolume`, so a slider at 100 played at 50 and neither number matched what you heard. Fix: one persisted value, two views.
- `doc-contradicts-code` — a comment or doc states a behaviour the adjacent code does not implement. A comment promised drums fall back "so sounds still play" three lines above a gate that returned `undefined`; `ARCHITECTURE.md` documented a P0 data-loss bug as the design. Fix: when a comment states a behaviour, that behaviour needs a test; treat doc drift on a data path as a bug, not tidying.
- `product-naming-drift` — user-facing copy uses a legacy or adjacent name for a Labs app (e.g. calling Stanza “Segno”). Fix: [`USER_COPY_STYLE.md`](USER_COPY_STYLE.md) § Cross-app product names + app `AGENTS.md` pitfall + naming regression test.
- `filter-selection-orphan` — a filter/chip narrows the visible set but leaves off-grid items selected, so counts/session queues disagree with what the user sees. Fix: prune selection to visible/eligible ids on filter change (see `gesturePracticeSelection.ts`).
- `hmr-context-identity` — React context object recreated across Provider + hook modules after Fast Refresh (“outside Provider” while Provider is mounted). Fix: pin the context on `globalThis` (see `encoreSyncContextStore.ts`). Audited 2026-07: all other context stores keep `createContext` in a dedicated module separate from the provider (the primary defense); apply the `globalThis` pin only where a flake recurs.
- `drive-resumable-308` — Drive resumable chunk PUTs via `fetch` break because the browser treats HTTP 308 as a redirect. Fix: XHR for chunk PUTs (`driveResumableUpload.ts` + test).
- `network-io-suspended` — background uploads/sync assumed always-on network; offline or suspended tabs lose progress. Fix: resumable session state + explicit resume path (see `gesture-upload-offline-resume.spec.ts`).
- `e2e-port-collision` — parallel Playwright runs or a stale dev server fight over the fixed port; specs fail on connect. Fix: `--strictPort` + `reuseExistingServer` config, one webServer owner per run.
- `local-first-breach` — a flow that should work offline/local-first requires network or a Google account (e.g. Drive-first pack creation). Fix: local-blob foundation with upload-later; see [`LOCAL_FIRST_SYNC.md`](LOCAL_FIRST_SYNC.md).
- `reactive-audio` — audio scheduled reactively on UI/state events instead of a look-ahead scheduler; drifts or stutters under load. Fix: platform scheduler per [`SHARED_AUDIO_PLATFORM.md`](SHARED_AUDIO_PLATFORM.md).
- `icon-fouc-clip` — Material Symbol / note-symbol FOUC boxes crop glyph ink after font/metrics or cascade-layer changes. Two failure modes: (1) `overflow: hidden` with height ≈ font-size; (2) unlayered Google Material Symbols CSS (`font-size: 24px`) beats `@layer components` app rules that reserved a smaller box. Ligature width checks still pass. A third mode: chrome whose height cannot resolve (`height: 100%` / `align-self: stretch` with nothing to stretch against) collapses to content size, so shrinking the icon shrinks the button in lockstep and the ratio never improves — pin a `min-height`. A fourth: a box given `width`/`height` but no `font-size` inherits the vendored 24px default and overflows. Fix: unlayered icon size rules + `overflow: visible` (or slightly undersized font inside radius-clipping parents); guard via `assertVisibleMaterialIconsNotCssClipped` / `materialIconCssWouldClipInk` ([`VISUAL_JUDGE_RUBRIC.md`](VISUAL_JUDGE_RUBRIC.md) T1.1); rule [`material-icon-sizing.md`](../.agents/rules/material-icon-sizing.md). **Measure in a browser — cascade reasoning misleads here.**
- `icon-font-layout-shift` — an icon element still holds its ligature name as literal text until the icon font loads, and a fallback family renders that text far wider than the glyph, so any chrome sized by content is born too wide and snaps narrower on load (measured: Darbuka Play 89px, Piano 126px, Words 125px). Hiding the color alone does not help — layout still flows from the text. Fix: reserve the settled `1em` box during `icons-pending` (`src/shared/ui/icons/materialIcons.css`); never hand layout back with `width: auto` at higher specificity without a matching `html.icons-pending` override. Guard: `e2e/smoke/icon-font-layout-shift.spec.ts`; rule [`material-icon-sizing.md`](../.agents/rules/material-icon-sizing.md).
- `cascade-layer-token-override` — app/host theme tokens in `@layer` lose to unlayered shared CSS (AppSlider purple track, Material Symbols `font-size: 24px`, BPM geometry). Fix: shared primitives resolve via `var(--token, fallback)` **without assigning** the token unlayered; host overrides that must win stay unlayered. See [`THEMING_DECISIONS.md`](../src/shared/components/music/THEMING_DECISIONS.md) § CSS `@layer` Cascade Pitfall.
- `focus-open-popover-loop` — text field opens a popover on `focus`, close returns focus to the field → menu reopens; or close leaves focus on the field so click cannot reopen. Fix: suppress open-on-focus after close + **click `force` open** + Escape `stopPropagation` ([`A11Y_MENU_PATTERNS.md`](A11Y_MENU_PATTERNS.md) § Focus-opens).
- `parallel-control-geometry` — two control types in one panel (e.g. `AppSlider` + `AppLinearVolumeSlider`, or 28px vs 36px fields) look broken even when each is “correct” alone. Fix: one primitive per panel job; one height token for parallel rows ([`SHARED_UI_CONVENTIONS.md`](../src/shared/SHARED_UI_CONVENTIONS.md); visual rubric T1.7 / T1.11).
- `upgrade-spotcheck-gap` — toolchain upgrades land with green CI but miss app-skin regressions (icon FOUC, purple sliders, menu focus loops) because full-page visuals bury small chrome and glyph gates only check width. Fix: post-upgrade 5-app smoke + component contracts (`check:volume-slider`, material icon clip assert, chord reopen Vitest); prefer cropped visual baselines for dense menus when a class recurs.
- `guardrail-coverage-gap` — a guardrail asserts the right invariant, fails honestly when you break what it covers, and still never covers the thing that breaks, because its file set is hand-maintained. Measured: `check:ui-copy` walked `.tsx` only while the copy lived in `.ts`; `backgroundPlaybackGuardrails` named two drivers while the shared scheduler behind all of them went unchecked; `verify:quick` ran the app typecheck, not `typecheck:full`. All three were green while the bug shipped, and all three read as reassurance. Fix: derive the set from a property of the code, assert it is non-empty, fail loudly when an anchor is renamed, and exempt by name with a reason. Rule: [`guardrails-must-be-falsifiable.md`](../.agents/rules/guardrails-must-be-falsifiable.md) § A fourth shape.
- `silent-durability-failure` — a backup/upload writes locally, fails remotely, and swallows the error, so "saved" and "backed up" become indistinguishable in the UI. Measured: both Encore take-upload paths ended in `catch {}`, so quota exceeded, a revoked token and being offline all rendered as "On this device" — identical to the signed-out state, one device away from loss. Fix: classify the failure ([`describeDriveWriteFailure`](../src/shared/drive/describeDriveWriteFailure.ts)), show the reason where the state is shown, and offer a retry **only when retrying could work**. Guard by deriving the upload sites rather than listing them.
- `squash-resync-deferred` — the squash-promotion resync is done at the next push instead of on the merge, so the trunk conflicts with its own shipped work and it surfaces mid-push on unrelated changes. Four occurrences in one session. The procedure was already written ([`PR_WORKFLOW.md`](PR_WORKFLOW.md) § Long-lived branches must resync); the failure was timing, which is why it now sits in [`ci-background-watch.md`](../.agents/rules/ci-background-watch.md) step 4 next to the merge itself.
- `guidance-drift` — agent guidance contradicts code or other guidance (stale links, dead script names, duplicated gates that diverged). Fix: canonical homes + automated checks (`check:doc-links`, `check:agent-docs`).
- `tech-debt` — structural debt without a user-visible bug (oversized files, duplicated stacks, stale scaffolding). Not a bug class; track in [`TECH_DEBT_ROADMAP.md`](TECH_DEBT_ROADMAP.md) with entry criteria and link the row.
- `product-scope-drift` — a feature built without a clear audience, scope, or portfolio fit that overlaps another app, sprawls, or goes unused. Fix: the `labs-pm-review` proposal gate ([ADR 0024](adr/0024-major-change-ux-qa-review-gates.md)) + explicit non-goals in the app README; record deferrals with a re-open trigger in [`TECH_DEBT_ROADMAP.md`](TECH_DEBT_ROADMAP.md).
- `architecture-review-gap` — a one-way-door design decision (data model, sync contract, shared interface) made without alternatives or an ADR, that later churns or erodes. Fix: the `labs-architecture-review` design gate + an ADR + a fitness function (guardrail/ratchet) protecting the invariant.
- `ux-design-review-gap` — a shipped design regression a rendered-UI senior-design pass would have caught (Laws of UX, Material, theming, a11y). Fix: the `labs-ux-review` gate on major UX changes; codify a repeated miss into a visual-rubric row or lint.
- `qa-escaped-defect` — a bug that reached `main` a pre-merge stress test would have caught (edge case, interruption, data loss, usability). Fix: the `labs-qa-review` gate on major features; every confirmed bug leaves a regression test in the same PR.
- `guidance-bloat` — agent guidance that overlaps, drifts, or crowds context instead of staying small and sourced (a redundant subagent, a restated policy, an over-specified rule). Fix: the `labs-agentic-review` gate; prefer a machine check over a paragraph an agent must remember.
- `bug-cluster-unescalated` — several bugs landing in one subsystem (or a recurring root-cause class there) were each patched as isolated symptoms, when the cluster was the signal of a shared architectural fragility (e.g. six Encore playback bugs → one dual-clock defect the static tournament never found). Fix: on ≥3 bugs in a subsystem or a recurring class, escalate to a systemic architecture review (`labs-architecture-audit` / `labs-review-architecture`) before patching the next symptom; record the direction as an ADR + invariant guardrails (see `docs/PLAYBACK_ARCHITECTURE_REVIEW_2026-07.md`, ADR 0025).
- `content-inaccuracy` — user-facing _material_ that is factually or pedagogically wrong, or a generator that produces invalid/blank artifacts (8 Scales exercises rendered nothing; a Sight exercise graded the perceptually-wrong answer as correct). Types/lint/screenshots all pass — the accuracy attribute has no compiler. Fix: an **exhaustive** content-integrity test (iterate the whole reachable set, not a sample) + domain-expert review on material change. See [`CONTENT_ACCURACY.md`](CONTENT_ACCURACY.md), rule `content-integrity.md`.
- `test-races-app` — a test looks in a separate step from the one that makes the thing happen, so it can look too early, too late or at something already replaced. Fix: start listening before acting, find and measure in one page call, and never ask "is it happening now?" about something that ends by itself. CI runs every new or changed spec once a second behind the page, where such a race is lost every time ([`FLAKY_TESTS.md`](FLAKY_TESTS.md#tests-that-race-the-app)).
- `flaky-test-merged` — a test that fails sometimes passed once and merged, and then every branch paid for it. One cost 21 red runs in 7 hours. Fix: `npm run test:e2e:repeat -- <spec>` before pushing; CI repeats every changed spec.
- `merges-crossed` — two pull requests each passed, but not together, so `main` went red. Fix: before arming auto-merge, look for open pull requests that touch the same files, and take `main` in again once they land ([`PR_WORKFLOW.md`](PR_WORKFLOW.md) § 4).
- `outside-fault-fails-check` — a short fault at a service we do not run reads as our break. Fix: decide in the check which of its faults to look at twice, and fail when they last.
- `heavy-page-ci-flake` — a smoke/heuristic that runs a `page.evaluate` scan on a WebGL or large-catalog page times out under CI's software renderer while passing in <1s locally, because the scan competes with the page's still-running main-thread work (`/muscle/`, `/ui/` responsive floor). Fix: let the page settle (`waitForLoadState('networkidle')`, bounded) before scanning, give known-heavy routes timeout headroom via `smokeVisibleTimeoutMs`, and make WebGL-incompatible tools (Lighthouse) advisory for those routes — not a blanket timeout bump.

- `single-surface-guard` — an invariant is enforced at **one** call site or one entity while N siblings share the same contract unguarded (the "fixed 1 of N" pattern: VexFlow font-gate only on drums; merge-policy exhaustiveness only on `EncoreSong`; tombstone-scope resting on an undocumented accident). Fix: replace the point-guard with an **enumerate-all-surfaces ratchet** (walk the tree, assert every module in the class routes through one shared primitive), so new surfaces inherit the guard. See [`QUALITY_TOURNAMENT_2026-07.md`](QUALITY_TOURNAMENT_2026-07.md) Class A.
- `parallel-registry-drift` — the same fact is hand-maintained in ≥3 places with no cross-check (app slug across `APP_DIRS` lists + manifest + entry HTML + baselines; homepage catalog). Fix: one machine-readable source of truth that every consumer **derives** from, plus a divergence check that red-fails on mismatch. See [`QUALITY_TOURNAMENT_2026-07.md`](QUALITY_TOURNAMENT_2026-07.md) Class B.

This list is **canonical** — [`docs/AGENT_INVARIANTS.md`](AGENT_INVARIANTS.md) and [`docs/UX_AGENT_GUIDE.md`](UX_AGENT_GUIDE.md) link here instead of keeping copies. Add a new class only when several future bugs would share it.

## Standing regression-pattern review + tech-debt tournament

The retrospective (below) raises the floor one session at a time; this recurring review audits **whether the floor actually rose** — catching the `single-surface-guard` failure mode where a fix landed on one surface (or as prose) and the class kept biting. It is a read-only multi-agent workflow (regression archaeologists + tech-debt tournament judges by lens + a chair) — see [`QUALITY_TOURNAMENT_2026-07.md`](QUALITY_TOURNAMENT_2026-07.md) for the 2026-07 run and the reusable workflow shape.

**When it runs:** quarterly (with the guidance-eval 90-day gate), **or** triggered early by any of: (a) the same root-cause class appears a **3rd** time across sessions (2nd is codify-on-second; 3rd means the point-fix failed and a class-level ratchet is owed); (b) a roadmap/backlog row is deferred **twice**; (c) a data-loss or critical-severity regression ships to `main`.

**What it must output** (all four, or it didn't run): (1) ranked confirmed-findings, each grounded in `path:line`/commit sha, scored, deduped, lens-tagged; (2) any new root-cause labels for the canonical list above; (3) a waved plan mapping each winner to a [`QUALITY_SYSTEM.md`](QUALITY_SYSTEM.md) mechanism so it lands as a **failing gate, not a backlog row**; (4) a baseline/roadmap delta (ratchet baselines committed, [`TECH_DEBT_ROADMAP.md`](TECH_DEBT_ROADMAP.md) rows opened/closed). The grand-prize item lands or is scheduled the same cycle.

## Where to codify improvements

Prefer **enforcement + one canonical doc** over long narrative. In priority order:

1. **Regression test** — Vitest for logic; Playwright smoke for user-visible integration (`e2e/playback-ui-regressions.spec.ts` is the pattern for cross-app smokes).
2. **Cursor rule** (`.cursor/rules/*.mdc`) — file-scoped, under ~50 lines, concrete examples; or repo **skill** for multi-step workflows (`.cursor/skills/`).
3. **Checklist in living docs** — `SHARED_UI_CONVENTIONS.md`, `PLAYBACK_HOOK_PATTERN.md`, app `DEVELOPMENT.md`.
4. **PR template / workflow** — handoff fields humans and agents reuse.
5. **ADR** — only for **material** cross-cutting decisions ([`docs/adr/README.md`](adr/README.md)).

**Codify on second occurrence:** if the same **root cause class** shows up twice in one session or across two sessions, **implement** a durable artifact (test, rule, smoke, doc section) in the same PR when practical — do not wait for a third incident or only add a backlog row.

Implement in the **same PR** when the user asked to codify **or** the root cause class hit twice; otherwise **offer** a short prioritized list and let the user choose.

## Handoff types

| Name                      | Purpose                                | Doc                                  |
| ------------------------- | -------------------------------------- | ------------------------------------ |
| **Iteration handoff**     | Next person needs mid-task state       | `DEVELOPMENT.md` § Iteration handoff |
| **Process retrospective** | Improve workflow after a session       | This file                            |
| **Bug-fix handoff**       | Record symptom class for searchability | PR template                          |

## Agent default at session end

Before closing a substantial session:

1. **Deliver** a retrospective using the skill template (bullets, not an essay)—**required**, not optional.
2. If improvements are clear and low-risk, **propose** specific files (rule, doc section, smoke test, `UX_AGENT_GUIDE` section).
3. If the user asked to codify—or the same root cause class appeared twice—**implement** and run `npm run presubmit`.
4. Record what landed in the PR **Process improvements** section; deferrals in [`PROCESS_BACKLOG.md`](PROCESS_BACKLOG.md).

Always-on rule: [`.cursor/rules/session-retrospective-mandatory.mdc`](../.cursor/rules/session-retrospective-mandatory.mdc).

Do not turn every typo fix into a process initiative. Scale effort to session complexity.

## Session throughput (cut wall-clock and tokens)

Always-on rule: [`.agents/rules/session-throughput.md`](../.agents/rules/session-throughput.md). Background: [`SESSION_THROUGHPUT.md`](SESSION_THROUGHPUT.md).

## Examples already in the repo

| Session pain                              | What we codified                                                                                                                        |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Portaled sound menu wrong color           | `SHARED_UI_CONVENTIONS.md` checklist + `playback-ui-regressions.mdc` + e2e smoke                                                        |
| Drum highlight / stop latency             | `PLAYBACK_HOOK_PATTERN.md` + generation-token tests                                                                                     |
| “Song not found” flash                    | Empty-state rule + e2e smoke                                                                                                            |
| Encore chord paint selection bugs         | `encore-originals-chord-paint.mdc` + `originals/DEVELOPMENT.md`                                                                         |
| Nested drum Edit closes host menu / jumps | `isDrumPatternEditMenuTarget` + `resolveEventTargetElement`; frozen `anchorPosition`; `inline-drum-ux.mdc` + SHARED_UI nested checklist |
| Performance UX revision churn             | `PERFORMANCE_UX.md` checklist + `encore-performance-ux.mdc` + component map                                                             |
| UI shipped broken until manual QA         | `presubmit` + `npm run build` for shell changes + `encore-performance-routes` smoke                                                     |
| Dexie `undefined` → false empty           | `resolveDexieLiveQuery` + `dexie-live-query-empty-states.mdc` + `*Hydrated` flags                                                       |

Use these as templates for the **kind** of artifact to add next time—not as a mandate to duplicate structure.
