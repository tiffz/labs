---
name: labs-first-draft
description: Turns an idea into a prototype Tiff likes at first play, with pictures before code. Use when Tiff has an idea for a game or app, pastes a product spec, or wants a new or nicer look.
---

<!-- AUTO-GENERATED from .agents/skills/labs-first-draft/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# First draft

**Put no code in this repo until Tiff says "keep going".** Work in `~/labs-drafts/<idea>/`, which outlives the conversation. Each draft is one HTML file with its styles, script and data inside and no outside requests, so any tool can show it.

For a small change to a screen that exists, use [`labs-ux-journey`](../labs-ux-journey/SKILL.md).

## 1. Post the card

Post it before any question, picture or code. Read [`docs/TASTE.md`](../../../docs/TASTE.md), the new-app test in [`docs/PRODUCT_VISION.md`](../../../docs/PRODUCT_VISION.md) and, for a game, [`references/game.md`](references/game.md). If the idea teaches, read primary sources too. If a joke or a clue rests on a fact, check that fact before you send.

| Line              | What goes in it                                                                       |
| ----------------- | ------------------------------------------------------------------------------------- |
| They asked for    | Tiff's words, copied exactly                                                          |
| At a glance it is | the genre or kind of tool, and the two things on screen that say so                   |
| You               | one verb                                                                              |
| In 30 seconds     | what you see, do and get back                                                         |
| Proof             | one input that must pass and one that must fail, such as a right note and a wrong one |
| Borrow            | two or three references, and the one thing to take from each                          |
| Not               | what it must not turn into                                                            |
| Later             | what you cut                                                                          |
| Home              | a new app, or part of which one, and why. If it replaces something, what gets lost    |
| I assumed         | what you decided instead of asking                                                    |

- A long spec is input, not a to-do list. Most of it goes under Later.
- **Ask nothing before the pictures. Decide, write it under "I assumed", and show them.** In a test on 18 past requests, agents asked 108 questions, and the answers would have corrected 2 of 36 drafts, both on the same point. Ask only when the request can mean two different things to build, or when it touches sign-in, spending, copyright or the loss of a feature ([`AGENTS.md`](../../../AGENTS.md) § Ask first).
- The card is the journey sketch that [`ux-journey-mandatory.mdc`](../../rules/ux-journey-mandatory.mdc) asks for.

## 2. Show three pictures

1. **Make three, apart.** Three helpers each get [the brief](references/brief.md) and a different layout to try: where you look from, what fills the screen, what you touch, how you move on. **A is the plainest reading of the request.** B and C are bold. New colours on one layout count as one picture. A and B also get the card and the taste page. C gets neither, and leaves this repo's files shut. In one test, three drafts together met 85% of Tiff's past wishes when one had not seen the page, and 81% when all three had. We found that afterwards, so treat it as a hint.
2. **Hold them to one screen and its first 30 seconds,** in half an hour. The usual answer is a mix, so little of any one draft survives. In a rehearsal, helpers without that limit took an hour each.
3. **Photograph each** at laptop and phone size:

   ```bash
   D="file://$HOME/labs-drafts/<idea>"
   npm run look -- "$D/a.html" "$D/b.html" "$D/c.html" --widths 390,1440 --out ~/labs-drafts/<idea>/shots
   ```

4. **Fix what blocks a press or hides words,** look once more, and stop. Polish waits for the pick.
5. **Let a critic throw out, never pick or polish.** A blind helper gets a folder with only the pictures in it (`mktemp -d`) and says what each one is. Then send it the card, not the taste page. Out goes any picture that reads as the wrong thing, repeats another, hides the main action below the first screen, or needs a paragraph to explain itself. Make a new one in its place. The critic names no winner: on past choices, agents' favourites did no better than chance. With the taste page, critics held back 57 of 64 finished screens, and a round of complaints and repairs made drafts slightly worse.
6. **Send A, B and C together**, one line each and no favourite marked, with the pages so Tiff can click around. They need no `labs-fresh-player`: strangers come in step 4. Ask one question: A, B, C, a mix, or none?

**A mix is the usual answer.** Make a second set that mixes what they liked and pushes it further.

**None?** Ask what is wrong, once, and make a new set. If that fails too, stop and talk. Do not build.

**It already has a look?** Then show today's version beside copies that each change one thing. Make a copy by adding CSS to the running page, not to the repo. Never a restyle, unless Tiff says in so many words that the old look should go.

## 3. Build the toy

Grow the chosen file into the smallest loop. The verb comes first: no score, menus, saving or settings until it is good to repeat, unless the request names them. Then run both proof inputs: one must pass, one must fail.

A page shown in the chat may not reach the microphone, MIDI or sound. If the toy needs them, Tiff opens the file itself: `open ~/labs-drafts/<idea>/toy.html`.

## 4. Strangers, then the judge

Run [`labs-fresh-player`](../labs-fresh-player/SKILL.md): one round of blind strangers, then its judge, who reads the request. Fix what they find, and send new strangers only if one would have quit. If the judge says it does not look like the request, go back to step 2: the picture is wrong, not the polish.

## 5. Ask one question

Send the page, a laptop and a phone picture, and one line on what is fake. Do not polish first. Ask: keep going, change one thing, or drop it?

## 6. Make it real

Only after "keep going". Move it into `src/<app>/` with [`labs-new-micro-app`](../labs-new-micro-app/SKILL.md) and ship it unlisted. Swap in shared controls, but keep the main one as Tiff approved it. Put toy and app side by side before you call it done.

Part of an existing app, or a new look for one? Build it there instead, with [`labs-ux-journey`](../labs-ux-journey/SKILL.md).

## 7. Write down the answer

Each yes and no goes in the app's `DESIGN.md` decision table, with the date, in your words and never theirs: this repo is public. When a second app gets the same answer, it goes on the taste page.

Dropped? Add one line to [`TECH_DEBT_ROADMAP.md`](../../../docs/TECH_DEBT_ROADMAP.md) § Consciously skipped, with what would reopen it.

When Tiff corrects the same thing twice, find the step that should have caught it and change a line there. Do not add one.

## In each tool

|                      | Claude Code                     | Antigravity            |
| -------------------- | ------------------------------- | ---------------------- |
| Start a helper       | `Agent`                         | `invoke_subagent`      |
| Start a blind critic | type `Explore`                  | type `browser`         |
| Show a picture       | send the PNG                    | save it as an artifact |
| Show a page to click | private artifact                | `.html` artifact       |
| Ask with choices     | `AskUserQuestion`, four at most | `ask_question`         |

No helpers? Make A and B yourself, one at a time. Give C and the critic a new conversation each, opened outside this repo. A helper that cannot open pictures can open the pages in its browser.
