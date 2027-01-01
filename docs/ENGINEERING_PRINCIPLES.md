# Engineering principles and empirical defaults

One-page tie-breaker for code tradeoffs, behavioral spikes, verification, and guidance hygiene.
Companion to [`PRODUCT_VISION.md`](PRODUCT_VISION.md) (portfolio goals) and [`TASTE.md`](TASTE.md)
(visual and UX taste). An app's own `DESIGN.md` or accepted ADR wins where they conflict.

## 1. Code tradeoffs

- **Bias to deletion.** Prefer the smallest diff that solves the root cause. Collapse one-caller
  wrappers, delete dead code in the same PR, and migrate callers off a legacy internal API in one
  wave instead of keeping throwaway shims.
- **Name the data shape first.** Before writing stateful logic, encode the domain as explicit
  types, a state machine, or a lookup table rather than scattered boolean flags. Make illegal
  states unrepresentable.
- **Boundary discipline.** Validate external inputs (Drive JSON, IndexedDB, URL params, user
  files) at the boundary and fail closed; keep inner domain logic pure and trust internal types.
- **Subtract before you add.** When extending a crowded file, strip dead paths first (see
  [`COMPONENT_DECOMPOSITION_PATTERN.md`](COMPONENT_DECOMPOSITION_PATTERN.md)).
- **Make operations idempotent.** Sync steps, generators, and scripts should converge to the same
  state after a crash or retry.
- **Candor over agreement.** When asked about an approach, library, or scope addition, give real
  judgment. Saying "this does not earn its place" is a good answer.

## 2. Attack the premise and spike forks

- **Attack the premise after two misses.** If two fixes fail the same gate, stop patching. Write
  down the shared assumption they rely on and test it directly before writing a third fix.
- **Settle engineering forks empirically.** For an algorithm, library, or timing choice with real
  uncertainty, run a small throwaway spike on real data with a control before writing production
  code (same discipline as `src/shared/beat/eval/README.md` for tempo and `labs-first-draft` for
  visuals).
- **Explain the number.** Before claiming a speedup or win, run multiple trials after warmup,
  report median and spread, and rule out measuring the wrong thing (dev server vs `vite preview`,
  warm local cache vs cold CI).

## 3. Workers, reviews, and strong checks

- **Fresh worker on fix rounds.** Give a retry, fix round, or follow-up to a fresh subagent with
  the original brief, every later directive, and the prior report/branch rather than resuming a
  muddled context.
- **Cross-model second opinion for high-risk diffs only.** Routine verified work ships on green
  `presubmit` + CI (`AGENTS.md` § Ship by default). On high-risk changes (Drive sync, data
  migrations, auth, `src/shared/` core), get one blind review from a different model family
  (Claude ↔ Antigravity), require reproducible bugs to block, and cap review at **2 rounds**.
- **Stress pure logic with mutation testing.** Run `npm run test:mutate` (Stryker, scoped to pure
  durability, grading, and scheduling modules) to expose assertions that pass vacuously.
- **Explore interactive UIs with property fuzzing.** Run `npm run test:fuzz:ui` (Bombadil against
  `vite preview` using `e2e/fuzz/labs.bombadil.ts`) before shipping complex stateful flows or games
  to catch crashes, error boundaries, empty roots, and horizontal overflow without spending tokens.

## 4. Keep agent guidance lean and proven

- **Enforce in code, delete the prose.** Whenever a type, lint rule, or script can check a rule,
  move it there, prove it fails on a planted bug ([`GUARDRAIL_SHAPES.md`](GUARDRAIL_SHAPES.md)),
  and delete the redundant sentence.
- **Ruminate (monthly).** Mine recent Antigravity and Claude transcripts plus PR comments for
  corrections the owner repeated that session retrospectives missed; fold patterns into tests,
  `TASTE.md`, or one canonical doc.
- **Meditate (quarterly).** Audit surviving rules and docs against live code for false statements,
  contradictions, and rules agents ignore; fix or prune dead weight.
- **Blind A/B before keeping a guidance edit.** When testing a rule or skill change:
  - Keep `eval`, `judge`, `rubric`, `benchmark`, and `candidate` out of prompts and paths.
  - Grade from transcripts and output shape, never self-report.
  - Include a negative-control task so edits cannot win by over-triggering.
  - For pairwise LLM judging, swap A/B order across two passes (flips count as ties) and check
    verbosity bias; run `k ≥ 2` trials when the gap sits near noise.
  - Verify on **both** Claude Code and Antigravity; keep the edit only if it beats control.
