# Cat Clicker overhaul: status

Shelved on 2026-12-29. The owner asked for it to go behind a flag until they have time to judge it. **Do no design, art or tester work here until the owner asks.**

## How to open it

| Address                  | What you get                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| `/cats/`                 | Today's game, from `src/cats/`. Everyone gets this.                                                |
| `/cats/overhaul/`        | The overhaul, _Meets Expectations_, from this folder. Nothing links to it; search engines skip it. |
| `/cats/overhaul/?artlab` | The page for testing generated boxes and bowls.                                                    |
| `/cats/overhaul/?debug`  | The debug panel, with the room's seed.                                                             |

The address is the flag. Each game is its own page and its own folder, with its own copy of every file, so neither loads the other's code or CSS. A bug in a file both have needs fixing twice.

The overhaul saves to `cats:save:v1` in the browser. The live game saves nothing and never reads or writes that key. To start the overhaul again: `localStorage.removeItem('cats:save:v1')` in the browser console, then reload.

**What holds the flag in place**

- [`../overhaulFlag.test.ts`](../overhaulFlag.test.ts) follows every import from both pages. It fails if `/cats/` starts opening the overhaul, or if one game loads the other's code.
- [`../e2e/cats-overhaul-flag.spec.ts`](../e2e/cats-overhaul-flag.spec.ts) opens both in a browser and checks that the live game leaves the save alone.

## What state it is in

It plays from the first pet to the ending, and saves. Read [`README.md`](README.md) for the rules, [`AGENTS.md`](AGENTS.md) for what the owner has asked for and turned down, and [`DESIGN.md`](DESIGN.md) for the art rules. The wider plans are in [`docs/design-explorations`](../../../docs/design-explorations/README.md): `cat-clicker-story`, `cat-clicker-items` and `cat-clicker-engine`.

- **Built:** the review and goal loop, saving, generated boxes and bowls you can swap or sell, a cat that climbs, sits and sleeps by itself, softer colours, and the round bed.
- **Built since the owner last played:** you choose your own goals, goals pay in merits, and job reviews are gone. They asked for this and have not seen it.
- **Not good enough yet:** two of three fresh players would have closed it within nine minutes. The list is below.
- **Known failing test:** `e2e/cats-contrast.spec.ts` is switched off with `test.fixme`. It wants the weakest tenth of each outline at least 12 colour steps from the background; the lamp measured 0.7, the scratching post 6.4, and random boxes and bowls sometimes fall short. Either the colours or the test must change.
- **Never done:** comparison pictures (the route has `visual: false`), or a try on a real phone.

## How to remove the flag

**To make the overhaul the live game** (the owner must say yes first):

1. Delete everything in `src/cats/` except `overhaul/`, then `git mv` the contents of `overhaul/` up into `src/cats/`. Relative paths that leave `src/cats/` lose one `../`; `npm run typecheck` finds the code ones and `npm run check:doc-links` the rest.
2. Take the overhaul out of `vite.config.ts`, `knip.config.ts`, `e2e/routeRegistry.ts`, `e2e/smoke/phoneFloorBaseline.json`, `public/robots.txt`, `scripts/run-scoped-e2e.mjs`, `scripts/art-sheets.mjs`, `docs/bundle-size-baseline.json`, `docs/page-load-baseline.json` and the skill `labs-art-review`. `git grep -n "cats/overhaul\|cats_overhaul"` lists every place. The overhaul has no `!important` and no React hook violations, so also delete the live game's lines from `scripts/css-important-baseline.json` and `scripts/react-hooks-baseline.json`.
3. In `index.html`, remove the `noindex` line and put the address back to `/cats/`. In the overhaul's browser tests, change `/cats/overhaul/` to `/cats/`.
4. Delete `overhaulFlag.test.ts` and `cats-overhaul-flag.spec.ts`.
5. `warmUpCatsTabbedPanelMaterialFonts` in `e2e/visual/visualTestUtils.ts` clicks the old game's tabs, which the overhaul does not have. Wait for the fonts only. Then replace `cats-desktop.png` and `cats-mobile.png` with the owner's OK (skill `labs-visual-regression`).

**To drop the overhaul:** delete `src/cats/overhaul/`, do steps 2 and 4, and delete the three `docs/design-explorations/cat-clicker-*.md` files. Browsers that opened it keep one small unused save.

## What testers found, not fixed

Round 1 (three players) and round 2 (two finished; the genre expert was stopped early, so it does not count).

**Leave alone:** the review and its paw, the comments, the huge cat in a tiny box, the feather leap, "the bed is warm. nobody is in it." then "somebody is in it.", the interview rejections, the job titles, "the cat was waiting for you.".

**Would quit**

- About 4:50 on a phone: promotions jump to 15,000, then 65,000, then 200,000 love, with nothing but tapping between.
- About 8:00 to 9:00 on a desktop: no new lines, and nothing new in the room.
- "Own every treat on Earth" is the only choice when it comes, looks hours away, and stops the reviews, which are the best part. Real players reached it at 10:13. In `story/pacing.test.ts` the player who always takes the quickest goal gets there at about 6 minutes, and a slow one at 37.

**Both players**

- Window perch, cat tree and catnip never appear when bought. Nor do a second bed or tree. One also missed the slow feeder and dispenser. These need drawings, shown to the owner as pictures before anything is built.
- Later promotions say nothing. Early ones all have a joke.
- "Get 3 boxes 0/3" while you own two. It means three more.
- "got it." appears before the cat has the feather. The feather also counts as petting.
- "+15% room" and "+25% pouncing" mean nothing.
- The round buttons cover bowls and boxes, and the target button seems to do nothing.
- Nothing says you keep your first job when you take a second.
- Boxes and bowls pile up on the right of the room.

**One player**

- The walking button still shows on a phone and talks about arrow keys. The rule that should hide it needs a check on a real phone.
- "Save up 80,000 treats" cannot be changed and punishes buying.
- Fast taps make the cat hop, and nose taps stop counting.
- The cat walks off while you pet it. Cheek goals are hard when it sits on the counter.
- Long job titles are cut off on a phone.
- A double click on "Ask the cat for a review" could pick the middle goal.
- "Decorative: Buy a bowl" is wrong, and "You know this box." repeats on every box.
- The "Up top." award did not come from petting the top of the head.
- "Buy 3 merit upgrades" is free when you already hold the merits.

Stop testing after two rounds in a row with no "would quit" and nothing two players share.

## What the owner wants later

- Many bed and tree shapes the cat really uses, climbing by itself and sleeping somewhere cozy.
- Generated lamps, paintings the cat made, counters, shelves, couches, chairs, tables, rugs, wallpaper and carpet.
- Toys as real mechanics in the core loop.
- Bite marks: rare, looks only, fixable or keepable. Accessories: extremely rare and earned, never a dress-up game.
- Moving things and putting them away.
- Soft pastels for most of the world, flat and minimal. Every new kind of drawing is shown as a picture first.

## What the owner still has to judge

- Keep the cat-face boxes?
- Allow rare green or lilac boxes? The colour rules ban both now.
- OK to publish, and a quick try on a real phone.
- The goal loop itself: is asking the cat for a review, choosing a goal and earning merits fun?
- Pictures of the review form, the goals and the ending, which they have not seen.
- Drawings for the cat tree, window perch, catnip, slow feeder, dispenser and second bed. None exist yet.
