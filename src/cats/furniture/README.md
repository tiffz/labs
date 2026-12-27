# Furniture and rooms

`createRoom(seed)` returns a palette and placed furniture. The same seed always gives the same room.

| File         | Job                                                         |
| ------------ | ----------------------------------------------------------- |
| `palette.ts` | Picks the room's colours and says which pairs must contrast |
| `shapes.ts`  | Furniture art as data, and how to measure it                |
| `pieces.ts`  | One builder per kind of furniture                           |
| `room.ts`    | Groups, packs and checks the room                           |

`components/game/FurnitureView.tsx` draws a piece. `engine/spawn.ts` puts a room in the world.

## Rules

1. **Never write a piece's size beside its art.** Read `piece.bounds`, which is measured.
2. **Never loosen `room.test.ts` to a pass rate.** Fix the rule that let the bad room through.
3. **Turn taste into rules.** When a room looks wrong, name why, then add it to `paletteProblems` or `roomProblems` with a test.
4. **Look at many rooms.** Open `/cats/?debug` and press Randomize Furniture. The panel shows the seed, so you can report a bad room by number.

## Adding a piece

Add a builder to `PIECES`, then place it in `room.ts`: in a group if it belongs with something, or in `extras` if it stands alone.
