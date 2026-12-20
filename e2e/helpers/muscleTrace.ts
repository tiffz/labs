/**
 * Trace setting for every spec that opens Muscle Memory: no DOM snapshots.
 *
 * With them, `/muscle/` took 7 s to boot in CI's production-build lane (worst 34 s) against 0.5 s
 * without a trace, and the tests after it in the same browser stalled too. The film strip costs
 * nothing measurable, so it stays, as do the action log and the failure screenshot.
 *
 * `trace` is a worker option, so `test.use({ trace: MUSCLE_TRACE })` at the top of a spec also gives
 * it a browser of its own, and nothing it leaves running can slow another app's test.
 */
export const MUSCLE_TRACE = process.env.CI
  ? ({ mode: 'retain-on-failure', snapshots: false } as const)
  : 'off';
