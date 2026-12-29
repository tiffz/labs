---
name: closeout
description: Close out the current conversation. Check for loose ends, run a short retrospective, and close it if nothing is left. Only runs when Tiff types /closeout.
disable-model-invocation: true
argument-hint: "[keep]  (keep = retro only, don't close)"
---

<!-- AUTO-GENERATED from .agents/skills/closeout/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# /closeout: finish a conversation

Typing it is Tiff's OK to close **this** conversation once the checks pass. It is not an OK to close
another one, or to do anything [`AGENTS.md`](../../../AGENTS.md) says to ask about first. With `keep`,
stop after step 2.

## 1. Look for loose ends

Say which command showed you each answer. Don't report a state you didn't check.

| Check           | How                                                                                                                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unsaved work    | `git status --short` and `git log HEAD --not --remotes --oneline` here and in every worktree this conversation made                                                                       |
| Pull requests   | `gh pr view <n> --json state,mergeStateStatus` for each one it opened. Only MERGED is done                                                                                                |
| Deploys         | For merged work, confirm the deploy for that commit succeeded and the live page has it                                                                                                    |
| Background work | Any command, watcher or agent it started that is still running                                                                                                                            |
| Promises        | Anything you said you would do, or offered and Tiff accepted, that isn't done                                                                                                             |
| Scratch         | Worktrees or branches it made whose work has merged. Remove one only when [`survey.py`](../agent-bankruptcy/scripts/survey.py) says `CLEAR`: it also sees ignored files, such as a `.env` |

Never touch a checkout, branch or stash that this conversation didn't create.

## 2. Retrospective

Follow [`labs-session-retrospective`](../labs-session-retrospective/SKILL.md), at about 12 bullets.
Leave out what the repo or git history already records.

## 3. Close or stop

- **Something is left:** don't close. List each item in one line, with what would finish it, and ask
  Tiff one question: finish it here, or shelve it with `/agent-bankruptcy add`?
- **Nothing is left:** say so in the closing message, then close the conversation if your tool can.
  If it can't, or refuses, say so and stop.
