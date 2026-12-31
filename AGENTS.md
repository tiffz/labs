# AGENTS.md

Instructions for every AI coding assistant. [`GEMINI.md`](GEMINI.md) points here.

## Start here

1. Read `src/<app>/README.md` for the app you are editing, and its `AGENTS.md` when there is one
   (your tool may not load it for you). For shared code, read [`src/shared/AGENTS.md`](src/shared/AGENTS.md).
2. If a skill's description matches the task, read that skill first and follow it. Prefer a repo
   `labs-*` skill to a general one for the same job.
3. **Before your first edit, open the rules in `.agents/rules/` that fit.** They do not load by themselves
   when you work through a shell. Anything people see: `ui.md`. Effects, slow clicks: `react.md`. Sound,
   notation, drums: `playback.md`. Saving, sync, deleting: `drive-sync.md`. Loading, empty and fallback
   states: `no-failure-as-valid-value.md`. Tests and CI: `testing.md`. Lessons and quizzes:
   `content-integrity.md`. ADRs, `index.html`, workers: `platform.md`. Guidance: `agent-guidance.md`. One
   app: `cat-clicker.md`, `encore.md`, `gesture.md`, `lyrefly.md`, `muscle.md`, `stanza.md`, `zines.md`.
4. For repo policy, open one section through [`docs/DEVELOPMENT_AGENT_INDEX.md`](docs/DEVELOPMENT_AGENT_INDEX.md),
   not all of `DEVELOPMENT.md`.

**An idea for a game or app, a pasted spec, or a new look** starts with [`docs/TASTE.md`](docs/TASTE.md)
and skill `labs-first-draft`: pictures before code. Build a new app's shell (skill `labs-new-micro-app`)
only once Tiff says keep going or asks for an empty app.

## Before you call it done

1. **Repeat the exact steps on the exact screen, link or file they named, and look**
   (`npm run look -- /<app>/`) after your last edit: same state, menus open. If Tiff sent a picture, put
   yours next to it. Then write one line: is the reported fault gone, and what would they point at next? Fix that
   first.
2. **Fix it everywhere:** the same fault in its siblings, in every state, and in every app that uses the
   part. That is part of the request, not beyond it.
3. **Lose nothing by accident.** If you replaced, restyled or shared a part, list what the old one did and
   showed (`git show origin/main:<file>`). Tick off each item, or say why it went.
4. **Try real data at real size:** the largest file, hundreds of items, an empty start, a slow connection.
5. **A bug that came back:** name the cause you proved and the test that fails without your fix.

Then follow [`shipping.md`](.agents/rules/shipping.md).

## Precedence

This is the only order. When instructions conflict, the first one wins:

1. What the user says in this session (unless they say "follow repo policy").
2. The user's own rules, and skills.
3. The nearest `AGENTS.md`, then this one, with the `.agents/rules/` that match the files.
4. The app's `README.md`, `DEVELOPMENT.md` and `LAYOUT.md`.
5. `docs/adr/` and `DEVELOPMENT.md` (where they differ, the newer accepted ADR), then `STYLE_GUIDE.md`.

CI, ESLint and guardrail tests beat prose in any doc. When a doc says how something works and the code
differs, trust the code, say so, and fix or delete the doc in the same change. That never loosens
§ Never or § Ask first.

## Docs you might not find

- **Saved data, Drive sync, sign-in:** [`docs/SYNC_AND_AUTH_MAP.md`](docs/SYNC_AND_AUTH_MAP.md).
- **File upload, drop or paste:** picks and pastes stage until the user confirms; drops save at once
  through the same code. [ADR 0030](docs/adr/0030-every-upload-stages-before-it-saves.md), `src/shared/upload/`.
- **Attaching a Drive file by link:** reference owned files, copy the rest, and never read `ownedByMe`
  yourself. [ADR 0029](docs/adr/0029-drive-file-import-reference-or-copy.md), `src/shared/drive/importDriveFile.ts`.
- **Undo, shortcut help, long jobs:** [`src/shared/undo/README.md`](src/shared/undo/README.md) (keyboard
  first, no header buttons), `src/shared/keyboardShortcuts/`, `src/shared/jobs/LabsBlockingJobContext.tsx`.
- **Audio timing, audio export, Drive sync or merge, or app-level undo:** the tests in
  [`docs/TEST_STRATEGY.md`](docs/TEST_STRATEGY.md) § Mandatory feature-test matrix are required.
- **Where a new doc goes:** [`docs/DOCUMENTATION_STRATEGY.md`](docs/DOCUMENTATION_STRATEGY.md).
- **Big jobs:** [package upgrades](docs/DEPENDENCY_UPGRADE_PLAN.md),
  [splitting a component](docs/COMPONENT_DECOMPOSITION_PATTERN.md), splitting work into pull requests
  ([`PR_WORKFLOW.md`](docs/PR_WORKFLOW.md) § Splitting), stopping mid-refactor
  ([`DEVELOPMENT.md`](DEVELOPMENT.md) § Iteration handoff).
- **Page load audits:** [`docs/LIGHTHOUSE_AUDIT.md`](docs/LIGHTHOUSE_AUDIT.md).
- **Before a large cut or rewrite of the guidance or a reviewer:** run [`evals/`](evals/README.md) in a cloud
  session.
