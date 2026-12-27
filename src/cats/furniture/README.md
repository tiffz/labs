# Furniture and rooms

`createRoom(seed)` returns placed furniture. The same seed always gives the same room.

| File        | Job                                                     |
| ----------- | ------------------------------------------------------- |
| `art/*.tsx` | One drawing per piece, with y pointing up               |
| `pieces.ts` | Lists the pieces, the box each drawing fills, its scale |
| `room.ts`   | Packs and checks the room                               |

`components/game/FurnitureView.tsx` draws a piece. `engine/spawn.ts` puts a room in the world.

## Art direction

The owner drew the originals and rejected five restyles of them. Fix drawings; do not restyle them. To explore a change, vary one thing at a time and keep the original in the comparison.

1. **The cat is the star.** It is the biggest, darkest and silliest thing in the room. Furniture is plain.
2. **Few, big, mostly straight-edged shapes.** Corners are softened, not inflated. No arches, outlines, props or patterns.
3. **Warm and pale, with a few crisp accents.** Dusty pink, peach and honey, plus the dark window frame, the brown door and the hot pink rug. Muting the accents made the room look fuzzy.
4. **Plenty of bare wall.**
5. **One faint top-to-bottom gradient per shape** (`art/Fade.tsx`). Strong ones look striped, and flat fills look like cut-out blocks. No glows, except a faint one at a lamp.
6. **The background sets the mood.** The wall fades from pink to cream like a sunrise, and the floor is a soft, sandy peach, never orange. No sunbeams or patches of light.
7. **Every object must make sense.** Books touch shelves, furniture stands on the floor, lampshades widen downward, a window shows a real view. The cat is not in the paintings.

Show the owner before and after pictures of any change to the art.

## Layout rules

1. **Never loosen `room.test.ts` to a pass rate.** Fix the rule that let the bad room through.
2. **Turn a bad room into a rule.** Name what is wrong, then add it to `roomProblems` with a test.
3. **Look at many rooms.** Open `/cats/?debug` and press Randomize Furniture. The panel shows the seed, so you can report a bad room by number.

## Adding a piece

Draw it in `art/`, list it in `pieces.ts`, then give it a column in `room.ts`. `e2e/cats-furniture.spec.ts` measures the drawing in a browser and fails if its box in `pieces.ts` is wrong.
