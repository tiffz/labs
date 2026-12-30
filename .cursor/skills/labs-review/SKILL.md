---
name: labs-review
description: 'Second opinion. Use on a large, risky or unfamiliar diff; major UI, theme or feature; mixed sync, merge, delete or schema work; agent guidance; or a design for a subsystem, data model or refactor.'
---

<!-- AUTO-GENERATED from .agents/skills/labs-review/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# Labs review

Someone who did not write the change looks at it. They only find; you check and fix. They advise: a
critic never blocks a merge, and never picks between good designs. A bug you confirmed is yours to fix
before you merge. Routine verified work ships without this
([`AGENTS.md`](../../../AGENTS.md) § Ship by default).

## 1. Pick the reviewer

| When                                                                                                                                                                                        | Send                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A large, unfamiliar or risky diff: app shell, providers, routes, sign-in, saved data, code many apps share. Any change to rules, skills or reviewers. Anyone asks for an independent review | [`labs-review`](../../../.agents/agents/labs-review.md), once                                                                                                       |
| A major feature works and is about to merge, or a change spans two of sync, merge, delete and schema (then it is **required**)                                                              | [`labs-review-qa`](../../../.agents/agents/labs-review-qa.md) too: it runs the app. Give it one to three [charters](references/qa-charter-template.md)              |
| A new screen or flow, a redesign, shared UI or theming, or anyone asks for a deep design opinion                                                                                            | [`labs-review-ux-design`](../../../.agents/agents/labs-review-ux-design.md) too: it judges the picture. Give it screenshots at 390×844 and 1440×900, light and dark |
| Before the code, once the idea is agreed: a new subsystem, a synced data model or merge path, an interface in `src/shared/`, a dependency that will spread, a big refactor                  | [`labs-review-architecture`](../../../.agents/agents/labs-review-architecture.md): it reads a design, not a diff. See below                                         |

One reviewer per question: in our exam, reviewers sent for the same bugs found the same ones and mostly missed
the same one ([ADR 0023](../../../docs/adr/0023-local-review-merge-gate.md)). Fit the effort to the app's
[quality tier](../../../docs/APP_QUALITY_TIERS.md): a `protected` app gets the last three rows on major
changes, an `experimental` app rarely needs any, except the QA pass for sync, merge, delete or schema work. Skip copy tweaks, docs and mechanical renames.

## 2. Send it fresh

Start it with no memory of your work. Give it the branch, what the change claims to do, and any
pictures or charters. Leave out how you got there, what you doubt and what you already checked: that
steers it. If your tool cannot start one, open a new session with the reviewer's file as the prompt.

## 3. Check every finding

Open the code, the screen or the steps, and see the fault yourself. Reviewers are often wrong with
confidence. Drop what you cannot confirm, and what the app's `DESIGN.md` or README allows. If a serious
finding on a risky change stays unclear, ask one fresh agent to prove it wrong.

## 4. Fix and record

- **Never merge with a confirmed BLOCKER.** Fix the lesser faults you confirmed too, or say in the pull
  request why one waits. A redesign it suggests
  is the owner's call: note it there.
- **A bug found by running the app leaves a test in the same pull request,** at the cheapest level that
  would have caught it. If it was one of several places, the test covers them all.
- Post one comment on the pull request: who reviewed, what was true, what you fixed, what waits.
- Run the gates again after your fixes ([`shipping.mdc`](../../rules/shipping.mdc)).

## A design before the code

Write it down first: the problem, each decision with the options you turned down, the interfaces and
data, how it can fail, and how it rolls out. Settle every serious finding on a choice that is hard to
undo before you build: change the design, or write down why it stands. Then record the decision (skill
`labs-write-adr`) and add the test that keeps it true.
