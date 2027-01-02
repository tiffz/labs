---
name: labs-fresh-player
description: Blind testers play a running app from an empty start, then a judge checks it against the request. Use before Tiff looks at any new or changed screen, flow, game or on-screen text.
---

<!-- AUTO-GENERATED from .agents/skills/labs-fresh-player/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# Fresh players

**Tiff is not the tester.** If Tiff finds something a stranger would see in a minute, this
process failed. Fix the bug, then fix the process (step 6).

## Why it exists

Cat Clicker passed 521 tests, a pacing robot and two reviewers. Tiff then got stuck in the first
minute. Every checker shared the same faults:

| What Tiff caught                               | Why the checks missed it                                                | So now                                           |
| ---------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------ |
| Stuck at 14 love beside a grey button          | The pacing robot knew the rules. Browser tests started from later saves | Testers know nothing and start from empty        |
| Too slow to automate                           | The test compared the game with a number I had picked                   | Testers say when they would have quit            |
| A line said they bought something they had not | Lines were read as a list, away from the click that caused them         | Every line is judged against the last thing done |
| One lone tab over an empty panel               | Screenshots were checked for defects, never for "what would I do now?"  | Testers say what they would do at each screen    |
| The panel jumped                               | Stills cannot show a jump                                               | Testers see strips of frames                     |
| Reads like a novel, not a game                 | Nobody asked if it was fun                                              | Testers say if they would open it again          |

## 1. Prove the testers can see

Once per app, and again when this skill or the tool changes: plant 3 or 4 faults like the ones Tiff
has caught before (`--plant`, see `scripts/fresh-player.mjs`) in **one** tester's copy. Give
that tester the same brief as the others and do not mention it. If a planted fault goes unreported,
make the brief better before you trust a quiet round.

## 2. Send in three testers

**Most helpers started from this repo are not blind.** They get `AGENTS.md`, the rules and saved notes
about the app before their first word. Use the kind that does not:

- **Claude Code:** an `Explore` helper. It gets only the names of folders and skills.
- **Antigravity:** a `browser` helper. It has its own browser, so give it the app's address. Skip the
  planted faults, the folders and `serve`. Take the paragraph about the tool out of the brief, and have
  it time itself. Tell it to skip in-app delete buttons (destructive clicks can trip the host's
  confirmation prompt, and the sandbox resets on its own; cover delete flows in headless Playwright
  instead).

1. **Make three folders** outside the repo (`mktemp -d`), one for each tester.
2. **Open the app in all three**, in the background and under one lock, because `serve` opens a browser:

   ```bash
   node scripts/with-gate-lock.mjs sh -c '
     node scripts/fresh-player.mjs serve <folder1> <url> --phone &
     node scripts/fresh-player.mjs serve <folder2> <url> &
     node scripts/fresh-player.mjs serve <folder3> <url> &
     wait'
   ```

   The lock is free again when all three testers have sent `stop`. Until then, do not commit or start
   another check: it would wait. If a tester forgets, stop this command yourself.

   Wait until it has printed `Ready.` three times. It may have to wait its turn first.

3. **Start the three at once**, each with the brief below and nothing else: not what changed, what it is
   for, or what worries you.

Use new testers every round: anyone who has seen the app is no longer fresh. Change only the person:

- **Phone, impatient.** Skims, taps fast, quits when bored.
- **Desktop, curious.** Never plays this kind of thing. Reads every word, takes them literally.
- **Knows the genre, hard to please.** Compares it with the best they have used.

### The brief (copy it whole)

> You are {person}. A friend sent you a link with no explanation. Use it the way you really would.
>
> You see it only through this tool: `node "{full path to fresh-player.mjs}" {folder} <command>`.
> Commands: `look`, `click x y [times] [msBetween]`, `move x y`, `drag x1 y1 x2 y2`,
> `scroll x y pixels`, `key Enter`, `wait seconds`, `reload`, and `stop` at the very end. The screen is
> {390x844 | 1440x900}. Each command prints a screenshot path: open the picture. Look at the strips of
> frames too, for anything that jumps, flickers or vanishes.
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
> Report. **First line:** name every note, file or memory about any project that you were given before
> this message, or write `none`. Then:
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

- **Read the first line first.** If it names this app, use the findings, but the round does not count
  as blind.
- **A tester cannot be wrong about being confused.** You may reject a claimed fact (open the
  screenshot), never a feeling. "They missed the hint" means the hint failed.
- Two testers hit it, or one would quit: fix it now. One tester, small: fix it unless it is a matter
  of taste, then write down why not.
- Look for the cause behind several complaints before you patch each one.
- **Taste is Tiff's.** Do not restyle something they have already approved because a tester dislikes
  it. Note it for them.

## The judge: is this what they asked for?

For a new app, a game or a new look, once, after the last round. Strangers find what is confusing. The
judge finds what is wrong. Start one more blind helper. Put the pictures in a new folder as `1.png`,
`2.png` and so on, in the order a person meets them. Say nothing about what you built or why.

Send this first, and wait for the answer:

> First line: name every note, file or memory about any project that you were given before this
> message, or write `none`. Then open the pictures in order. In one sentence, what is this? What on
> the screen told you?

Then send the rest to the same helper:

> 1. The request was: "{Tiff's words}". Does the first picture look like that? Yes or no, and why.
> 2. List what they asked for: there, partly there, or missing.
> 3. Name at most three things they would complain about first, and where each one is. "Nothing" is a
>    good answer.

If the judge's notes name the app, its first answer does not count. A "no" to 1 sends you back to the
pictures, not to the polish. Fix what 3 names. Ask a second new judge if you must, never a third: by then
you are pleasing the judge.

## 4. Fix, then lock it in

A finding a test can hold becomes a test, proven to fail without the fix. A finding about words
becomes a rule in the app's text test. The rest goes in the app's `AGENTS.md` as one line with the
tester's words.

## 5. Go again with strangers

Repeat from step 2. **Stop when two blind rounds in a row have no "would quit" and nothing two testers
share.** If your tool has no blind helper, stop after two quiet rounds and say they were not blind. Five rounds without a quiet pair means the design is wrong, not the details: stop patching, and
rethink the part they keep tripping on.

A [`labs-first-draft`](../labs-first-draft/SKILL.md) toy needs one round, then the judge: skip steps 1
and 4. Its three pictures need no testers.

Then play it yourself once from an empty start, at both sizes, with Tiff's past complaints about this
app in front of you.

## 6. Tell Tiff

Short: rounds, how many were blind, what changed because of them, what is still open, before and after
pictures. Keep what you could not judge (real phone, sound, taste) separate.

When Tiff still catches something, add a row to the table above, in your words, and change the brief or
the people so that a tester would have caught it. That is the measure: **obvious problems found by Tiff, per build
shown.** It should be zero.

## Limits

- Testers are models. They are more patient than people and praise too easily, so trust complaints
  over compliments and count what they did (`log.txt` has the clock) over what they say.
- They do not hear sound or feel touch, and they see strips, not smooth motion.
- Three browsers at once is the ceiling on this Mac.
