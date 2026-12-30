# Repo Agent Skills

Portable [Agent Skills](https://agentskills.io/home) for Labs workflows. Discovery: name + description load at startup; full `SKILL.md` loads when a task matches.

This is the source of truth (tool-agnostic). `.cursor/skills/*` and `.claude/skills/*` are both generated verbatim from these files — see the note at the bottom.

**Policy:** root [`AGENTS.md`](../../AGENTS.md), plus any rule in [`.agents/rules/`](../rules/README.md) that fits the task.

| Skill                                                               | When to use                                                                                       |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [`labs-playback-bugfix`](labs-playback-bugfix/SKILL.md)             | Playback, notation, VexFlow, portal picker, async stop regressions                                |
| [`labs-visual-regression`](labs-visual-regression/SKILL.md)         | Judge a screenshot diff (fix, accept, escalate); check or update visual and audio baselines       |
| [`labs-session-retrospective`](labs-session-retrospective/SKILL.md) | Substantial session complete; **deliver** retrospective; codify learnings                         |
| [`agent-bankruptcy`](agent-bankruptcy/SKILL.md)                     | `/agent-bankruptcy`: clear the pile of open sessions onto one private list; `next` picks one up   |
| [`closeout`](closeout/SKILL.md)                                     | `/closeout`: check loose ends, run the retro, close this conversation                             |
| [`labs-first-draft`](labs-first-draft/SKILL.md)                     | An idea for a game or app, a pasted spec or a new look: pictures, then a toy, before any app code |
| [`labs-ux-journey`](labs-ux-journey/SKILL.md)                       | New/major UI; journey hierarchy; gestalt, redundancy, visual weight                               |
| [`labs-mobile-ux`](labs-mobile-ux/SKILL.md)                         | App looks wrong on a phone or tablet; width ladder, contact sheets, smell list                    |
| [`labs-babysit-pr`](labs-babysit-pr/SKILL.md)                       | Keep a PR merge-ready (comments, CI, conflicts); merge on green                                   |
| [`labs-ci-failure`](labs-ci-failure/SKILL.md)                       | Find out why a CI run failed, record the cause, and fix what let it happen                        |
| [`labs-nightly-quality`](labs-nightly-quality/SKILL.md)             | The unattended nightly run: fix the worst measured problem, merge on proof, undo if worse         |
| [`labs-review`](labs-review/SKILL.md)                               | A second opinion: which reviewer to send, when, and how to check what it finds                    |
| [`labs-fresh-player`](labs-fresh-player/SKILL.md)                   | Before Tiff sees a screen: blind testers play it from empty, then a judge reads the request       |
| [`labs-art-review`](labs-art-review/SKILL.md)                       | Generated art: check every result by machine, then blind art directors in rounds                  |
| [`labs-weekly-scout`](labs-weekly-scout/SKILL.md)                   | Unattended weekly run: test one app, prove bugs, at most one PR and one proposal                  |
| [`labs-architecture-audit`](labs-architecture-audit/SKILL.md)       | Proactively hunt fragile subsystems that breed bug clusters; escalate on clustering               |
| [`labs-write-adr`](labs-write-adr/SKILL.md)                         | Material architecture decision (routing, OAuth, boundaries)                                       |
| [`labs-rhythm-preset`](labs-rhythm-preset/SKILL.md)                 | Edit `RHYTHM_DATABASE` / rhythm preset integrity                                                  |
| [`labs-new-micro-app`](labs-new-micro-app/SKILL.md)                 | Wire in a new app after Tiff says keep going: day one, then before it is listed or saves data     |
| [`labs-url-state`](labs-url-state/SKILL.md)                         | URL param sync, shareable links, useUrlState hooks                                                |
| [`labs-drive-backup`](labs-drive-backup/SKILL.md)                   | Google Drive backup, conflict prompts, sync hooks                                                 |
| [`labs-performance`](labs-performance/SKILL.md)                     | CUJ interaction latency, render isolation, perf benchmarks                                        |
| [`labs-e2e-smoke`](labs-e2e-smoke/SKILL.md)                         | Playwright journey smokes, fixtures, scoped e2e map                                               |
| [`labs-muscle-anatomy-export`](labs-muscle-anatomy-export/SKILL.md) | Z-Anatomy Blender export → validate → sync bridge → visual checklist                              |

**Maintenance:** Add a row here when creating a skill. Run `npm run check:agent-docs` in presubmit/CI.

**Generated copies — do not hand-edit:** `.cursor/skills/*` and `.claude/skills/*` are both generated verbatim from these files by `npm run generate:agent-guidance`. Edit here, then regenerate. Pre-commit and CI keep all three in sync automatically.
