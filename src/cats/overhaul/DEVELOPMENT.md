# Cat Clicker overhaul: how it is built

## The world runs outside React

The cat, its physics and its animation live in a small entity-component-system (`engine/`), because React state could not keep up with them.

- `GameLoop` runs every system once a frame, with each step capped at 25 ms, then sends a `world-tick` event. React listens, and never polls.
- `WorldProvider` lists the systems in order: choice, run control, jump, movement, shadow, input, cat state.
- **All projection goes through `CatCoordinateSystem`**: `catToScreen()` and `getShadowPosition()`. The floor fills 40% of the room's height, and the camera pans sideways.

## Furniture and rooms

Build each room from a seed by packing pieces side by side. See [`furniture/README.md`](furniture/README.md).

The first engine kept a table of furniture sizes beside the art. The two drifted apart, so it checked for collisions against the wrong boxes, and its tests were loosened (up to 85% of rooms could overlap) until they passed. Now:

- `pieces.ts` states the box each drawing fills. A browser test measures the drawing and fails if they differ.
- Things that belong together (couch and window, counter and lamp) share a column.
- Columns are packed by their drawn width, so they cannot overlap.
- `roomProblems()` lists what is wrong with a room. Tests require an empty list for 5,000 seeds.

## What the cat does by itself

`CatChoiceSystem` moves the cat between things that offer it a spot. React tells it what is going on through `world.catWishes`, and never moves the cat. The cat is the thing you click, so its own life must never get in the way of yours.

- **You come first.** The wand, the arrow keys and reduced motion stop it at once. A pet makes it stay a while, but it still goes to see a new thing later.
- **It goes home.** It spends at least half its time on the rug, and never leaves while you own nothing.
- **Ground is where it sits.** `world.seats` holds the height, so jumps start and land there.
- **It says what it used** with a `cat-uses` event. The story listens, so a line about the box only appears when the cat is in one.
- Browser tests call `window.__CATS__.sit('couch')`. Live builds leave it out.

## Love, hearts and awards

- **One number.** Work out the love, add it to the game, then draw the hearts from that same number. Never write a love amount into a handler.
- **Playing is not petting.** The feather pays love through `onLoveGained`, so it never counts towards a petting goal.
- **An award is marked as in progress before anything else**, for 50 ms. React state arrives late, and once let an award be given twice.

## Mouse and effects

- The pointer's place lives in refs, never in React state: it once caused 60 renders a second. Components listen through `onMouseMove()` in `useMouseTracking`.
- Hearts start at the click, in screen coordinates. A timer removes them, because no animation ends when motion is off. Sleep Zs measure the cat with `getBoundingClientRect()`.
