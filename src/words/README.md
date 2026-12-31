# Words App Notes

**Agents:** [`AGENTS.md`](AGENTS.md) · shared UI: [`/ui/`](/ui/) · chrome contract: [`docs/CHROME_UI_CONTRACT.md`](../../docs/CHROME_UI_CONTRACT.md) · copy: [`docs/USER_COPY_STYLE.md`](../../docs/USER_COPY_STYLE.md)

## Chrome UI (reference app)

Words is the first app on the shared chrome contract — dropdown shadows, button hovers, and popover surfaces come from [`labsChrome.css`](../shared/styles/labsChrome.css) + `--labs-popover-*` / `--labs-control-*` tokens. Override **brand tint** on `.words-page` only; keep layout in `word-rhythm.css`.

## Major functionality

- Organizes a song into stacked sections (`Verse`, `Chorus`, `Bridge`) with unlimited section count.
- Converts section lyrics into darbuka-style notation and renders one merged VexFlow staff.
- Uses dictionary-first prosody with heuristic fallback for syllables and stress. The dictionary loads behind the app; see [Startup](#startup).
- Supports per-section and global rhythm/sound regeneration controls.
- Supports per-section chord progressions, per-section chord styles, and per-section template notation/bias.
- Chorus sections can link to previous chorus lyrics/template by default and optionally unlink.
- Chord input accepts both `I–V–vi–IV` and `C–G–Am–F` formats per section.
- Song key is global to the song and used across section progression parsing/randomization. **You set it explicitly** in the playback rail; editing section chords does not change it.
- Supports shareable URL state, while keeping the URL clean when still at defaults.

## Startup

The app paints first; four things arrive after it. The first three are big enough to slow each other down on a phone, so they take turns ([`useWordsDownloadQueue`](hooks/useWordsDownloadQueue.ts)): the score draws, then the dictionary comes, then the piano.

- **The pronunciation dictionary** (~260 KB). It holds each word's stress and no sounds, which is all a rhythm needs. A song that cannot be drawn without it asks for it at once. Until it lands the engine knows only the default song's words ([`defaultSongStress.ts`](utils/defaultSongStress.ts)), so a first visit draws its final score at once. A song with any other word has no rhythm yet (`useSongRhythmStatus`): the score area says so, Play and export are off, and the link saves the lyrics without a rhythm.
- **VexFlow** (~185 KB). [`LyricScore`](components/LyricScore.tsx) holds each score's exact height until it draws.
- **The piano samples** (~2 MB). Browsers keep audio off until a tap, so on a page opened from a link their turn passes and Play asks for them. A tap on the Labs page before this one counts, and then they download in turn.
- **The export panel**, when someone opens it.

If the dictionary or VexFlow fails, its import resolves to a message in place. A rejected import would make the shared crash guard reload the page in production, under someone who may be writing.

`goldenRhythms.json` pins the rhythm of sample lyrics. Links hold lyrics, not rhythms, so a change there rewrites people's songs. The dictionary file (`data/stressDictionary.txt`) is in git for the same reason. When `cmu-pronouncing-dictionary` changes, a test fails until you run `npm run generate:words-stress-dictionary`. Look at which words changed before you commit it.

## Rhythm styles

- **Natural** ([`naturalRhythm.ts`](utils/naturalRhythm.ts)) is the default for a new song. Strong syllables land on the beat, and light ones share it. Randomize varies it. It ignores the section's drum pattern, which still drives the backing beat.
- **Groove** ([`prosodyEngine.ts`](utils/prosodyEngine.ts)) fits the words to the section's drum pattern, shaped by the rules in Generation settings. Every song from before styles existed uses it.
- Natural reads only stress. On 2026-12-28 we also tried timing measured from 2.6 million recorded words (LibriSpeech). In a blind test of ten phrases the owner chose it 4 times, where 8 was the bar, so it was left out.

## Links

A song lives in its link, so a link that opens as another song is lost work. [`wordsLink.ts`](utils/wordsLink.ts) reads one, in every format Words has written; [`useWordsUrlState`](hooks/useWordsUrlState.ts) writes one.

| Param                  | Holds                                                              | Left out when                                                       |
| ---------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `song`                 | sections and key, as base64url JSON                                | it is the default song                                              |
| `numerals`             | `2`: a `VII` in `song` is major. Without it, `VII` opens as `vii°` | no section has a `VII`                                              |
| `pat64`                | a copy of the rhythm. Only a link with no song plays it            | it is the default song's own rhythm, or the dictionary has not come |
| `gs`                   | generation settings, as base64url JSON (three versions)            | default                                                             |
| `style`                | `natural` or `groove`                                              | see below                                                           |
| `time`, `bpm`          | meter, tempo                                                       | 4/4, 100                                                            |
| `met`, `af`            | metronome and auto-follow, `0` or `1`                              | on                                                                  |
| `dvol`, `csnd`, `cvol` | drum volume, chord sound, chord volume                             | 100, `piano`, 58                                                    |
| `ckey`                 | the key again                                                      | C                                                                   |
| `l`, `pat`             | the first section's lyrics, a plain rhythm. Read, not written      | always                                                              |

- **A link that holds anything but names no `style` is Groove.** It is from before styles existed, and Natural would rewrite its song. Only an empty address is Natural. So a Natural song always writes `style`, and a Groove one writes it only when the link would otherwise be empty.
- Any other param that is missing means the default, on Back as on a fresh load. Never "whatever is on screen".
- Only a person's change makes a history entry, and changes to the song less than 0.9 s apart share one, so a run of typing is one step Back. Tidying an older link, or adding a rhythm that has just arrived, rewrites the entry in place. A link that cannot be read is left as it came.

## Phone layout

At 760px and under (`WORDS_PHONE_MAX_WIDTH_PX`), ranked per [`RESPONSIVE_DESIGN.md`](../../docs/RESPONSIVE_DESIGN.md) § Rank first, then lay out:

- **Sticky bar, two rows** (one when the phone is held sideways). Play, Randomize, metronome and sound, then tempo, key and meter (`WordsSongStrip`). Each value opens its picker, which holds the steppers, ½× and 2×, and dice.
- **Section cards.** Type, chorus link, settings and loop stay. The rest is in ⋯ (`WordsSectionMoreMenu`). A locked section also shows its lock.
- **The Randomize menu runs a mode at once.** The desktop button names the mode that is set; the phone has no room to, so it keeps none. Generation settings opens from the same menu.
- A new desktop control needs a place here too. `layout-heuristics-words.spec.ts` checks the bar's height and that each folded tool still works.

## Generation settings UX

- The rhythm style comes first. In Natural the Groove rules are hidden, because they do nothing there; they come back as they were.
- Generation controls include inline info tooltips for quick guidance.
- `line-break empty-space bias` is enabled by default and biases short rests between dense lyric lines.
- `template influence` and motif/adventure settings can be combined for tighter or looser phrasing.

## Input/playback interactions

- A score shrinks until its widest measure fits its box, so 100% never cuts notes off on a phone. Zooming in from there scrolls sideways.
- Playback scrolls whichever of the card, its column or the page holds the overflow (`utils/scrollOwner.ts`). On a phone that is the page, under the sticky controls.
- Spacebar toggles play/stop (ignored while typing in form fields).
- BPM editing is lenient while typing; value clamps only on blur/enter.
- Time signature: **4/4**, **3/4** and **6/8**. Changing it by hand resets section templates to the first preset for the new meter and remaps incompatible chord styles. 3/4 has no presets, so it changes neither. New and imported sections start with the first preset of the song's meter. A link that holds a song keeps that song's own.
- **Undo / redo:** ⌘Z / Ctrl+Z (shared `LabsUndoProvider`). Covers section edits, the time signature, chord progressions (commit on blur), lyric import, chorus linking, and randomize-everything. Chord typing uses live preview without pushing undo until you leave the field. See **Help → Keyboard shortcuts** (⌘?).

## Chord playback

- Chords play on the sampled piano by default. [Startup](#startup) says when its samples download; the synth piano covers until they arrive, or for good if they fail. A link names the sound only when it is not the default.
- Playback and export parse chord symbols via shared `chordSymbolToTheoryChord()` — slash chords (`Bbmaj7/D`), `maj7`, `sus4`, etc.
- Per-section **chord style** menu filters by current time signature (`ChordStyleInput` + `timeSignature` prop).

## Shared Playback Integration

Words routes playback through the shared drums playback stack (audio lifecycle, scheduling, metronome callbacks), while keeping words-specific behavior in-app:

- lyric/section randomization and notation generation
- score highlighting and loop-back auto-scroll behavior
- section/global loop semantics

## Presubmit checklist

- `npm run lint`
- `npm run test -- src/words`
- `npm run test -- src/shared/music/chordSymbolToTheoryChord.test.ts`
- `npm run test -- src/shared/music/chordProgressionText.test.ts`
