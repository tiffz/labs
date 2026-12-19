---
paths:
  - '**/*.test.ts'
  - '**/*.test.tsx'
  - '**/*.spec.ts'
  - 'scripts/check-*'
  - '.github/workflows/**'
---

<!-- AUTO-GENERATED from .agents/rules/guardrails-must-be-falsifiable.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> A test that cannot fail is worse than no test — verify every guardrail fails against the broken version before landing it

# Guardrails must be falsifiable

**Before landing a test that prevents a regression, break the code and watch it fail for the stated
reason. Then restore the code, watch it pass, and say so in the commit message.**

If you cannot make it fail, say so, and prefer a weaker honest assertion to a vacuous one.

Ask these before you land it. Each has let a real bug ship here while the guard stayed green:

1. **Can it fail at all?** Not a constant compared to the same constant, nor output scored by the
   code that made it.
2. **Do the fixtures share the code's assumption?** Vary the dimension the bug lives in (both sample
   rates, both flag states).
3. **Does it look at everything it governs?** Derive the set from the code, assert it is not empty,
   and exempt by name with a reason. A ban covers every spelling (`—`, `&mdash;`, `\u2014`).
4. **What else makes it true?** If the bug also satisfies the assertion, it is a proxy. When one side
   should win, assert the order, not `Math.abs(a - b)`.
5. **If it passes, can a person still see the bug?** Then the referent is wrong. Compare a label with
   the thing it labels, and assert the value that reaches the screen.

Examples and measurements: [`docs/GUARDRAIL_SHAPES.md`](../../docs/GUARDRAIL_SHAPES.md).

Root cause classes: `guardrail-cannot-fail`, `fixture-shares-the-bug`, `guardrail-coverage-gap`,
`guardrail-proxy-assertion`, `guardrail-wrong-referent`.
