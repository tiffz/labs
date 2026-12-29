# Critical user journeys — Words

Durable workflows for manual checks and performance budgets.  
Index: [`docs/CRITICAL_USER_JOURNEYS.md`](../../docs/CRITICAL_USER_JOURNEYS.md).

---

## CUJ-001: Build a song with sections

**Primary goal:** Add verse/chorus sections and hear playback.  
**Persona:** Songwriter sketching lyric + chord ideas.

### Steps

1. Open `/words/`.
2. Click **verse** to add a section.
3. Enter lyrics in the section card.
4. Click **Play** on the playback rail.

### Performance budgets

| Step              | Metric                                                                    | Budget   | Verification                                   |
| ----------------- | ------------------------------------------------------------------------- | -------- | ---------------------------------------------- |
| Add verse section | click → card visible                                                      | ≤ 400 ms | `e2e/smoke/words-practice-interaction.spec.ts` |
| Lyrics → playback | typed words reach the score; drums play the strokes it shows, on the grid | —        | `e2e/smoke/words-lyrics-playback.spec.ts`      |
| Play              | full score redraws while playing                                          | 0        | `e2e/smoke/words-score-redraw.spec.ts`         |
| Turn the phone    | the score re-fits, and the note, beat and chord stay lit                  | —        | `e2e/smoke/words-score-redraw.spec.ts`         |
| Layout            | no horizontal overflow                                                    | —        | `e2e/smoke/layout-heuristics-words.spec.ts`    |

### Automation

| Type        | Artifact                                       |
| ----------- | ---------------------------------------------- |
| Interaction | `e2e/smoke/words-practice-interaction.spec.ts` |
| Output      | `e2e/smoke/words-lyrics-playback.spec.ts`      |
| Redraws     | `e2e/smoke/words-score-redraw.spec.ts`         |
| Layout      | `e2e/smoke/layout-heuristics-words.spec.ts`    |
| Playback UI | `e2e/playback-ui-regressions.spec.ts`          |

---

## CUJ-002: Open a song on a slow connection

**Primary goal:** Read and edit the lyrics before everything has downloaded.  
**Persona:** Someone opening a shared song on a phone.

### Steps

1. Open a shared `/words/?song=…` link. The lyrics show first.
2. The score area says `Loading pronunciations…`. Play and export are off.
3. The score draws once, with its final rhythm. The link does not change.
4. If the download fails, the score area says so and offers **try again**.

### Performance budgets

| Step        | Metric                                                        | Budget | Verification                                                                |
| ----------- | ------------------------------------------------------------- | ------ | --------------------------------------------------------------------------- |
| Open        | first paint, 390px, 150 ms latency, 200 KB/s, 4x CPU slowdown | ≤ 4 s  | by hand; `check:page-load` and the bundle size gate watch what it downloads |
| Score draws | the rhythm equals the one Words has always given the lyrics   | —      | `src/words/utils/prosodyDictionary.test.ts`                                 |
| Download    | the score, then the dictionary, then the piano                | —      | `e2e/smoke/words-dictionary-wait.spec.ts`                                   |
| Wait, fail  | no guessed score, no rhythm saved to the link                 | —      | `e2e/smoke/words-dictionary-wait.spec.ts`                                   |
