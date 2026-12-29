# Furniture and rooms

`createRoom(seed)` returns placed furniture. The same seed always gives the same room.

| File        | Job                                                     |
| ----------- | ------------------------------------------------------- |
| `art/*.tsx` | One drawing per piece, with y pointing up               |
| `pieces.ts` | Lists the pieces, the box each drawing fills, its scale |
| `room.ts`   | Packs and checks the room                               |

`components/game/FurnitureView.tsx` draws a piece. `engine/spawn.ts` puts a room in the world.

## Art direction

Read [`DESIGN.md` § Art direction](../DESIGN.md#art-direction) before you change a drawing, a colour or a shadow.

## Layout rules

1. **Never loosen `room.test.ts` to a pass rate.** Fix the rule that let the bad room through.
2. **Turn a bad room into a rule.** Name what is wrong, then add it to `roomProblems` with a test.
3. **Look at many rooms.** Open `/cats/?debug` and press Randomize Furniture. The panel shows the seed, so you can report a bad room by number.

## Adding a piece

Draw it in `art/`, list it in `pieces.ts`, then give it a column in `room.ts`. `e2e/cats-furniture.spec.ts` measures the drawing in a browser and fails if its box in `pieces.ts` is wrong.
