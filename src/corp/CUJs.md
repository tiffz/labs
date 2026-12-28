# Critical user journeys: Corp

Index: [`docs/CRITICAL_USER_JOURNEYS.md`](../../docs/CRITICAL_USER_JOURNEYS.md).

## CUJ-001: Get the joke in one move

**Primary goal:** Open the game, walk into the first bug, and see it become Kevin's.

| Step | Action                              | Performance budget (p95)         | Verification                   |
| ---- | ----------------------------------- | -------------------------------- | ------------------------------ |
| 1    | Open `/corp/`                       | Floor drawn ≤ 3 s (hard refresh) | `e2e/smoke/app-shells.spec.ts` |
| 2    | Tap or walk into the first bug      |                                  | `src/corp/e2e/wontfix.spec.ts` |
| 3    | Get 3 approvals, reach the elevator |                                  | `src/corp/e2e/wontfix.spec.ts` |
