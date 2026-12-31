---
name: labs-ux-journey
description: Mandatory before non-trivial Labs UI — journey sketch in chat, then implement with gestalt/redundancy checks. Use for new screens, layout changes, upload/sync UX, or repeated UX feedback.
---

<!-- AUTO-GENERATED from .agents/skills/labs-ux-journey/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# Labs UX journey

## Hard gate (read first)

**Do not create or edit UI files until you post the journey sketch in chat.**

Read [`docs/UX_AGENT_GUIDE.md`](../../../docs/UX_AGENT_GUIDE.md). For a new app, game or look, start with [`labs-first-draft`](../labs-first-draft/SKILL.md): its card is the sketch. An empty app needs neither.

If the user waived the sketch explicitly, note that in chat and proceed.

## When to activate

- New screen, tab, panel, dialog, or multi-step flow
- Layout restructure, dock or toolbar change
- Upload/sync/progress UI
- User reports gestalt, redundancy, heavy chrome, journey, or cramped layout
- Adding a second instance of a control type already on the page
- Agent is unsure which action should be primary

Optional for a copy-only or single-label tweak with no layout change, a bug fix that restores documented
behavior, and question-only or review-only work.

## Workflow

### 1. Journey sketch (required — post in chat before coding)

Answer before coding:

| Question                  | Your answer |
| ------------------------- | ----------- |
| User + context            |             |
| Primary goal (one verb)   |             |
| Secondary actions (max 2) |             |
| Background/async work     |             |
| What we deliberately hide |             |

**If the primary goal is unclear, decide it** ([`AGENTS.md`](../../../AGENTS.md) § Decide it yourself). Never stack every button.

### 2. Layout plan

- One **primary** CTA per viewport
- **Aggregate** background status (one banner/bar), not N duplicate progress UIs
- Related fields in one `<section>` (gestalt proximity)
- Parallel rows → shared component shell (STYLE_GUIDE § Parallel surfaces)
- **Mobile parity**: the journey's primary goal must be completable at 390px with a coarse pointer ([`docs/RESPONSIVE_DESIGN.md`](../../../docs/RESPONSIVE_DESIGN.md) § Mobile interaction parity); plan the stacked/degraded layout now, not after desktop ships

### 3. Visual weight check

- [ ] No card-in-card without reason
- [ ] Shadow/border budget (UX guide)
- [ ] App tokens only (`--gesture-*`, MUI theme, `DESIGN.md`)
- [ ] Padding/contrast/grid (UX guide § Spec hygiene)

### 4. Copy check

- [ ] No repeated phrases on same screen
- [ ] [`docs/USER_COPY_STYLE.md`](../../../docs/USER_COPY_STYLE.md) + app `COPY_STYLE.md`
- [ ] Long help in tooltips, not stacked paragraphs

### 5. Verify

- [ ] **`npm run verify:layout`** when layout/CSS changed on primary surfaces (mandatory before done)
- [ ] Responsive floor for the app: `npx playwright test e2e/smoke/responsive-all-apps.spec.ts --grep "/<app>/"`
- [ ] All five steps in [`AGENTS.md`](../../../AGENTS.md) § Before you call it done
- [ ] Add or extend e2e smoke if invariant is testable (see [`docs/E2E_SMOKE_CONVENTIONS.md`](../../../docs/E2E_SMOKE_CONVENTIONS.md))
- [ ] If grid + controls on same screen → read [`docs/PERFORMANCE.md`](../../../docs/PERFORMANCE.md); consider CUJ row + interaction smoke
- [ ] `npx eslint` zero warnings on touched files

## Red flags (stop and redesign)

- More than one full-width progress bar visible at once
- Same status string on every card in a grid
- Three+ equally prominent contained buttons above the fold
- New hex colors not in design tokens
- Implementing a second upload/sync UI when shell already has one

## Root cause labels for retrospectives

`ux-gestalt` · `ux-redundancy` · `ux-visual-weight` · `ux-spec-violation` · `ux-journey-overload`

## Related skills

- `labs-first-draft` — a new app, game or look: pictures before code. Its card is the sketch
- `labs-performance` — CUJ budgets + interaction smokes after journey ships
- `labs-session-retrospective` — codify repeated UX pain into rules/smokes
