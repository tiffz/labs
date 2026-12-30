---
name: labs-session-retrospective
description: End-of-session retrospective with durable fixes. Use when a substantial session ends, the user asks for process feedback, or you turn a lesson into a rule, test or doc.
---

<!-- AUTO-GENERATED from .agents/skills/labs-session-retrospective/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# Labs session retrospective

## When to run (mandatory deliverable)

Run and **deliver** (not merely offer) when **any** apply:

- Fixed **two or more** bugs or touched **multiple** subsystems
- More than 30 minutes went on friction
- Same **root cause class** appeared more than once
- Investigation slowed because **docs, tests, or rules were missing**
- User asks for process / UX feedback — or session ends after substantial work
- UX revision churn (multiple human polish rounds on same screen)

Skip only for a **single obvious fix** with no friction (one sentence: "No retrospective — single-file fix.")

At most about 12 bullets in all. Always-on reminder: [`.agents/rules/shipping.mdc`](../../rules/shipping.mdc) § Close out.

## Workflow

1. **Ask what can go.** Which rule, skill, check or doc did this session not need, trip over or contradict? Delete or shorten it before you add anything. `check:agent-guidance` caps the number of rules and skills, so a new one replaces an old one.
2. Structure findings as **symptom → root cause class → durable fix**
3. Reuse labels from [`docs/CONTINUOUS_PROCESS_IMPROVEMENT.md`](../../../docs/CONTINUOUS_PROCESS_IMPROVEMENT.md) and [`docs/AGENT_INVARIANTS.md`](../../../docs/AGENT_INVARIANTS.md)
4. **Propose** the first of these that works: regression test, a line in a rule, doc checklist, skill, PR template, ADR (material only)
5. **Show the cause** before you codify anything: answer "Is the cause true?" in [`testing.mdc`](../../rules/testing.mdc)
6. **Codify on second occurrence** — same root cause class twice, cause shown → **implement** in the same PR. Cause not shown → backlog the open question
7. If user asked to codify process improvements, **implement** and run `npm run presubmit`
8. Record landed items in PR **Process improvements**; deferred items in [`docs/PROCESS_BACKLOG.md`](../../../docs/PROCESS_BACKLOG.md)

## Deliverable template (paste in chat + PR)

```markdown
## Session retrospective

### What can go

- …

### Quantitative (when available)

| Metric                          | Value                          |
| ------------------------------- | ------------------------------ |
| Human UX correction rounds      | …                              |
| Presubmit failures before green | …                              |
| CI success rate (30d)           | Run `npm run report:ci-health` |

### Human intervention / extra iterations

- …

### Token waste (re-discovery)

- …

### Obvious-bad UX (avoided or shipped)

- …

### Tech debt

- …

### Hard to change / easy to break

- …

### Durable fixes (this session or proposed)

| Root cause | Artifact |
| ---------- | -------- |
| …          | …        |

### Process backlog (deferred)

- …
```

## UX-specific review

When the session touched UI, also classify against [`docs/UX_AGENT_GUIDE.md`](../../../docs/UX_AGENT_GUIDE.md):

- `ux-gestalt` · `ux-redundancy` · `ux-visual-weight` · `ux-spec-violation` · `ux-journey-overload`

Recommend **`labs-ux-journey`** skill for future similar screens.

## Handoff types (do not conflate)

| Name                      | When                                  | Doc                                                                               |
| ------------------------- | ------------------------------------- | --------------------------------------------------------------------------------- |
| **Iteration handoff**     | Mid-refactor; next person needs state | `DEVELOPMENT.md` § Iteration handoff                                              |
| **Process retrospective** | Session complete; improve how we work | This skill + `CONTINUOUS_PROCESS_IMPROVEMENT.md`                                  |
| **Bug-fix handoff**       | Fixed a regression                    | PR template § Bug-fix handoff; skill `labs-playback-bugfix` when playback-related |

## Agent default at session end

1. **Deliver** the block above: what can go, then at most 3 **specific files** to change.
2. Fill in PR **Process improvements**. `None` is a good answer; an artifact with an unproven cause is not.

Do not turn every typo fix into a process initiative. Scale effort to session complexity.
