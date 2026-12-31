# Cats — agent context

Nested **`AGENTS.md`** for Cat Clicker. Root policy: [`../../AGENTS.md`](../../AGENTS.md).

## Start here

1. [`README.md`](README.md) — game loop, mechanics.
2. [`DEVELOPMENT.md`](DEVELOPMENT.md) — ECS / simulation ADRs.
3. **Furniture and rooms:** [`furniture/README.md`](furniture/README.md) (read before touching furniture or placement).
4. **Art, colours, shadows, scene controls:** [`DESIGN.md` § Art direction](DESIGN.md#art-direction).
5. **Copy:** [`docs/USER_COPY_STYLE.md`](../../docs/USER_COPY_STYLE.md) (playful OK; still no em-dash essay voice).

## The shelved overhaul

- `/cats/` is this folder. [`overhaul/`](overhaul/) is a separate game with its own copy of every file, at `/cats/overhaul/`. Read [`overhaul/STATUS.md`](overhaul/STATUS.md) before you touch it.
- Neither folder imports from the other. `overhaulFlag.test.ts` checks this, and fails if `/cats/` ever opens the overhaul.
- Do no design, art or tester work on the overhaul until the owner asks.

## Pitfalls

- **ECS boundaries** — game logic in systems/components; do not bypass the world projection layer (see `WorldProjectionConsistency.test.ts`).
- **Large shell:** `App.tsx` (~740 lines) — follow [`COMPONENT_DECOMPOSITION_PATTERN.md`](../../docs/COMPONENT_DECOMPOSITION_PATTERN.md) before adding major UI blocks.
- **No cross-app imports** — shared code only via `src/shared/**`.

## Tests

- Unit: `npm test -- src/cats`
- Integration: `src/cats/integration/WorldProjectionConsistency.test.ts`, `noseClickRegression.test.ts`
