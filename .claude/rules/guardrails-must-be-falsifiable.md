---
paths:
  - '**/*.test.ts'
  - '**/*.test.tsx'
  - '**/*.spec.ts'
  - 'scripts/check-*'
  - '.github/workflows/**'
  - '.agents/rules/**'
  - 'scripts/agent-hooks/**'
  - 'docs/AGENT_INVARIANTS.md'
  - 'docs/CONTINUOUS_PROCESS_IMPROVEMENT.md'
---

<!-- AUTO-GENERATED from .agents/rules/guardrails-must-be-falsifiable.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you add a regression test, rule, invariant, root cause class, check or hook. Break the code and watch it fail, and show that the cause is real

# Guardrails must be falsifiable

**Before landing a test that prevents a regression, break the code and watch it fail for the stated
reason. Then restore the code, watch it pass, and say so in the commit message.**

If you cannot make it fail, say so, and prefer a weaker honest assertion to a vacuous one.

## Is the cause true?

A guard can fail on cue and still defend a mistake. Before you turn a lesson into a rule, invariant,
root cause class, hook or guard, answer these in the pull request. A test of what the user gets, for a
bug you reproduced, needs none of them. A test that requires or bans a route, API or method needs all four.

1. **Why, in layers.** Keep asking until you reach something this repo controls, never a person. If
   a why has two answers, follow both. Mark each one measured, read or inferred.
2. **What else fits?** Quote the raw failure. Name the likeliest rival cause, the control you ran and
   its output. The control must come out differently if the rival were true.
3. **How far does it reach?** Say where else it could happen, or that this is one case.
4. **What does the guard assert?** Assert what the user gets. Ban a way of doing it only when an ADR does.

**No control for question 2, no guard.** Fix the bug and log the open question in
[`PROCESS_BACKLOG.md`](../../docs/PROCESS_BACKLOG.md). Data loss is the exception: a test that fails on a
constructed case may land first.

## Can the guard fail?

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

Root cause classes: `guardrail-defends-a-mistake`, `guardrail-cannot-fail`, `fixture-shares-the-bug`, `guardrail-coverage-gap`,
`guardrail-proxy-assertion`, `guardrail-wrong-referent`.
