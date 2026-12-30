# Cat Clicker: how it sounds

For the story's own lines this page wins over [`docs/USER_COPY_STYLE.md`](../../../docs/USER_COPY_STYLE.md), which asks for the opposite: capitals, numerals and "you". Buttons, errors and settings still follow that guide.

**Say one thing you could see, hear or touch. Then stop.** The player does the rest. Never explain the joke. Funny first, then tender.

## Which voice, where

| Where               | How it sounds                                                                  | From the game                          |
| ------------------- | ------------------------------------------------------------------------------ | -------------------------------------- |
| Story line          | Lower case, a full stop, six words or fewer. Up to nine if it is two sentences | "five bowls. one cat."                 |
| Comment on the form | In brackets, up to four words, something left on the paper                     | "(slept on)"                           |
| The form            | A real office form                                                             | "Performance review: you"              |
| Goal                | Says exactly what to do, with the number                                       | "Pet its cheeks 40 times"              |
| Shop                | One dry fragment                                                               | "Never late."                          |
| Job title           | A real title, gone slightly wrong                                              | "VP of Tape"                           |
| Interview rejection | What the interviewer noticed                                                   | "You asked for the cat's birthday off" |
| Milestone           | One to three words                                                             | "Sat Near"                             |

## Rules for a story line

1. Lower case. End with a full stop. No "!" or "?".
2. Numbers are words: "five", "forty". The one digit is "line 1", a box on the form.
3. "the cat", "it" or "somebody". No name, no "he" or "she".
4. "you" does nothing. The only exceptions are "you have a cat." and "you got the job." "your" is fine.
5. Present tense for now, past for what you find later: "the critic cried."
6. Say what the cat did, never what it thinks, wants or means. No "probably", "maybe" or "because".
7. A line that says the cat did something waits until it has: `has(...)`, `did(...)` or `pets(...)`.
8. If the line is about what you are watching, the drawing must show it. Warm, soft and a purr are fine: your hand would feel them.
9. The best shape is a plain fact, then a quieter one that turns it.

## Which kind to write

| Kind                | In `story/script.ts` | Shown                                           | It must                                       |
| ------------------- | -------------------- | ----------------------------------------------- | --------------------------------------------- |
| A point in the game | `BEATS`              | Once: a job level, a purchase, a pile of treats | Never say the cat did something               |
| The cat did it      | `SWEET`              | Once, at that moment                            | Be something you can see or feel right then   |
| Small and repeating | `AMBIENT`            | At least 45 seconds apart                       | Survive a tenth reading, so no punchline      |
| Left on the form    | `COMMENTS`           | One a review, then round again                  | Sound like something the cat did to the paper |

## Good

| Line                                                            | Why it works                                   |
| --------------------------------------------------------------- | ---------------------------------------------- |
| "five bowls. one cat."                                          | Two facts. You do the sum                      |
| "there is cake. it has tape on it."                             | The second fact spoils the first               |
| "the bed is warm. nobody is in it." Later: "somebody is in it." | A wait you can see end. Leave alone            |
| "a corner office. no boxes in it."                              | Misses something without saying so             |
| "it was a semicolon."                                           | The whole story is left out                    |
| "the sock was under the bed."                                   | Answers a line from two promotions ago         |
| "that was your spot."                                           | The cat is on the couch. The line is about you |
| "the cat was waiting for you."                                  | Said only after it did. Leave alone            |
| "crunch."                                                       | One sound, as it happens                       |

## Bad, and why

| Line                                                          | What is wrong                                   |
| ------------------------------------------------------------- | ----------------------------------------------- |
| "probably hungry."                                            | Reads as the game telling you a fact            |
| "you buy a lint roller."                                      | The player bought nothing                       |
| "the cat allows it."                                          | A verdict. A pet gets what your hand would feel |
| A review from your job                                        | Only the cat reviews you                        |
| "Executive level achieved! Your cat demands a corner office." | The cat has no job, and it shouts               |
| "Use your paws to write code and catch bugs."                 | You are the human                               |
| "Share 6 nice moments"                                        | Nobody can tell what to do                      |

## Said, but not drawn

Draw it, or change the line. Do not add to this list.

- "whiskers twitch." and "Next to the whiskers." The cat has none.
- "a slow blink." It blinks only when it is drowsy.
- "a wiggle." and "the eyes go wide." Nothing on the cat changes at a leap but, sometimes, an ear.
- "tail up." The tail only swings.
- "the cat prefers the box it came in." and "the cat has seen things." Both come with the purchase of a thing you cannot see.

## Worn out, and empty

- **Rest these:** hair, treats, whiskers, warm, "there is", "everything smells like", "forty".
- **Later promotions are the gap.** 43 of 71 job levels say nothing, and testers noticed that the jokes stop. Scientist, astronaut and entrepreneur have two each.
- **Never got the voice:** the merit upgrades, "+15% room", and the milestone intro.

## Writing new ones

Read `story/script.ts` from top to bottom first. Pick the kind of line. Open the game and watch the moment. Write ten, cut seven, and show Tiff the three with the moment each one belongs to. A new joke is theirs to approve.
