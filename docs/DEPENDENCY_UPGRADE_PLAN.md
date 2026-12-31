# Dependency Upgrade Plan

This plan turns dependency hygiene into a repeatable process with controlled risk.

## Standing automation

- **Dependabot** (weekly, Monday): grouped minor/patch PRs for the root package, `workers/labs-session-bff`, and GitHub Actions. Majors are ignored — they land through the phases below.
- **Auto-merge**: `.github/workflows/dependabot-auto-merge.yml` arms squash auto-merge on Dependabot minor/patch PRs; branch protection on `main` (required `checks`/`build`/`vitest`/`e2e`) means they only land green.
- **Pre-1.0 "patches" are not safe.** Under semver, `0.0.x → 0.0.y` and `0.x → 0.y` may break the API, yet Dependabot files them as patch/minor and auto-merge lands them on green CI. Green only means something if a test covers the behaviour. `three-bvh-csg` 0.0.17 → 0.0.18 (#67) moved CSG results into brush-local space, and nothing tested the output, so Forms drew every intersection line in the wrong place for four months. Each 0.x runtime package now gets its own Dependabot PR and must name its behaviour tests: § Risky dependencies below.
- **Security fast lane** (weekly): `npm audit --omit=dev --audit-level=high` in `weekly-engineering-health.yml` fails the job and files a `security-audit` issue on high/critical advisories. `npm run audit:advisory` also runs (non-blocking) at the end of `presubmit:push`.
- **Node pin**: `.nvmrc` (Node 22) + `engines` in `package.json`; workflows read `node-version-file: '.nvmrc'` so local/CI stay aligned.

## Risky dependencies

Green CI on a Dependabot PR means only what the tests check. [`scripts/riskyDependencies.mjs`](../scripts/riskyDependencies.mjs)
lists the runtime packages whose update can change what a user sees while every build stays green,
and names the tests that would notice, each with the output it checks.

- **Every 0.x runtime dependency must be listed.** [`src/shared/riskyDependencies.test.ts`](../src/shared/riskyDependencies.test.ts)
  derives the list from `package.json`, so adding one fails until it is registered with at least one
  behaviour test. A 0.x package may not record a gap.
- **Others are listed by judgment:** packages that draw or encode what the user keeps (`vexflow`,
  `lamejsfixbug121`, `pdfjs-dist`). These may record a `gap` with the plan to close it; none does today.
- **The tests run on the bump.** A `package*.json` change puts CI in full mode: full Vitest and every
  Playwright test (`npm run check:e2e-reach`). The guard checks CI's own path patterns against
  `package.json` and `package-lock.json`.

| Package                                    | Tests that see its output                                                                            |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `three`, `three-bvh-csg`, `three-mesh-bvh` | Forms intersection lines in canvas pixels and in world space; Muscle canvas picks vs three's raycast |
| `@ffmpeg/ffmpeg`, `@ffmpeg/util`           | Drums OGG and FLAC exports decode to the WAV's length and loudness                                   |
| `essentia.js`                              | 100/120/140 BPM drum loops detected within 2%                                                        |
| `vexflow`                                  | Visual baselines; playback highlight; Drums score export                                             |
| `lamejsfixbug121`                          | Drums MP3 export decodes to the WAV's length and loudness                                            |
| `pdfjs-dist`                               | Zine Box reader paints each page of an imported PDF in its own colour                                |

### One Dependabot PR per pre-1.0 stack (decided 2026-12-02)

The 0.x stacks each get their own Dependabot group, above the `minor-and-patch` catch-all:
`three` (with `three-bvh-csg`, `three-mesh-bvh`, `@types/three`, `@react-three/*`), `ffmpeg`
(`@ffmpeg/*`) and `essentia`. Each PR is still auto-merged on green.

Why:

- **A break is one revert.** #67 landed `three-bvh-csg` 0.0.18 inside a group; when the Forms bug
  surfaced four months later, nothing pointed at the package. Alone in a PR, the merge commit names it.
- **A red run holds back one stack, not the week.** A single failing package blocked whole group PRs
  before (issue #178: 5 of 5 CI failures were one React peer conflict).
- **Cost is CI minutes, which are free on this public repo, and no owner attention**, since green PRs
  merge themselves. At most four extra PRs a week, and only when those packages release.
  `open-pull-requests-limit` went from 5 to 10 so they cannot starve the catch-all.

Packages that peer on each other stay in one group. Splitting `three` from `three-bvh-csg` would
propose versions that `npm ci` rejects on the peer range, the failure the React hold exists for
(§ Version holds). Dependabot puts a package in the first group it matches, so the stacks sit above the
catch-all; the guard fails if a 0.x package has no group.

Rejected: one group per package. Within a peer-coupled stack it fails `npm ci`; elsewhere the
stacks above already are single packages.

## Version holds

A hold keeps a package below a version that something we use does not accept yet.
`src/shared/riskyDependencies.test.ts` fails when no peer range in the lockfile accepts the installed
version and refuses the held one. Then move the hold to the new limit, or delete it. A Dependabot
group PR that widens such a peer range goes red until someone moves the hold, which is intended.

| Hold                         | Where            | Reason (2026-12-30)                                        |
| ---------------------------- | ---------------- | ---------------------------------------------------------- |
| `react`, `react-dom` `<19.4` | `dependabot.yml` | `@react-three/fiber` 9.8.2 accepts `>=19 <19.4`            |
| `typescript` `~6.0.0`        | `package.json`   | `typescript-eslint` 8.77 accepts `<6.1.0`                  |
| `@ffmpeg/core` `0.13.0`      | `package.json`   | `audioCodecs.ts` checks the hash of the files it downloads |

## Baseline Commands

- `npm run deps:outdated` — inspect drift.
- `npm run deps:update:safe` — in-range patch/minor updates via `npm update`.
- After any update batch, run: `npm run lint && npm run typecheck && npm run knip && npm run test:fast && npm run test:e2e:smoke && npm run build`.

## Upgrade Phases

### Phase 1: Safe Drift Control (ongoing)

- Run `npm run deps:update:safe` on a regular cadence (at minimum once per release cycle).
- Keep the lockfile current and validated by full presubmit checks.
- No SemVer-major moves in this phase.

### Phase 2: Toolchain Major Bundle

Upgrade together in one branch:

- `vite` major
- `@vitejs/plugin-react` major
- `vitest` major
- `@vitest/coverage-v8` major (couples to vitest)

Why bundled: these packages have tight compatibility coupling.

### Phase 3: Styling Stack Major

- `tailwindcss` v3 → v4 (config rewrite + utility migration review).
- Track side effects on `autoprefixer` and `postcss` in the same PR.

### Phase 4: Type System Major

- `typescript` major plus ecosystem checks (`typescript-eslint`, type-only imports, stricter diagnostics).

### Phase 5: Runtime/Test Ecosystem Majors

- `jsdom` major
- `knip` major, `lint-staged` major, `eslint-plugin-react-hooks` major, `eslint-plugin-react-refresh` major, `vite-plugin-static-copy` major, `@mui/material` major.
- Order by blast radius; do `knip` first (dev-only) and `@mui/material` last.

### Execution Rules

- Upgrade one phase per PR, with no unrelated refactors.
- Run full `npm test`, not only `test:fast`, when the upgrade touches the test runner or `src/shared/beat`.
- Capture before/after test timing and failure deltas in the PR description.
- Any breaking API change lands with a migration note in the touching app's README/ARCHITECTURE.md.

## GitHub Actions Pinning Policy

- **First-party actions** (`actions/*`): pin to the **major version tag** (e.g. `@v5`). GitHub maintains these and backports security fixes across the major.
- **Third-party actions**: pin to a **full commit SHA** plus a comment recording the tag at pin time. Re-bump SHAs on a quarterly cadence.
- All action pins live in `.github/workflows/*.yml` and are audited whenever a workflow is edited.

Current inventory (2026-04-18): every action in use is first-party (`actions/checkout`, `actions/setup-node`, `actions/configure-pages`, `actions/upload-pages-artifact`, `actions/deploy-pages`, `actions/upload-artifact`). No SHA pins required today; revisit if a third-party action is added.

## Upgrade Tracking Table

Update this table whenever a phase PR lands or a non-trivial in-range bump occurs.

| Date       | Phase | Change                                                                                                                                                                                                                                                                                                     | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-03-?? | —     | Initial `DEPENDENCY_UPGRADE_PLAN.md` created                                                                                                                                                                                                                                                               | See March 2026 engineering audit (archived) for context.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-04-18 | 1     | `npm run deps:update:safe` applied; in-range patch/minor updates across dev + prod deps.                                                                                                                                                                                                                   | Full lockfile refresh (lint/typecheck/knip/test:fast all clean). Renamed `tailwind.config.js` → `tailwind.config.cjs` to unblock ESM loader after postcss/tailwind bump.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-04-18 | —     | Documented GH Actions pinning policy (first-party @tag, third-party @SHA).                                                                                                                                                                                                                                 | No third-party actions in use, so no SHA pins required today.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2026-07-19 | 2     | Toolchain major landed: vite 7.3.6→8.1.5, @vitejs/plugin-react 4.7→6.0, vitest 3.2.7→4.1.10, @vitest/coverage-v8 3→4, esbuild 0.27→0.28.1. Dropped `vite-plugin-static-copy` (replaced by a 10-line closeBundle copy plugin — v4's glob engine broke on `../` targets + glob metachars in checkout paths). | Migration notes: `defineConfig` now from `vitest/config` (vite 8 drops bundled vitest types); vitest 4 pool rework (`poolOptions.threads.maxThreads` → top-level `maxWorkers`); constructor mocks must use `function`/`class` (4 test files fixed). Timings ≈ parity: full vitest 108s (was ~110s), build ~55s (was ~60s). `npm audit`: 0 vulnerabilities after bundle.                                                                                                                                                                                                                                                                            |
| 2026-07-19 | 3     | Tailwind v3 → v4 (`tailwindcss` 4.3.3 + `@tailwindcss/postcss`). Six app sheets migrated to `@import "tailwindcss"` + `@config` (legacy JS config kept — custom fonts/colors unchanged). Template utility renames via official codemod (`shadow-sm`→`shadow-xs`, `bg-gradient-*`→`bg-linear-*`, etc.).     | Codemod caveats: it rewrote prose strings ("shadow entity"→"shadow-sm entity") and files in non-Tailwind apps — those were reverted; only the six Tailwind apps kept template changes. MUI selector rules had to move out of `@layer components` (v4 converts layer contents to `@utility`, which rejects non-utility names). `autoprefixer` kept for non-Tailwind sheets.                                                                                                                                                                                                                                                                         |
| 2026-07-19 | 4     | TypeScript 5.8→6.0.3 + typescript-eslint 8.64; eslint-plugin-react-hooks 7 / react-refresh 0.5; globals 17; jsdom 28; knip 6; lint-staged 16; jscpd 5; rollup-plugin-visualizer 7; @types/node 26. Engines → `>=22.13.0`.                                                                                  | BlobPart/`Uint8Array` + Float32Array ArrayBuffer typing fixes; BVH cast via `unknown`. react-hooks v7 Compiler rules kept **off** (classic rules-of-hooks/exhaustive-deps still on) — ratchet later. knip: `ignoreBinaries: ['ffmpeg']`.                                                                                                                                                                                                                                                                                                                                                                                                           |
| 2026-07-19 | 5     | `@mui/material`/`icons-material`/`system` 7→9.2; `@mui/x-date-pickers` 7→9.10. `material-react-table@3.2.1` peers allow MUI ≥6.                                                                                                                                                                            | Codemods: `deprecations/all` + `v9.0.0/system-props` (Stack `alignItems`→`sx`). Manual: `*Outline`→`*Outlined` icons; `MenuProps.PaperProps`→`slotProps.paper`; TextField `InputProps`→`slotProps.input` (EncoreBrandTextField); Typography `sx` arrays; typed styleOverride `theme`. Visual baselines may need Linux CI re-import if screenshots drift. **Post-upgrade spot-check (required):** drums icons FOUC + Playback Settings slider geometry; zines `AppSlider` host tokens; words section field heights + chord `showInputInPopover` — classes `cascade-layer-token-override` / `focus-open-popover-loop` / `parallel-control-geometry`. |
| 2026-07-19 | 6     | TipTap 3.28, `pdfjs-dist` 5.7.284, `three` 0.185.1, `@likemybread/name-generator` 2.0.                                                                                                                                                                                                                     | TipTap: `setContent` options object, `shouldRerenderOnTransaction`, StarterKit `link: false`. pdfjs: `render({ canvas, … })` required. name-generator: object args `{ fantasy, first, gender }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 2026-12-30 | —     | `pdfjs-dist` 5.7.284→6.5.438. In range: `cross-spawn` 7.0.6→7.1.2 and the `fflate` under `three-stdlib` 0.6.10→0.6.11.                                                                                                                                                                                     | `getDocument` takes only an object: `{ url }` or `{ data }`. Zine Box now loads the **legacy** build, main file and worker, because the normal one leaves pages blank before Safari 26.2, Chrome 145 and Firefox 144. `npm audit --omit=dev`: 3 → 0. Lockfile written with `npx npm@11.21.3`; npm 10.9 strips its `libc` fields.                                                                                                                                                                                                                                                                                                                   |
| 2026-12-30 | —     | `react` and `react-dom` 19.2.9→19.3.1, `@types/react` 19.3.0→19.3.4, and with them `scheduler` 0.27→0.28.                                                                                                                                                                                                  | Held below 19.3 for `@react-three/fiber`, which has accepted 19.3 since 9.8. Dropped the holds on `@types/react*`: nothing caps them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Deferred Majors (Snapshot at 2026-04-18)

For reference, the current known outstanding majors at the time of the Phase 1 sweep:

- ~~`vite` 7 → 8, Vitest 4, plugin-react 6~~ (Phase 2 — landed 2026-07-19)
- ~~`tailwindcss` 3 → 4~~ (Phase 3 — landed 2026-07-19)
- ~~`typescript` 5 → 6 + eslint/knip/jsdom tooling majors~~ (Phase 4 — landed 2026-07-19)
- ~~`@mui/material` 7 → 9 + x-date-pickers 9~~ (Phase 5 — landed 2026-07-19)
- ~~TipTap 2 → 3, `pdfjs-dist` 4 → 5, `three` 0.185, name-generator 2~~ (Phase 6 — landed 2026-07-19)
- ~~`pdfjs-dist` 5 → 6~~ (landed 2026-12-30)
- Still open: react-hooks Compiler rule ratchet

Open majors on 2026-12-30, and what each needs:

- `eslint` 9 → 10, with `@eslint/js`: `eslint-plugin-jsx-a11y` 6.10.2 and `eslint-plugin-react` 7.37.5, both the latest, stop at ESLint 9.
- `typescript` 6 → 7: `typescript-eslint` stops below 6.1.
- `vitest` 4 → 5, with `@vitest/coverage-v8`: no peer blocks it.
- `@testing-library/jest-dom` 6 → 8: Vitest 5 first, and `@testing-library/dom` 10.
- `jsdom` 28 → 31: Node 22.22.2, so raise `engines` (now 22.13).
- `lint-staged` 16 → 17: Node 22.22.1, so raise `engines`.
- `@fontsource/*` 5 → 6: no peer blocks it; check the visual baselines.

Refresh this snapshot each time a phase PR is opened.
