# Cats — agent context

Nested **`AGENTS.md`** for Cat Clicker. Root policy: [`../../../AGENTS.md`](../../../AGENTS.md).

**Unpublished, at its own address. Read [`STATUS.md`](STATUS.md) first.** Every path here is inside `src/cats/overhaul/`; the live game one folder up is separate.

## Start here

**Before you change how the game plays, looks or reads:** [`GAME_DESIGN.md`](GAME_DESIGN.md). It holds the pillars, what the owner decided and turned down, and the pacing targets. What to do next is in the [ranked work list](../../../docs/design-explorations/cat-clicker-backlog.md).

1. [`README.md`](README.md) — game loop, mechanics.
2. [`DEVELOPMENT.md`](DEVELOPMENT.md) — how it is built.
3. **Furniture and rooms:** [`furniture/README.md`](furniture/README.md) (read before touching furniture or placement).
4. **Art, colours, shadows, scene controls:** [`DESIGN.md` § Art direction](DESIGN.md#art-direction).
   **Generated boxes and bowls:** [`furniture/kit/`](furniture/kit/), test page `/cats/overhaul/?artlab`, skill [`labs-art-review`](../../../.agents/skills/labs-art-review/SKILL.md).
5. **Copy:** [`COPY_STYLE.md`](COPY_STYLE.md) for anything the story says; [`docs/USER_COPY_STYLE.md`](../../../docs/USER_COPY_STYLE.md) for buttons, errors and settings.

## Who is who

**The player is a human with a cat. Never the other way round.** You get the jobs and the pay, and only the cat reviews you. The cat never works, talks, earns or owns anything. Treats are money, because money only matters if it buys cat treats. Love is why treats matter.

`story/script.test.ts` checks the game text for both mix-ups. When you find a new way to blur them, add it there.

## The story and the loop

_Meets Expectations_ runs on top of the real game, never beside it. The owner turned down a version where buttons only turned the page: "it now feels like a kinetic novel".

- **Words:** `story/script.ts`. A beat is a condition on the game plus a line or two. Keep lines short and never explain them; the owner found an earlier draft "overly verbose".
- **Rules:** `story/progress.ts` decides what is told, revealed and reviewed.
- **Pacing:** `story/pacing.test.ts` has five made-up people (`test/players.ts`) play the real game to its end. It fails when one gets stuck, or waits longer than today for something new. Its ceilings may only go down. Run it with `SHOW_PACING=<file>` before and after any price change, and with `TRY=<name>` to open the game at `?try=<name>` ([`TRY.md`](TRY.md) lists the proposals).
- **The joke, which the game never explains:** you treat the cat as your boss, and your boss does not care what you do. You leave a form on the floor and it steps on "Meets expectations". You read into that and set yourself a goal. Work never rates you: the owner found job reviews "random and forced".
- **Goals are the backbone** (`story/goals.ts`): review, choose a goal, reach it, earn merits, ask again. Every goal says exactly what to do and never gets stuck: testers never worked out "Share 6 nice moments". The last one is every treat on Earth, and then you fill in line 1.
- **Merits are the owner's design. Keep them.** Goals pay in merits, so do not add a second kind of upgrade beside them.
- **The cat only ever says "Meets expectations"**, and line 1 stays blank until the ending.
- **Say what the cat did, never what it means.** The owner, on "probably hungry.": "I just assume the game is telling me that the cat is hungry."
- **Saves:** `game/save.ts` and `game/useSavedGame.ts`. New fields get the new-game default at any depth. Renaming or retyping one starts players over, unless `save.ts` converts it.
- **"Strongly exceeds expectations" is the top box on the form**, so you see what you missed.
- **A line answers what just happened.** A pet gets something you would feel in your hand, not a verdict, and no line may contradict the screen. The owner called "the cat allows it." "very weird".
- **Nothing on screen moves.** Every part of the panel has its place before it arrives, and keeps its size. `e2e/cats-steady-layout.spec.ts` plays through and fails on any shift. Add new parts to its list.
- **No line says you did something you did not click.** Words come from the cat, the room, or your last click. The owner, on "you buy a lint roller.": "I didn't buy anything?"
- **There is always a next thing on screen, filling up.** Never a grey button with no way to see how close you are. The owner got stuck at 14 love. First pay comes within 30 seconds, and love without petting within 75.
- **One column, no tabs:** your job, what it buys, your goal (`components/panels/GamePanel.tsx`). Merits and forms are sheets on top.
- **Every box and bowl is its own item** (`game/items.ts`). `thingQuantities` is the count, `items` the looks, and a test keeps them equal. Swapping changes looks only, never costs real money, and can be undone.
- **The cat uses things by choice**, so never write a line that says it did unless `catHas` holds it.
- **Fresh players before the owner:** skill [`labs-fresh-player`](../../../.agents/skills/labs-fresh-player/SKILL.md).
- **Small observations stay rare** (`story/useStory.ts`). Testers once saw 40 of 60 log lines about petting.

Plan: [`cat-clicker-story.md`](../../../docs/design-explorations/cat-clicker-story.md).

## Pitfalls

- **ECS boundaries** — game logic in systems/components; do not bypass the world projection layer (see `WorldProjectionConsistency.test.ts`).
- **Large shell:** `App.tsx` — follow [`COMPONENT_DECOMPOSITION_PATTERN.md`](../../../docs/COMPONENT_DECOMPOSITION_PATTERN.md) before adding major UI blocks.
- **No cross-app imports** — shared code only via `src/shared/**`.

## Tests

- Unit: `npm test -- src/cats/overhaul`
- Browser: `npx playwright test src/cats/overhaul/e2e`
