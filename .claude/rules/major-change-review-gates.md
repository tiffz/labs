<!-- AUTO-GENERATED from .agents/rules/major-change-review-gates.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Ship to prod by default — automated gates decide, human review is reserved for changes that are both high-blast-radius and hard for an agent to verify

# Review gates (ship-fast posture)

**Default: land it.** Breakage is cheap (revert and redeploy); irreversible user data loss is not. Do not ask permission to merge to `main`: Tiff already asked for it ([`AGENTS.md`](../../AGENTS.md) § Ship by default). Verify, then ship.

## What gates a merge

1. **`npm run presubmit` is green** (including scoped e2e).
2. **You verified the claim by running it:** a test that fails on the old code, a browser check, or a measurement — not "it typechecks".
   **Name your instrument** ("measured in the browser", "read from source", "inferred"). Mark unobserved conclusions as provisional.

## The hard boundary: irreversible data loss

Tolerance is high for behaviour breakage and near-zero for durability (songs, journals, performances, Drive/Dexie data). Before merging changes to sync, merge, tombstones, delete paths, or Drive/Dexie schemas:

- Write a characterization test and **confirm it fails on the old code**.
- Run [`labs-qa-review`](../skills/labs-qa-review/SKILL.md) when a change spans more than one of those surfaces.

## When to ask a human

Only for [`AGENTS.md`](../../AGENTS.md) § Ask first. Neither a big diff nor touching a `protected` app is a reason to ask: resolve verifiable uncertainty with a test, screenshot, or measurement.

## Reviewer subagents are advisory, not approval gates

[`labs-local-review`](../skills/labs-local-review/SKILL.md) and the specialist gates ([ADR 0024](../../docs/adr/0024-major-change-ux-qa-review-gates.md)) earn their keep on large or unfamiliar changes, but they inform your judgment rather than gate merges. Verify each finding against code, fix real defects, note deferrals, and merge.

## Right-size by app quality tier

See [`docs/app-quality-tiers.json`](../../docs/app-quality-tiers.json):

- **`protected`** (drums, encore, count) — keep e2e/visual green and never weaken guardrails (raises the bar on durability, not permission).
- **`standard` / `experimental`** — move fast; light testing is fine on `experimental`.

Root cause classes: `product-scope-drift`, `architecture-review-gap`, `ux-design-review-gap`, `qa-escaped-defect`, `permission-theater`.
