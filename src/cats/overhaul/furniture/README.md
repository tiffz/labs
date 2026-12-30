# Furniture and rooms

`createRoom(seed)` returns placed furniture. The same seed always gives the same room.

| File         | Job                                                     |
| ------------ | ------------------------------------------------------- |
| `art/*.tsx`  | One drawing per piece, with y pointing up               |
| `pieces.ts`  | Lists the pieces, the box each drawing fills, its scale |
| `room.ts`    | Packs and checks the room                               |
| `kit/`       | Generates endless boxes and bowls, and measures them    |
| `placing.ts` | Finds a place for a box or bowl you buy                 |
| `spots.ts`   | Where a cat can go: in, on or by a thing                |
| `look.ts`    | One answer to "what is this and how is it drawn?"       |

`components/game/FurnitureView.tsx` draws a piece. `engine/spawn.ts` puts a room in the world.

## Art direction

Read [`DESIGN.md` § Art direction](../DESIGN.md#art-direction) before you change a drawing, a colour or a shadow.

## Layout rules

1. **Never loosen `room.test.ts` to a pass rate.** Fix the rule that let the bad room through.
2. **Turn a bad room into a rule.** Name what is wrong, then add it to `roomProblems` with a test.
3. **Look at many rooms.** Open `/cats/overhaul/?debug` and press Randomize Furniture. The panel shows the seed, so you can report a bad room by number.

## Adding a piece

Every room gets one of each piece in `ROOM_PIECES`. Things the player buys, such as the cat bed, go in `PIECES` and in `BOUGHT_FURNITURE` in `room.ts`, which says where they stand. They appear with the first purchase.

Boxes and bowls are different. (So is everything else in the shop with `?try=things`: see [`TRY.md`](../TRY.md).) Each is a saved item (`game/items.ts`) with its own traits and place, so a player can own many, swap one or sell it.

**Traits are saved, never a seed.** Better art must not change a box someone loves.

**A box or bowl you paid for always shows.** The window perch, cat tree, catnip, slow feeder, dispenser and a second bed do not: nobody has drawn them yet. `findPlace` keeps clear of the cat and the bed, and in a full room it takes the least crowded spot. An early version gave up instead, and 7% of a full home was invisible.

## Letting the cat use it

Give the piece or kit `spots`, in the drawing's own units. The cat then finds it by itself (`engine/systems/CatChoiceSystem.ts`), with no code for that thing.

- `in` sinks the cat behind the front of the thing. Supply that front as `Front` or, in a kit, the shapes from `face` onwards.
- `on` puts the cat on top. `by` puts it just behind, looking over.
- `sleep: true` lets it sleep there.

The cat is about twice as wide as the widest box. It squeezes in; it does not shrink.

Draw it in `art/`, list it in `pieces.ts`, then give it a column in `room.ts`. `e2e/cats-furniture.spec.ts` measures the drawing in a browser and fails if its box in `pieces.ts` is wrong. `e2e/cats-contrast.spec.ts`, switched off for now, checks that it does not blend into the room.
