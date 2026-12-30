# Documentation Source of Truth

Use this file as the canonical map for where engineering guidance lives.

## Precedence

When guidance conflicts, follow [`AGENTS.md`](../AGENTS.md) § Precedence, the only order. If an ADR and
`DEVELOPMENT.md` differ, fix both in one pull request.

## Scope by Document Type

- [`docs/DOCUMENTATION_STRATEGY.md`](DOCUMENTATION_STRATEGY.md)
  - Where new documentation belongs, what to avoid (duplication, low-signal history), and how to promote app-local notes to repo-wide guides.
- `README.md`
  - Quick start, repo layout, core commands, top-level links.
  - Keep concise and stable.
- `DEVELOPMENT.md`
  - Architecture decisions, guardrails, policy, and rationale.
  - Must match enforced automation in CI/hooks/config.
- `docs/adr/`
  - Short, numbered ADRs for material cross-cutting decisions (routing/hosting, contracts, boundaries).
  - See [`docs/adr/README.md`](adr/README.md) for when to add one; [ADR 0002](adr/0002-historical-decisions-in-development.md) explains backfill vs `DEVELOPMENT.md`.
- `STYLE_GUIDE.md`
  - TypeScript + UI/A11y conventions for editing code.
- `docs/USER_COPY_STYLE.md`
  - Default Labs voice for user-facing copy; app `src/<app>/COPY_STYLE.md` files add domain-only rules and must not redefine global policy.
- App docs under `src/<app>/`
  - Feature behavior, app-specific architecture, known constraints.
  - Must not redefine global policy.
- `docs/design-explorations/`
  - Non-binding spikes (see [`design-explorations/README.md`](design-explorations/README.md)). Below ADRs and `DEVELOPMENT.md`. Prefer **superseded stubs** over long obsolete option essays.
- AI helper docs
  - Root [`AGENTS.md`](../AGENTS.md), nested `src/<app>/AGENTS.md`, [`.cursor/rules/README.md`](../.cursor/rules/README.md), [`.cursor/skills/README.md`](../.cursor/skills/README.md).
  - Link canonical policy; do not duplicate (see [`DOCUMENTATION_STRATEGY.md`](DOCUMENTATION_STRATEGY.md) § Agent context map).
  - App `GEMINI.md` files are **redirects only**.

## Consistency Rules

- If a workflow/script changes, update related docs in the same PR.
- Avoid duplicating policy across multiple files; prefer linking to one canonical section.
- Keep examples accurate to current versions and commands.
- Remove stale migration notes once migration is complete.
- Prefer fixing **broken links / matrix drift** over adding new prose.
- [`PROCESS_BACKLOG.md`](PROCESS_BACKLOG.md): Open/Deferred only — delete Done rows when shipping.
- Agent maintenance checklist: [`DOCUMENTATION_STRATEGY.md`](DOCUMENTATION_STRATEGY.md) § Maintaining docs (agents) — progressive disclosure, no invented ADR slugs, delete/supersede stubs over archive essays.
- Prefer **delete / superseded stubs** over long archived essays.
- **Never invent ADR filenames** — cite only real paths from [`adr/README.md`](adr/README.md).

## Maintaining docs (agents)

Full checklist: [`DOCUMENTATION_STRATEGY.md`](DOCUMENTATION_STRATEGY.md) § Maintaining docs (agents).

Short form: skill or rule → one canonical doc. Add what the agent lacks; omit what it knows ([Agent Skills](https://agentskills.io/home) progressive disclosure). When paths change, update nested `src/<app>/AGENTS.md` Start-here lists in the same PR.

## Audit Targets

During code review and **quarterly maintenance** (or after major agent-workflow changes), verify:

- [`AGENTS.md`](../AGENTS.md), [`.cursor/rules/README.md`](../.cursor/rules/README.md), [`.cursor/skills/README.md`](../.cursor/skills/README.md), and commands in `package.json` stay aligned.
- Each repo skill under [`.cursor/skills/`](../.cursor/skills/README.md): `name` matches directory; `description` includes trigger keywords for its workflow; at most 200 characters. Run `npm run check:agent-docs` (and optional `npx skills-ref validate .cursor/skills/<name>` per [Agent Skills spec](https://agentskills.io/specification)).
- CI behavior described in docs matches `.github/workflows/*`.
- Hook behavior described in docs matches `.husky/*`.
- Shared boundary documentation matches `src/shared/importBoundaries.test.ts`.
- App-level docs still match actual entrypoints and dependencies.
- Micro-app font and responsive UI policy in `DEVELOPMENT.md` (Micro-app UI stability) still matches `src/shared/ui/fonts/appFonts.ts` and `e2e/visual/` practices.
- SPA shell policy in `DEVELOPMENT.md` ("SPA Shell Hardening", "Accessibility Baseline", "Cross-Platform Viewport", "Bundle Splitting") matches:
  - `src/shared/spaGuardrails.test.ts` (asserts every `src/*/index.html` and `App.tsx` follows the policy)
  - `src/shared/templates/app-index.starter.html` (canonical HTML starter)
  - `.cursor/rules/app-entry-html.mdc`, `.cursor/rules/spa-css-conventions.mdc`, `.cursor/rules/react-a11y.mdc`
  - `eslint.config.js` enforced `jsx-a11y` rule set
  - `vite.config.ts` `manualChunks` map and `transformIndexHtml` install-block script
