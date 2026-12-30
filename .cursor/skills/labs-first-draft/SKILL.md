---
name: labs-first-draft
description: Turns an idea into a prototype Tiff likes at first play, with pictures before code. Use when Tiff has an idea for a game or app, pastes a product spec, or wants a new or nicer look.
---

<!-- AUTO-GENERATED from .agents/skills/labs-first-draft/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# First draft

**Put no code in this repo until Tiff says "keep going".** Work in `~/labs-drafts/<idea>/`, which outlives the conversation. Each draft is one HTML file with its styles, script and data inside and no outside requests, so any tool can show it.

For a small change to a screen that exists, use [`labs-ux-journey`](../labs-ux-journey/SKILL.md).

## 1. Post the card

Post it before any question, picture or code. Read [`docs/TASTE.md`](../../../docs/TASTE.md), the new-app test in [`docs/PRODUCT_VISION.md`](../../../docs/PRODUCT_VISION.md) and, for a game, [`references/game.md`](references/game.md). If the idea teaches or states facts, read primary sources too.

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
- Ask only what would change the pictures and is not in the request, the repo or the taste page. At most three questions, in one message, with choices and your default marked. No answer? Go on with your defaults.
- The card is the journey sketch that [`ux-journey-mandatory.mdc`](../../rules/ux-journey-mandatory.mdc) asks for.

## 2. Show three pictures

1. **Make three, apart.** Three helpers each get the card, the taste page and a different layout to try: where you look from, what fills the screen, what you touch, how you move on. **A is the plainest reading of the request.** B and C are bold. New colours on one layout count as one picture.
2. **Use real words and data.** Fake the machinery, never the content.
3. **Photograph each** at laptop and phone size:

   ```bash
   D="file://$HOME/labs-drafts/<idea>"
   node scripts/with-gate-lock.mjs npm run mobile:ladder -- $D/a.html $D/b.html $D/c.html --widths 390,1440 --out ~/labs-drafts/<idea>/shots
   ```

4. **Let a critic throw out, never pick.** A blind helper sees only the pictures and says what each one is. Then send it the card and the taste page. Out goes any picture that reads as the wrong thing, repeats another, goes against the taste page, hides the main action below the first screen, or needs a paragraph to explain itself. Make a new one in its place. The critic names no winner: on past choices, agents' favourites did no better than chance.
5. **Send A, B and C together**, one line each and no favourite marked, with the pages so Tiff can click around. Ask one question: A, B, C, a mix, or none?

**A mix is the usual answer.** Make a second set that mixes what they liked and pushes it further.

**None?** Ask what is wrong, once, and make a new set. If that fails too, stop and talk. Do not build.

**It already has a look?** Then show today's version beside copies that each change one thing. Make a copy by adding CSS to the running page, not to the repo. Never a restyle, unless Tiff says in so many words that the old look should go.

## 3. Build the toy

Grow the chosen file into the smallest loop. The verb comes first: no score, menus, saving or settings until it is good to repeat. Then run both proof inputs: one must pass, one must fail.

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
| Start a blind one    | type `Explore`                  | type `browser`         |
| Show a picture       | send the PNG                    | save it as an artifact |
| Show a page to click | private artifact                | `.html` artifact       |
| Ask with choices     | `AskUserQuestion`, four at most | `ask_question`         |

No helpers? Make the three yourself, one at a time, from the card alone, and use a new conversation for the critic. A helper that cannot open pictures can open the pages in its browser.
