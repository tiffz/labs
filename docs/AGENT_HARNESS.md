# Agent harness

What steers coding agents in this repo, where each kind of instruction belongs, and the numbers behind
the choices. Read it before you add a rule, skill, hook or gate.

## Where an instruction belongs

| It is…                                              | Put it in                                         | Why                                                                                                         |
| --------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Something that must happen, or never happen         | A hook, a test or a `check:` script               | Prose is advice. Agents skip it under pressure                                                              |
| A fact every session needs                          | `AGENTS.md` or an `always_on` rule                | Costs every session, so it has a size budget                                                                |
| A constraint on some files                          | A rule with `trigger: model_decision` and `globs` | Claude Code loads it when a matching file is read. Antigravity lists its description and the agent opens it |
| A procedure with steps                              | A skill                                           | Loads only when used                                                                                        |
| Work a script can decide (count, compare, classify) | A script the skill or workflow calls              | Same answer every time, and no tokens                                                                       |
| The story behind a rule                             | `docs/`, linked from the rule                     | Useful once, costly every time                                                                              |

## One source, three tools

`npm run generate:agent-guidance` writes every copy, and `check:agent-guidance` fails when one is stale.

| What                | Edit this                 | Antigravity reads       | Claude Code reads       | Cursor reads      |
| ------------------- | ------------------------- | ----------------------- | ----------------------- | ----------------- |
| Rules               | `.agents/rules/`          | the source              | `.claude/rules/`        | `.cursor/rules/`  |
| Skills              | `.agents/skills/`         | the source              | `.claude/skills/`       | `.cursor/skills/` |
| Reviewer subagents  | `.agents/agents/`         | the source              | `.claude/agents/`       | none              |
| MCP servers         | `.agents/mcp_config.json` | the source              | `.mcp.json`             | none              |
| Hooks               | `scripts/agent-hooks/`    | `.agents/hooks.json`    | `.claude/settings.json` | none              |
| Refused commands    | `scripts/agent-hooks/`    | the hook                | the hook                | none              |
| Allow and deny list | `.claude/settings.json`   | none: set it in the app | the source              | none              |

What Antigravity does differently ([its docs](https://antigravity.google/docs/rules), read 2026-12-29):

- It drops a rule without a valid `trigger:`, and cuts a rule file or `AGENTS.md` off at 24,000 bytes,
  both without a message. The generator fails on either.
- It matches `trigger: glob` against absolute paths, so `src/**` would have to be `**/src/**` (its bundled
  migration guide, app 2.43.1). 36 of the 42 scoped rules we had then could not match any file. Others could, and two
  recorded sessions read files they cover without loading them; the cause is unknown. So scoped rules use
  `model_decision`. Still untested: `glob` with the prefix, and whether an agent really opens a listed rule.
- It does not load `src/<app>/AGENTS.md` by itself. Open the one for the app you are editing.
- It matches a hook against the tool's current name only. Tools have been renamed once already.
- It blocks this repo's hooks, MCP servers and subagents until you trust the folder.

## What runs, in order

1. **When a conversation starts, in Antigravity only:** [`session-start.mjs`](../scripts/agent-hooks/session-start.mjs)
   moves a clean `main` to the latest commit. In any other state it only says how far behind the folder is.
2. **Before a tool call:** [`scripts/agent-hooks/`](../scripts/agent-hooks/pre-tool-use.mjs), wired in
   `.claude/settings.json`. It denies hand edits to generated files, denies heavy commands
   that do not hold the machine-wide lock ([`CI_RELIABILITY.md`](CI_RELIABILITY.md)), and denies what only
   the owner may do: force push, `git reset --hard`, `git clean -f`, `--no-verify`, a GitHub DELETE, and
   `rm -r` on anything but build output and temp folders. It asks before `HUSKY=0` and the like; in
   Claude's cloud nobody can answer, so there it denies those too. Claude Code and Antigravity
   (`.agents/hooks.json`) run it; Cursor and others rely on the git hooks. Claude's own deny list
   repeats all but `rm`, because a deny there cannot let build output through. A session reads its
   hooks when it starts, so test a hook change in a new one.
3. **Before a commit or push:** `.husky/`. Run one heavy gate at a time on this machine:
   [`CI_RELIABILITY.md`](CI_RELIABILITY.md).
4. **On the pull request:** `ci.yml`.
5. **When CI is red:** `npm run report:ci-failure -- <run-id>` compares each failed browser test with other
   recent runs and names the recorded cause it matches.
6. **After the fix:** `npm run ci:causes` works out from later runs whether it held. The weekly job posts
   what is left to do to the `ci-health` issue ([`CI_FAILURE_LOOP.md`](CI_FAILURE_LOOP.md)).

## The baseline (measured 2026-12-18)

| Measure                                                          | Value                  |
| ---------------------------------------------------------------- | ---------------------- |
| `ci.yml` runs that passed, last 30 days, cancelled excluded      | 60 of 80 (75%)         |
| Failed runs whose failing step was a browser test                | 20 of 20               |
| Failed runs that hit one of just two tests                       | 11 of 20               |
| Agent pushes that set `LABS_SKIP_PRESUBMIT_PUSH=1`, last 60 days | 37 of 226 (16%)        |
| Local presubmit failures in the e2e stage, same window           | 38, in 16 sessions     |
| Guidance loaded before any code is read                          | 82,169 → ~36,000 chars |

The push and presubmit rows are counts from this machine's Claude Code transcripts, so a failure log
read twice counts twice. The rest comes from GitHub.
Measure again before you credit a change here with an improvement.

## What we chose not to add

- **Lint or typecheck after every edit.** Often recommended. Here those checks failed presubmit about
  seven times in 60 days and failed no CI run in the last 30, so it would add delay to every edit for little.
- **A hook that blocks an agent from finishing until checks pass.** Same reason: the cheap checks are
  not what breaks. Add one if "said done, was not" shows up in a retrospective.
- **Playwright retries.** They would turn repeat failures green and hide the signal above.

## What the research supports

- Two studies of repository context files found no significant gain in task success from them
  ([Gloaguen et al.](https://arxiv.org/abs/2602.11988), 438 tasks;
  [Khatri](https://arxiv.org/abs/2607.27250), 17 tasks). The first measured over 20% more cost. It
  still finds them useful for non-standard practices. Both used Python repos, and the second is too
  small to see effects under about 10 points. So: keep always-on text short and specific to us, and
  do not expect trimming it to fix CI.
- [Claude Code's guidance](https://code.claude.com/docs/en/best-practices) is to use a hook or a deny
  rule for anything that must happen every time, and to keep `CLAUDE.md` for guidelines.