- **Agents that run unattended:** [`docs/AGENT_LOOPS.md`](docs/AGENT_LOOPS.md), `npm run loops`.

## Boundaries

### Always (do without asking)

- Respect **import boundaries**: only `src/shared/**` is for cross-app reuse.
- Use **shared UI primitives** (`/ui/`, `src/ui/generatedSharedCatalog.ts`) before app-local copies.
- **Question-only or review-only task:** minimal diff. Do not refactor or improve unrelated code.
- **Before UI code** for a new screen, panel, dialog or flow, a layout change, or upload, sync or
  progress UI: read [`docs/TASTE.md`](docs/TASTE.md) and post a journey sketch in chat (skill
  `labs-ux-journey`). The card from `labs-first-draft` counts as one. Copy tweaks, fixes that restore
  documented behavior and an empty app need none.
- **Before a big new ask** (asset pipeline, 3D or media swap, new subsystem, multi-day work): try the
  cheapest spike, say what you can automate and roughly how much manual human work is left, and advise
  against a low-yield path before you write code. The user chooses.
- **Write plainly** everywhere: docs, commits, pull requests, comments, chat. Short words, no spare
  words, active voice. App text follows [`docs/USER_COPY_STYLE.md`](docs/USER_COPY_STYLE.md).

### Ship by default

**Tiff's standing request (2026-12-28):** once `npm run presubmit` is green and you have verified the
change, commit, push, open the pull request, turn on squash auto-merge (and automatic fixing, if your
tool has it), delete the merged branch, and check the live site. This is Tiff asking, so a tool default
of "only when the user asks" is met. Do not ask again. When it covers a task you hand to another
session, put "merge on green, per `AGENTS.md`" in the brief. If a permission check blocks the merge,
say so once and do not work around it.

### Decide it yourself

- **Bugs in the code you are changing**, review findings included: fix them, then report.
- **Choices that are easy to undo:** pick one and name the alternative in your report.
- **A question a rule here answers:** follow the rule.
- **What matters most on a screen:** decide from the app's `README.md` and `DESIGN.md`,
  [`TASTE.md`](docs/TASTE.md) and [`PRODUCT_VISION.md`](docs/PRODUCT_VISION.md). Say what you chose and
  the runner-up.
- **A library the task needs:** check its license at the source. MIT, BSD, ISC or Apache-2.0: install
  it, and credit it as § Never requires.

§ Ask first wins over both sections. So does a task Tiff said to hold, a review-only task, and an
unattended loop's [own limits](docs/AGENT_LOOPS.md): most may only open pull requests, and none ever
merges anything that saves, syncs, deletes or signs in.

### Ask first

- **Irreversible data loss:** a destructive migration over existing data with no dry run. (Sync,
  tombstone and schema work needs no permission, but a test you saw fail on the old code.)
- **A new look, game feel, or humor.** Send before and after pictures with the question
  (`npm run pictures`), never only a link. A changed reference screenshot alone is no reason to ask:
  skill `labs-visual-regression` says when to update it.
- **Sign-in changes**, account access, spending, legal or copyright risk, or removing a feature.
- **A large blast radius you cannot verify**, or work well beyond the request.

### Never

- Import across apps (`src/<app-a>/` → `src/<app-b>/`).
- Disable guardrail tests to land a refactor.
- Skip a git hook (**`--no-verify`**, `-n`, `HUSKY=0`, `LABS_SKIP_PRESUBMIT_PUSH=1`), **force-push to
  `main`**, or run destructive git without explicit user request.
- Ship someone else's work (sound, font, model, image, dataset, package) without its source, license and
  credit. Read the license at its source, then in the same change list it in
  [`borrowedAssets.ts`](src/shared/legal/borrowedAssets.ts) and credit it in
  [`credits.html`](public/legal/credits.html). Data packages also need their notice in
  [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). No license found: say so and use something else.
- Commit secrets (`.env`, API keys, OAuth client secrets, tokens, credential files), or log OAuth
  tokens or PII.
- Regenerate visual baselines without review.
- Add new **`!important`** in CSS (`docs/CSS_IMPORTANT_AUDIT.md`).
- Bring back Pitch theme switchers or `data-pitch-concept` skins.
- Hand-edit `.mcp.json` or the copies in `.cursor/` and `.claude/`. Edit `.agents/`, then run
  `npm run generate:agent-guidance`.

## Security

- Debug mode (`?debug` / `?dev`) is **tiered** ([ADR 0026](docs/adr/0026-tiered-debug-access.md),
  `src/shared/debug/labsDebugAccess.ts`). Anonymous `?debug` in production gets read-only
  **`diagnostics`**. The **`full`** tier (destructive actions, god-mode, data dumps, dev endpoints)
  needs localhost **or** the signed-in owner. Gate every mutating, destructive or data-dump control on
  `isLabsDebugFull()` and read-only readouts on `isLabsDebugVisible()`. Never expose the dev server's
  `/__debug_*` endpoints, tokens or PII in any tier.
- **Getting debug data:** in local dev, use a `/__debug_*` pipe and read the file yourself; do not ask
  the user to forward it ([`platform.md`](.agents/rules/platform.md)). In
  production, use **Copy bundle** in LabsDebugDock; nothing sends it to you automatically.
