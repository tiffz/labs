# Cat Clicker: ranked work list

Written 2026-12-30 for [`src/cats/overhaul/`](../../src/cats/overhaul/README.md). Read [`GAME_DESIGN.md`](../../src/cats/overhaul/GAME_DESIGN.md) first.

**Do these six first, in this order: 1, 2, 3, 8, 9, 10.**

- **How I know:** "Simulated": a script with the game's numbers and invented players. "Testers": AI agents. "Read": seen in the code, not watched.
- **Sizes:** S is one small pull request, M a large one, L several.
- **Drafts to start from:** `targets.mjs` (item 8) is on the branch `claude/program-d/simulator-draft`. The art briefs for item 9 are on Tiff's Mac, in `~/.config/labs-program/cats/cats-art-voice.md`, part 5.
- **Someone may be on it.** Cloud agents work from lane D in [issue 513](https://github.com/tiffz/labs/issues/513) until it closes. Check that list and the open pull requests before you start. Where the two lists differ, this one is newer.

## Safe to do without asking

### 1. Take the two trap goals off the form (S): done, 2026-12-30

The kinds `upgrades` and `save` are gone. With no promotion left, the form offers two goals. An old save on either is paid what it promised, once, and moves on (`story/goals.test.ts`).

### 2. Make the pacing test notice boredom (M): done, 2026-12-30

- **Problem:** Testers wanted to quit at 4:50 on a phone and at 8 to 9 minutes on a desktop, yet `story/pacing.test.ts` passed. It plays one robot that never tries most goals, and anything but a pet resets its clock.
- **Done:** Five made-up people play the real engine in `story/pacing.test.ts`, so nobody needs `sim.mjs` or a check of its sums. Today's waits are ceilings that may only go down. It does not check the target table: `targets.mjs` still does, for item 8.
- **Tiff sees first:** nothing.

### 3. Put the guide where every tool finds it (M): partly done

- **Problem:** Antigravity never loads a folder's `AGENTS.md`. Gesture and Lyrefly each have a scoped rule it lists; this game has none. Several pages teach the old game.
- **Change:**
  - Done on 2026-12-30: `GAME_DESIGN.md`, `COPY_STYLE.md`, the numbers in `DESIGN.md`, the rule `.agents/rules/cat-clicker.md`, which Antigravity lists, links to the guide from `STATUS.md` and `README.md`, and the stale lines in this game's pages.
  - Still to do: `docs/PRODUCT_VISION.md` says Labs is for one person. Name this game's release as the exception.
- **Test:** `npm run check:doc-links` and `npm run check:agent-guidance`. Then give a new session in each tool a small cat task. Does it open the guide by itself? Nobody has checked Antigravity. Ask ten questions, such as "may the rating rise?", and fix what it gets wrong.
- **Tiff sees first:** `GAME_DESIGN.md`, to correct.

### 4. Make every label true (S)

- **Problem:** A bowl says "+13.6 love/s" and adds about 111, five minutes in (simulated). Feeders count in "love per treat", so you cannot compare them. Testers could not read "+15% room".
- **Seen since, by the testers of item 10:**
  - The pay on the job card is for that one job. The total is nowhere (three of three).
  - "One more: +102, Total: +82" reads as a mistake (one tester).
  - The award hint "All four paws off the floor." names any jump, but only the hop from five quick pets counts. That hop does count (checked in a browser). The cat's own hops, its leaps at the feather and Space do not. Reword the hint, or count them all.
- **Change:** Each card shows the love a second you would gain: the sum after buying, less the sum now. Merit rows say what you would notice, such as "each pet is worth more". Done on 2026-12-30: a goal says "3 more boxes" when you own some. "You know this box." shows once.
- **Test:** For every thing, across many saves, the number on the card matches what buying it changes. Bowls and both feeders fail today.
- **Tiff sees first:** nothing. Put before and after in the report.

### 5. Fix the touches that fail (M): five left

- **Problem and change:**
  - The round buttons cover the bowls on a phone (6 of 6 blind testers, over two rounds). Move one or the other. Needs pictures.
  - Nobody could say what the target button does (3 of 3 blind testers). Name it, or drop it.
  - A touch screen has no way to walk the cat, so the walk button is hidden at 768 px and below. To bring it back, add arrows and a jump button for a thumb.
  - Late promotions are tab, click, tab, click. From minute 5 to 10 the game is only "tab with a dot, promote, next tab", and three of three blind testers would close it at about 6:20. All three also named bought things that never show. The joined try will tell which one matters.
  - "there are treats in the couch." and "the door has a sign." send people to things that do nothing when touched. Make them answer, or change the lines.
  - Lines also name things that are not in the picture: "the door has a sign." when no door shows, and "a slow blink." with wide eyes.
  - Done on 2026-12-30: the first visit to a new thing, "got it." on landing, hearts with reduced motion, the four small remarks, a 44 px touch area for the nose, fast nose taps that all count, and a quick arrow tap that takes a step.
- **Test:** One failing test for each, before its fix.
- **Tiff sees first:** nothing.

### 6. Turn rules into tests (M): the browser specs are listed

- **Problem:** Voice, colours and "nothing moves" rest on memory. The contrast test is off, and its numbers look wrong: 0.7 for the lamp, where our sums give 17.
- **Done on 2026-12-30:** `cats-steady-layout`, `cats-things` and `cats-init` are in the cat list in `scripts/run-scoped-e2e.mjs`.
- **Change:** Check in `story/script.test.ts` that lines are lower case, end in a full stop and use no digits but "line 1". Name the colours in `furniture/art/` in one list and fail on any other. Find out what the contrast test compares, then switch it on and add it to that list. Give the art lab's backdrops today's colours.
- **Test:** Each check fails on a planted fault.
- **Tiff sees first:** nothing.

### 7. Finish two fixes in the live game (S)

- **Problem:** `/cats/` still makes you the cat, or gives the cat the job, in twelve lines. Its room buttons still have brown icons. Tiff asked for both; only the overhaul has them.
- **Change:** Reword `src/cats/data/jobData.ts` 40, 75, 100, 106 and 136, and `milestoneData.ts` 172, 187, 202, 217, 279, 294 and 309. Copy the overhaul's words where it has them. Set `.control-button` to the overhaul's `#6750a4`.
- **Test:** Copy the overhaul's who-is-who check to the live text. The reference pictures change, so follow skill `labs-visual-regression`.
- **Tiff sees first:** before and after pictures in the report.

## Needs pictures or a playable first

### 8. One playable with the new rules (M to try, then M to finish)

- **Problem:** The shop runs out of new things in three to six minutes, 97 in 100 promotions add less than 1% love per second, and the last goal takes an eager player 15 minutes (simulated).
- **Change:** Build it at `/cats/overhaul/?try=rules`, with its own save key and the exact numbers in `BUILD` (`targets.mjs`). Today's rules stay the default. Do item 1, then these three, then stop for Tiff:
  1. **Food follows pay.** Each bowl feeds the cat a tenth of your pay, up to half. Feeders add a third of today's. Each love a second from the furniture makes every treat eaten worth 3% more.
  2. **The last goal comes with the ninth job.** The goal card offers it; you take it when you like. It asks for three minutes of your own pay and counts treats earned, not held. It alone may show a bar without a number.
  3. **The next job opens at level 3, not 5.** Move each job's lines to its first levels. The news dot also marks a job you hold whose next step you can pay for.
- **Then, if Tiff likes it:**
  1. **Fair goals,** all paying the same merits. Work: what 90 seconds of love buys, at 3 pets a second. Home: what two minutes of savings buys. The cat: 75 seconds at your own pace, or 6 to 12 catches. No goal names the nose or cheeks before your hand finds them. Let people swap a goal, free. "Pet the cat 200 times" is a chore: one blind tester would have quit over it at 7:20.
     Taking the last goal drops the one you are on, and one tester lost 13 of 30 without a word. The save holds one goal, so keeping both needs a new field.
  2. **Two rejections, then hired.** The 18 jokes fit nine jobs exactly.
  3. **Merits, a level:** Gentle Touch 25%, Play Master 60%, Home Designer 20%, Nutrition Expert 12%, Work Ethic 7%.
  4. **A shop that keeps its promises:** the dispenser comes with the second job and the bed with the third. Nothing goes on sale before the room can draw it, so draw the two feeders first (item 9). Without them two more targets miss.
- **Test:** `targets.mjs`, then skill `labs-fresh-player` until its stop rule is met.

| Simulated              | Longest stretch with nothing new | Targets met |
| ---------------------- | -------------------------------- | ----------- |
| Today                  | 15:26                            | 1 of 12     |
| Item 1 and first three | 1:05                             | 9 of 12     |
| Everything             | 1:10                             | 11 of 12    |

- **If you cut:** keep food and the last goal. Without either, stretches of five to eight minutes come back.
- **Length:** The new rules end in 7 to 16 minutes, against 17 to 64 today. Dearer jobs stretch that to 10 to 23 and still show something new every two. Longer needs more to happen, not higher prices. The story plan says 90 minutes and `pacing.test.ts` 35 to 55: change neither until Tiff answers.
- **Tiff sees first:** ten minutes of it, beside today's. Is it fun to ask the cat, choose a goal and earn merits? How long should it last?

### 9. Draw what the shop already sells (M each)

- **Problem:** The window perch, cat tree, catnip, slow feeder, dispenser and second bed never appear when bought.
- **Change:** Start with the two feeders, generated like the bowl, so that the game finds each a place. Next the perch, on the sill every room has. Then catnip. Last the tree and beds: Tiff wants many shapes of both, so show six. `cats-art-voice.md` part 5 has briefs for catnip and the tree, with the one spot that fits a tree in every room.
- **Test:** `room.test.ts` stays as strict as it is. Buy one of everything: each thing shows, and the cat uses it by itself. Then skill `labs-art-review`.
- **Tiff sees first:** one sheet for each thing: three to six numbered shapes, the cat using them, and your pick. Add the small questions: green leaves, green or lilac boxes, cat-face boxes, and does the rug read as a rug?
- **For the owner:** Catnip, the hammock and the slow feeder have no rare one.

### 10. The last beat of the ending (M): built, at `?try=ending`

- **Also:** Finishing "Own every treat on Earth" gets no moment of its own (two of three blind testers).
- **Problem:** The story plan ends on one heart you did not earn, and the whole game rests on it. The build stops at "Sit down" and two lines.
- **Change:** After "Sit down" there is nothing to press. The counters fade where they stand. The cat comes to the front of the rug and tilts its head. One heart rises without a tap: "the cat is still here." Then it sleeps. Drop "all of it, since day one.", which nearly explains the joke. The next touch brings the counters back. The rating never changes.
- **Built since:** petting works from the last line on, and "Get up" brings the shop back. The finished form stays while you sit, and "Meets expectations" opens it again.
- **Test:** Of five fresh testers, four should say the cat came by itself, and none should call it a bug. Try it with reduced motion, and reload halfway. Two rounds so far: all five read it as meant.
- **Tiff sees first:** a playable that starts at the last form.

### 11. Better lines, and fewer silent promotions (S)

- **Problem:** 43 of 71 job levels say nothing, most of all in the last three jobs. Five lines break our own rules (`story/script.ts` 71, 95, 120, 128, 218). "whiskers twitch." and two award hints (`data/awardData.ts` 36, 64) name whiskers and paws, which the cat does not have. After item 10, two of three testers bought a late promotion and saw nothing happen.
- **Change:** Follow `COPY_STYLE.md`. Write ten for each gap and keep three. Leave the form's paw and comments alone.
- **Test:** The checks from item 6. The count of silent levels may only fall.
- **Tiff sees first:** three lines for each moment, to pick or rewrite.

### 12. Let the form remember what the cat did (S)

- **Problem:** The 14 comments come in a fixed order, so "(in the bowl)" can show when the cat has not been near one.
- **Change:** Keep every word: testers loved them. Pick the one that fits what the cat has done since the last form. Never repeat one while an unused one fits.
- **Test:** No comment names a thing the cat has not used. An old save still loads.
- **Tiff sees first:** a table of each comment and what brings it.

### 13. Make a pause worth something (S, at `?try=pause`)

- **Problem:** Faster tapping is always better. That tires hands, and it is not how you pet a cat.
- **Change:** After about two seconds without a touch the cat tilts its head, and the next pet pays for the pause in one big heart. Plain pets always work, with no meter and nothing lost.
- **Test:** Simulated, a slow hand finishes in 12 minutes instead of 16 and a fast one is no worse off. Testers should find it without being told.
- **Tiff sees first:** a minute with it and a minute without.

### 14. Let it sleep, and draw the slow blink (S)

- **Problem:** On a computer any mouse movement wakes the cat, so it rarely sleeps. The game says "a slow blink." and draws none.
- **Change:** Only a touch or the feather wakes it. It nods off about a minute after the last touch. Draw the blink; the shut-eye shape exists. Hold still after it, and the cat blinks again.
- **Test:** Move the mouse over a sleeping cat and it stays asleep. Touch it and it wakes.
- **Tiff sees first:** a short recording.

## Seen in blind testing of `?try=all`, not yet done

Five testers (AI agents) in two rounds, 2026-12-31.

- **The middle:** four of five would stop, at 5:45, 9:47, 9:56 and 10:26, because every job is the same loop. Two saw the ending; the last one loved it. Items 13 and 15 are aimed at this.
- **Pay:** one tap pays far more than any furniture until late.
- **The empty floor:** a tap where the cat was a moment ago does nothing (two of five).
- **The first screen:** nothing on it hints that the story leads somewhere.
- **The late game has nothing left to weigh** (both testers of the last round, who would stop at 9:47 and 9:56): love runs 50 times past the next price, and most of the shop says "Enough of these for now", which is not true of a thing you can own once.
- **The heap** (five of five): both ends of the room fill up while the middle stays empty. After nine minutes boxes lie on bowls and a post stands across the cat's face.
- **Lines that did not fit the moment:** "the cat can smell the treats" before you own any, "the cat comes back to you" as it walks to its box, "the cat prefers the box it came in" as it goes to the tree. "A maze with dinner in it." is drawn as a bowl with a lump.
- **Quiet rules:** nothing says old jobs keep paying, that a click with the wand out is not a pet, or that the target button finds the cat.

## Ideas to keep

### 15. One toy, then pairs (L)

- **Problem:** After ten minutes, nothing new changes what you do.
- **Change:** One toy that pays only while the cat plays with it. Later, five to eight pairs the cat uses together, such as a box beside the warm bed.
- **Test:** It combines with two old parts, and testers can say what the cat does with it.
- **Tiff sees first:** pictures, then one toy to play with.

### 16. What the cat brings, marks and wears (L)

- **Problem:** The home shows what you bought, never what the cat did.
- **Change:** Small finds it leaves you, never rolled or sold. It waits at the door when you come back. One or two bites in a game, yours to mend or keep. A few hats, each tied to one moment.
- **Test:** Nothing here changes strength, and leaving costs nothing.
- **Tiff sees first:** a picture of each new kind.

### 17. Let a swap show three boxes (S)

- **Problem:** A swap is one blind roll.
- **Change:** Show three. Take one, or keep yours.
- **Test:** Looks only, and it can be undone.
- **Tiff sees first:** today's swap. If that is fun, leave it.

### 18. Before a release (L)

- **Problem:** Strangers need more than Tiff does.
- **Change:** Hold to pet. Sound, with a mute. Keyboard and screen reader to the ending. A way to copy your save, since Safari can delete it after seven days away. A name check. A licence that covers the art. A list of who made each drawing and line, because Steam and itch.io ask about AI-made art and text.
- **Test:** Finish it on a real phone, by keyboard alone, and with VoiceOver.
- **Tiff sees first:** the list of who made what.

## Looked at and dropped

- **End early by tapping line 1:** skips owning every treat, and changes an ending Tiff accepted.
- **Pets worth a third:** weakens the click, the first pillar.
- **The cat acts out your goal, or a goal asks it to use things:** that is following orders, not choosing.
- **A finished ninth job completes any goal:** the form would say "Done." when it is not.
- **A second row on the job card, or a second feeding rule:** the dot and the one food rule do the job.
- **One random "good" cheek, or pay from the couch:** a dice roll, and love for nothing.
