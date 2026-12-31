---
paths:
  - '.agents/rules/**'
  - '.agents/skills/**'
  - '.agents/agents/**'
  - '.claude/settings.json'
  - 'scripts/agent-hooks/**'
---

<!-- AUTO-GENERATED from .agents/rules/agent-guidance.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you add or edit a rule, skill, reviewer or hook. Where it belongs, how it loads, and how to check it

# Agent guidance

[`AGENT_HARNESS.md`](../../docs/AGENT_HARNESS.md) says where each kind of instruction belongs. If a test or script can enforce it, write that instead.

- **Add to a rule that covers the files** before you make a new one. A rule holds what an agent must do on some files, in short lines. Reasons and stories go to `docs/`.
- **Scope it:** `trigger: model_decision`, `globs: 'a/**, b/**'` on one line, and a description that starts "Read before" or "Read when" and says when to open the rule: one tool shows only that line. Use `trigger: always_on` only if every session needs it. That has a size budget, so take something out.
- **No unquoted `": "` in a description:** it breaks the frontmatter.
- **Rules and skills have a cap** on number and length: replace or delete one first. A new one needs a row in [the rules index](README.md) or [the skills index](../skills/README.md).
- **One job each.** Fold a skill or reviewer into its nearest sibling unless it does something the sibling cannot, and use words in its description that no sibling shares.
- **Link to a policy; do not repeat it.** Two copies drift.
- **A reviewer is read-only:** the generator refuses a tool that can edit. It gives file and line, the failure and how sure it is, and may find nothing.
- **Measure** a change to a reviewer or to always-loaded text ([`evals/`](../../evals/README.md)). Have `labs-review` read the change (skill `labs-review`), then:

```bash
npm run generate:agent-guidance
npm run check:agent-docs
npm run check:agent-guidance
```
