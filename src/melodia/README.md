# Melodia

Teaches one person to sight-sing: to sing a tune they have never heard, straight from the page. So far it has 5 lessons, up to sol and eighth notes. Meant for about 10 minutes a day, on a phone or a laptop.

Vocal Agility Trainer (`/agility/`) was folded in here in December 2026. Its page redirects.

## One tune

1. **Key.** Hear do, mi, sol, mi, do.
2. **Tap.** Tap the rhythm against a click.
3. **Imagine.** Follow the tune in silence.
4. **Sing.** Sing it with the click.
5. **Check.** See which notes were off, and hear the take.

No step is locked, except that Check needs a take.

## Decisions

- **New tunes, not repeats.** Singing the same tune again trains memory, not reading. Each lesson adds one thing and has 4 tunes.
- **The pitch line appears only after you sing.** Watching it live replaces listening. No study we found settles this, so it is a judgement.
- **Each note is judged against itself.** The first version accepted any note in the tune at any time, so one held note scored gold. `scoring/scoreTake.test.ts` keeps those takes as cases.
- **Any octave counts, and so does a slow device.** `scoreTake` finds the octave and the delay from the take, so there is no calibration step. The cost: someone who is late on every note by the same amount is not told.
- **The page shows the real key.** `placeTune` picks a key with 3 sharps or flats at most that fits the voice. What you read is what a piano plays, except that a low voice reads an octave up.
- **The key moves within a lesson.** In one key a learner memorises lines on the staff. `placeTune` steps through the keys that suit the voice about equally well.
- **Syllables hide from the third tune of a lesson until Check.** Reading the words is not reading the notes. A switch brings them back.
- **New buttons wait a third of a second.** They land under the finger that tapped the old ones, and a double tap on Next used to open the mic.
- **Unheard is not wrong.** A note the mic missed is marked `?`.

## Where things are

| Path                         | What                                                    |
| ---------------------------- | ------------------------------------------------------- |
| `curriculum/lessons.ts`      | The lessons, as syllables: `d4 r4 m2` is do, re, mi     |
| `curriculum/notation.ts`     | Reads that notation                                     |
| `placement.ts`               | Key and octave for a voice                              |
| `scoring/`                   | Judges a sung take, and taps                            |
| `lessonAudio.ts`             | The one AudioContext: clicks, piano, playback of a take |
| `components/staffDraw.ts`    | Draws every bar with VexFlow, wrapped to the width      |
| `LessonScreen.tsx`, `steps/` | One tune, step by step                                  |

## Adding a lesson

Write it in `lessons.ts` and add its rule to `lessons.test.ts`: what it adds, and that nothing else sneaks in. Tunes must be our own or out of copyright.

Progress lives in this browser only (`storage.ts`). Nothing sung leaves the device.
