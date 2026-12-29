---
name: labs-fresh-player
description: Find the obvious problems a person notices in the first minute — spawn blind testers who know nothing about the app, play it through screenshots with a real mouse from an empty start, and report where they got stuck, bored, confused or annoyed; fix, then repeat with new testers until two rounds in a row find nothing obvious. Use before asking the owner to look at any new or changed screen, flow, game loop or on-screen text. Complements labs-qa-review (which hunts bugs) by judging how it feels to someone new.
---

<!-- AUTO-GENERATED from .agents/skills/labs-fresh-player/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# Fresh players

**The owner is not the tester.** If the owner finds something a stranger would see in a minute, this
process failed. Fix the bug, then fix the process (step 6).

## Why it exists

Cat Clicker passed 521 tests, a pacing robot and two reviewers. The owner then got stuck in the first
minute. Every checker shared the same faults:

| What the owner caught                             | Why the checks missed it                                                | So now                                           |
| ------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------ |
| Stuck at 14 love beside a grey button             | The pacing robot knew the rules. Browser tests started from later saves | Testers know nothing and start from empty        |
| Too slow to automate                              | The test compared the game with a number I had picked                   | Testers say when they would have quit            |
| "you buy a lint roller": "I didn't buy anything?" | Lines were read as a list, away from the click that caused them         | Every line is judged against the last thing done |
| One lone tab over an empty panel                  | Screenshots were checked for defects, never for "what would I do now?"  | Testers say what they would do at each screen    |
| The panel jumped                                  | Stills cannot show a jump                                               | Testers see strips of frames                     |
| Reads like a novel, not a game                    | Nobody asked if it was fun                                              | Testers say if they would open it again          |

## 1. Prove the testers can see

Once per app, and again when this skill or the tool changes: plant 3 or 4 faults like the ones the
owner has caught before (`--plant`, see `scripts/fresh-player.mjs`) in **one** tester's copy. Give
that tester the same brief as the others and do not mention it. If a planted fault goes unreported,
make the brief better before you trust a quiet round.

## 2. Send in three testers

Start one session each (`serve`, in the background), then spawn three `general-purpose` agents at
once with the brief below. New agents every round: anyone who has seen the app is no longer fresh.
Change only the person:

- **Phone, impatient.** Skims, taps fast, quits when bored.
- **Desktop, curious.** Never plays this kind of thing. Reads every word, takes them literally.
- **Knows the genre, hard to please.** Compares it with the best they have used.

Tell them nothing else. Not what changed, what it is for, or what worries you.

### The brief (copy it whole)

> You are {person}. A friend sent you a link with no explanation. Use it the way you really would.
>
> You see it only through this tool: `node scripts/fresh-player.mjs {dir} <command>`. Commands:
> `look`, `click x y [times] [msBetween]`, `move x y`, `drag x1 y1 x2 y2`, `scroll x y pixels`,
> `key Enter`, `wait seconds`, `reload`. The screen is {390x844 | 1440x900}. Each command prints a
> screenshot path: open it with Read. Look at the strips of frames too, for anything that jumps,
> flickers or vanishes.
>
> Do not open any other file, search the project, or run anything else. If you learn how it works
> from anywhere but the screen, your report is worthless.
>
> Before each action, note: what I see, what I think I should do and why, what I expect. After it,
> note any gap between what you expected and what happened. Read each piece of text right after what
> you just did, and ask whether it is true, whether it makes sense, and whether you would say it.
>
> Keep going for {15} minutes on the printed clock, or until you would honestly close it. If you
> would close it, say when and why, then carry on so we learn about the rest.
>
> Report:
>
> 1. **The first minute**, told as it happened. When did you know what to do? When did it get good?
> 2. **Every moment** you were stuck, bored, confused, annoyed or misled: clock time, screenshot
>    path, what you thought, how bad (would quit / annoying / small).
> 3. **Every line of text** that felt wrong, with what you had just done.
> 4. **Anything ugly**: crooked, cramped, empty, cut off, hard to read, or that moved by itself.
> 5. **What you liked**, so nobody ruins it.
> 6. What it is about, in one sentence. Would you open it again tomorrow? Would you send it on?
>
> Be blunt. Do not be polite, guess at causes or suggest designs. Do not pad: if a part was fine, say so.

## 3. Take the reports at face value

- **A tester cannot be wrong about being confused.** You may reject a claimed fact (open the
  screenshot), never a feeling. "They missed the hint" means the hint failed.
- Two testers hit it, or one would quit: fix it now. One tester, small: fix it unless it is a matter
  of taste, then write down why not.
- Look for the cause behind several complaints before you patch each one.
- **Taste is the owner's.** Do not restyle something the owner has already approved because a tester
  dislikes it. Note it for them.

## 4. Fix, then lock it in

A finding a test can hold becomes a test, proven to fail without the fix. A finding about words
becomes a rule in the app's text test. The rest goes in the app's `AGENTS.md` as one line with the
tester's words.

## 5. Go again with strangers

Repeat from step 2. **Stop when two rounds in a row have no "would quit" and nothing two testers
share.** Five rounds without that means the design is wrong, not the details: stop patching, and
rethink the part they keep tripping on.

Then play it yourself once from an empty start, at both sizes, with the owner's past complaints about
this app in front of you.

## 6. Tell the owner

Short: rounds, what changed because of them, what is still open, before and after pictures. Keep what
you could not judge (real phone, sound, taste) separate.

When the owner still catches something, add a row to the table above, and change the brief or the
people so that a tester would have caught it. That is the measure: **obvious problems found by the
owner, per build shown.** It should be zero.

## Limits

- Testers are models. They are more patient than people and praise too easily, so trust complaints
  over compliments and count what they did (`log.txt` has the clock) over what they say.
- They do not hear sound or feel touch, and they see strips, not smooth motion.
- Three browsers at once is the ceiling on this Mac.
