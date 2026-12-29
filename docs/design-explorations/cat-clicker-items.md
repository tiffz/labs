# Cat Clicker: a house full of boxes

Status: **proposed 2026-12-28, not built.** The owner asked for it; the numbers and screens below are the plan.

## What the owner asked for

- Small boxes, bowls and other things pile up around the house as you buy them. The cat stops wearing its box.
- Prices scale so the room does not get out of hand.
- You can move things and put them away.
- Sixteen boxes are sixteen different boxes. Which one you get is partly luck.
- You can sell one thing at a loss, which lowers the price again, and buy another to reroll.

## Journey

| Question          | Answer                                                    |
| ----------------- | --------------------------------------------------------- |
| Who, and when     | Someone petting a cat, with treats to spend               |
| Main thing to do  | Buy a thing and see which one arrives                     |
| Also              | Move it. Put it away or sell it                           |
| In the background | Love keeps coming, from things put away too               |
| What we hide      | Odds, item numbers, anything about sets until you own one |

## How it works

1. **Buying.** The new thing drops into a free spot near its own kind, and its name shows for a moment. No opening animation to sit through.
2. **Luck.** Boxes and bowls are endless, made by a generator that must pass the style rules ([the engine plan](cat-clicker-engine.md)). Cat ears, a drawn face and a cat-shaped hole are the rare finds. A box you just sold cannot come straight back. **Looks are the only difference.** If some boxes paid more, the best-paying room would beat the room you like. Treats are never sold for real money. Keeping one trait when you reroll costs more.
3. **Moving.** One button starts arranging. Drag anything you bought, or select it and use the arrow keys. Tap a thing for its name, **Put away** and **Sell**.
4. **Putting away.** Things put away wait in a tray that opens while you arrange. They still make love, so a tidy room costs nothing.
5. **Selling.** You get back half of what your latest one cost, and the next one costs what that one did. A reroll therefore always costs half the latest price, and selling can never make a profit.
6. **Limits.** At most 20 small things out at once. After that, new ones go to the tray. Nothing may cover the cat or the middle of the rug. A thing is never placed against something of its own colour: rose bowls vanish beside the rose bed.

## Prices

Simulated with the game's own pacing test, 25 minutes, a gentle and a brisk player.

|                                  | Today               | Proposed         |
| -------------------------------- | ------------------- | ---------------- |
| Things owned                     | 483 to 504          | 56 to 59         |
| Boxes                            | 94 to 98            | 17 to 18         |
| Each box costs                   | 1.12 times the last | 2.2 times        |
| Each bowl costs                  | 1.15 times          | 5 times          |
| Other things                     | 1.15 to 1.25 times  | 12 times         |
| Love without petting begins      | 18 to 23 seconds    | the same         |
| Longest wait for something to do | 23 to 25 seconds    | 48 to 80 seconds |

Each new thing also lifts the others of its kind (boxes 1.25 times, the rest 2 times). That replaces "×2 at 25", which testers could not read. The late game runs slightly fast, so the numbers need one more pass. The simulation does not include selling or rerolling.

## Art

Boxes and bowls come from a kit that follows [the perspective rules](../../src/cats/overhaul/DESIGN.md#perspective): sizes, colours, lids, tape and marks. Trees, beds, feeders, dispensers, perches and catnip each need a drawing the owner has seen, then a few variants.

## Build order

1. Each thing becomes its own saved item. Boxes and bowls from the kit, new prices, the cat out of its box, the bed's opening fixed, the cat tree.
2. Arranging and putting away, by touch, mouse and keyboard.
3. Selling and rerolling.
4. The other five things, one picture at a time.

## Risks

- Dragging on a phone can clash with the arrows and with petting. Arranging is a separate mode for that reason.
- Old saves count things instead of listing them. They convert once, and a test must prove nothing is lost.
- The longest wait roughly triples. Moving and rerolling should fill it; fresh players will tell us.
