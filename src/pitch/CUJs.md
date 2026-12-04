# Critical user journeys — Pitch

Index: [`docs/CRITICAL_USER_JOURNEYS.md`](../../docs/CRITICAL_USER_JOURNEYS.md).

## CUJ-001: Sing a note and read its pitch

**Primary goal:** Turn on the mic, sing, and see the note, frequency and whether it is in tune.

| Step | Action                   | Performance budget (p95)                             | Verification                                                                      |
| ---- | ------------------------ | ---------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1    | Open `/pitch/`           | Visualization region ≤ 3 s (dev hard refresh)        | `e2e/smoke/app-shells.spec.ts`                                                    |
| 2    | Start listening and sing | Note, Hz and Flat / In tune / Sharp follow the voice | `e2e/smoke/pitch-detects-sung-note.spec.ts` — an oscillator stands in for the mic |

**Visual states** (`e2e/routeRegistry.ts`): `pitch` — default concept, desktop + mobile.
