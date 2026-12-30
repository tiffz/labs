# Cat Clicker: game design guide

Read this before you change how _Meets Expectations_ plays, looks or reads. Then open [`AGENTS.md`](AGENTS.md) (story and screen rules), [`COPY_STYLE.md`](COPY_STYLE.md) (voice), [`DESIGN.md`](DESIGN.md) (art) and [`STATUS.md`](STATUS.md) (state, faults, what to leave alone). Antigravity loads none of them.

"Decided" and "Turned down" are Tiff's. An agent wrote the rest on 2026-12-30: use it until play or Tiff proves it wrong.

## The game in three sentences

You have a cat: petting it makes love, love wins you jobs, jobs pay in cat treats, and treats fill a home that makes more love. You leave a review form on the floor, the cat steps on "Meets expectations", and you set yourself another goal. It is a cute clicker full of things to find, for people who always want top marks, and it ends: funny first, then moving.

## Pillars

| Pillar                                         | It is broken when                                                                                                                       |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **1. The clicker comes first.**                | With every story line hidden, a fresh tester would quit within ten minutes.                                                             |
| **2. Nothing you do changes the cat's mind.**  | The paw lands on another rating, or a reward or line says you won it over. The love counter is only a currency.                         |
| **3. There is always something to find.**      | An active player goes two minutes with nothing new before the last goal, or a goal or label names a trick they have not found.          |
| **4. The home fills up, and the cat decides.** | Something you bought never shows in the room, or the cat never uses it by itself.                                                       |
| **5. Few parts, real choices, no tricks.**     | One pick is best for every player, luck makes someone stronger, leaving costs something, or a new part touches fewer than two old ones. |

## The loop and its three currencies

Pet, get hired, get paid, buy, make more love. Beside it: choose a goal, reach it, earn merits, ask the cat, choose again.

|            | Comes from                            | Pays for                         | The choice it should ask          |
| ---------- | ------------------------------------- | -------------------------------- | --------------------------------- |
| **Love**   | Petting and play, the home, a fed cat | Interviews, promotions           | Climb this job or start the next? |
| **Treats** | Every job you hold                    | Things for the cat, and its food | Feed the cat or furnish the room? |
| **Merits** | Goals, milestones                     | Five boosts                      | Which one suits how I play?       |

A goal is a choice too: work, the cat or the home. A choice is real when two kinds of player should pick differently.

## What Tiff decided

All in December 2026. Art is in [`DESIGN.md`](DESIGN.md#decisions-so-far).

- **27th:** The story is _Meets Expectations_. You are the human. Treats are money, and love is why they matter. The story ends, rides on a real loop and uses few words.
- **28th:** Only the cat reviews you, and its rating never rises. The ending fills in the form's line 1 instead. You set your own goals, and they are the backbone. Merits stay. The start must be quick. Boxes are one of a kind and pile up; you can swap or sell them. The cat uses things by choice. Toys must matter in play. Bites are rare, and yours to mend or keep. Hats are far rarer, and earned.
- **29th:** Shelved. **30th:** Get it ready for Tiff to pick up, and for a release one day. Keep it cute and exploratory, with progress and choices as strong as these ideas allow. Force in no outside principle.
- **Always:** nothing that preys on players. Luck decides looks, never strength, and never costs real money. No streaks, daily rewards or countdowns.

**Not yet seen by Tiff in play:** choosing goals, merits as their pay, the softer colours, the ending.

**Never ruled on, so propose freely:** every price and percentage, 14 forms, the last goal's ten million treats.

## What Tiff turned down

- A story mode beside the game, job reviews, lines that explain the cat, endless play, dress-up, every restyle.
- Other stories: [the plan](../../../docs/design-explorations/cat-clicker-story.md#turned-down) lists five. Proof of Affection and Probably Just Hungry were not picked.

## Pacing targets

A simulator (`targets.mjs`, not in the repo yet) measured these on 2026-12-30 with players modelled on AI testers. "Tried" is the rule set to make playable next; nobody has played it. Times are the worst of 25 games per player; ratios and the ending are typical. Today meets only the first row. Tried misses only the bold one. Passing does not mean fun.

| Check                                                  | Target           | Today            | Tried       |
| ------------------------------------------------------ | ---------------- | ---------------- | ----------- |
| Hired; love without petting; first form                | 0:30; 1:15; 3:00 | 0:24; 0:45; 2:22 | same        |
| Longest stretch with nothing new, before the last goal | 2:00             | 15:26            | 1:10        |
| The same, looking in one minute in six                 | 6:00             | 12:23            | 5:14        |
| Longest wait between forms                             | 5:00             | 14:44            | 4:44        |
| Length of the last goal                                | 4:00             | 14:49            | 2:02        |
| Promotions that add 1% or more love per second         | 80%              | 3%               | 88%         |
| Slowest goal on a form, against the quickest           | 2.5×             | 4.8×             | 1.9×        |
| Slowest way to play, against the quickest              | 1.5×             | 1.7×             | **1.6×**    |
| Furniture only, against furniture and food             | 1.5×             | 1.9×             | 1.5×        |
| Next-best merit, against the best                      | 10% slower       | 21%              | 4%          |
| Jobs met before the ending                             | 9                | 6                | 9           |
| Stuck for good, pressing the first lit button          | 0%               | 27%              | 0%          |
| Ending                                                 | Tiff's call      | 17 to 64 min     | 8 to 16 min |

"New" means a line, a job, the first of a thing or a new kind of goal, not a third bowl. Never move a target to pass it.

[`story/pacing.test.ts`](story/pacing.test.ts) now has five made-up people play the real game (`SEED=2 SHOW_PACING=<file> npx vitest run src/cats/overhaul/story/pacing.test.ts`). It also counts new job titles as new, so its numbers for today differ: at most 4:39 with nothing new, and an ending after 14 to 45 minutes.

## The twenty cards

Tiff shared [these](https://x.com/Aiazujeta/status/2138135417413054674) to think with, not to tick off.

- **Here, make stronger:** Pick One of Three (goals). One Resource, Two Uses (food or furniture). Synergy and Systems That Collide (food and home lift each other). Tension and Release (the empty warm bed, the last form). So Close (honest bars, never a fake near miss).
- **Fit, not built:** Hidden Shortcut (a slow blink you find). Perfect Timing (a pause makes the next pet worth more; plain pets always work). Tools That Open the World (the perch shows what is outside). Surprise Reward (small things the cat leaves, never rolled). Power Spike (zoomies: rare, set off by play, free to miss).
- **Only if bent:** Risk and Reward (two funny rejections, then hired). Combo Meter (the same pause, no meter). Press Your Luck and Telegraphed Danger (belly and tail: a joke that never takes love back).
- **No:** Hard Counters, Comeback, Closing Space, Instant Retry, Race Your Ghost. They need an enemy, a clock or a loss.

## How to propose a change

1. In one sentence: what is wrong, for which player, and which pillar it breaks.
2. Check it against "Decided", "Turned down" and the table in `DESIGN.md`.
3. **Numbers:** change one rule, and show the simulator and the pacing test (`AGENTS.md`) before and after.
4. **Pace, look, feel or a joke:** a picture or playable first, beside today's. Say which you would pick.
5. Run skill `labs-fresh-player` until its stop rule is met. Then Tiff.
6. Write Tiff's answer here, dated, or in `DESIGN.md`'s table if it is art. Your words, never Tiff's: this repo is public.

Bugs and tests need no question.
