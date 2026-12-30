# Stanza playback invariants

Canonical reference for transport, loop, and skip behavior in the song viewer. Policy code lives under `src/stanza/utils/`; orchestration in `src/stanza/hooks/useStanzaTransportLoop.ts` (extracted from `StanzaWorkspace.tsx`).

Related ADRs: [0003](../docs/adr/0003-stanza-multi-stem-playback.md) (stems), [0004](../docs/adr/0004-stanza-stem-web-audio-mixer.md) (Web Audio mix), [0008](../docs/adr/0008-stanza-section-marker-model-and-metronome-calibration.md) (sections + skip), [0009](../docs/adr/0009-stanza-drums-and-metronome-volume.md) (drums vs metronome time).

## Three clocks

| Clock                | Source                                                              | Used for                                                      |
| -------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------- |
| **Live transport**   | YouTube IFrame `getCurrentTime()` or `HTMLMediaElement.currentTime` | Loop RAF, metronome while playing (`getTime()`), skip advance |
| **`timeRef`**        | Mirrored from React + seek writes                                   | Metronome while paused, marker placement helpers              |
| **`playback` state** | `timeupdate` / YouTube poll (40ms merge epsilon)                    | Timeline paint                                                |

Display paint may clamp the playhead in **loop selection** mode (`stanzaPlayheadDisplayTime`); audible transport follows live DOM unless programmatically seeked.

## Loop modes

| Mode            | Window          | Wrap boundary                                           |
| --------------- | --------------- | ------------------------------------------------------- |
| `through`       | Full track      | None                                                    |
| `loopAll`       | `[0, duration]` | Playable end (`resolvePlayableWindowAnchors`)           |
| `loopSelection` | Selection span  | Playable end inside span (not marker tail when skipped) |

Wrap triggers (coalesced via `stanzaLoopWrapGuard`):

1. **RAF stall** — `decideStanzaLoopWrap` when transport stops advancing near the playable end (handles duration metadata drift).
2. **`onEnded` / YouTube `ENDED`** — `handleLoopAtMediaEnd` seeks to playable loop start and resumes.

Both paths share the same guard so duplicate seeks do not fire in the same turn.

### Metronome and drums at a wrap

The wrap is a seek, and the two scheduled layers must sound exactly one beat 1 per pass:

- **Stop short of the loop end.** `resolveStanzaAccompanimentLoopEnd` gives the loop end both
  layers read through `getLoopEnd`; neither schedules a hit at or past it. A beat exactly on the
  end belongs to the next section (or past the song), and the wrap plays it as beat 1.
- **Hold beat 1 until the clock is really playing.** While seeking, `currentTime` reads the target,
  frozen, for 90-400 ms. Then it creeps up to 43 ms, in one go or in several with stalls between
  them, waits for the music to catch up, and only from there keeps step. `MediaClockTiming`
  (`src/shared/audio/platform/clocks/mediaClockStep.ts`) reports `held` through all of that, and
  neither layer queues anything. It reports `resumed` once the clock is 60 ms past the landing. Only
  the distance can tell: a second creep can keep step for a whole frame, and taking it for playback
  put beat 1 32-40 ms early on CI.
- **Late, never early, never skipped.** The beat it landed on then sounds at once, up to 450 ms late;
  later beats are on time. Do not time it from a guess: on a slow machine no frame may run before the
  guess sounds, so nothing can correct it (CI: 58-92 ms early).

A looping song never reports a stop. At its end the element fires `pause`, then `ended`, and
`handleLocalMediaEnded` restarts it in the same turn with `isPlaying` left true. Reporting the stop
re-rendered the workspace twice as the next pass began: on a slow CI runner no frame ran for its
first 467 ms, and beat 1 was lost. `ended` from the element also outranks the stored playhead, which
can be 0.2 s old; trusting the playhead stopped 7 of 30 songs at their end (4x CPU throttle).

Both layers get the loop's start and end. If no frame ran until well into a pass, the start tells
them which beat 1 they owe, and it sounds at once, up to one beat late. If playback did stop, the
clock remembers where, so coming back further down the song is held too.

A forward jump, a plain Play and a hidden tab trust their reading. Measured on a Mac at 1x and 3x
CPU throttle, beat 1 is never early or missing: 60-79 ms late over 76 wraps on the production build,
60-119 ms over 36 on the dev server.

**Play on a beat.** Play re-renders the workspace, which on the dev server used to block the page
until 50 ms (1x CPU) or 370 ms (4x) into the music, and beat 1 was lost. So:

- The media `play` event cues both layers (`cueAccompaniment`). They tick from there, hold while the
  clock is frozen at the start, and play the beat it began on at the first motion. If the page blocks
  anyway, that beat sounds late rather than never.
- `isPlaying` is set in a transition, so React yields to those ticks. The render takes the running
  loops over; it must not reset them.
- The layers read the element (`readLiveTransportTime`), not `getTime`, which is a stored playhead
  until `isPlaying` renders.

Measured over 48 starts, both builds, 1x and 4x CPU throttle: both layers sound beat 1 every time,
41 ms early to 4 ms late.

**YouTube loads before it plays.** Play, and every seek while playing, puts the player in BUFFERING
for about 270 ms with its clock held still. The first reading after that is 0.1-0.2 s further on
(measured on the real player). So:

- Each report from the player makes both layers read its clock at once (`tickAccompaniment`). Waiting for
  the next frame made beat 1 as late as the page was slow to draw: 160 ms on a CI runner.
- Play asked for before the player exists (Space or K; the button is not shown yet) is kept, and sent when it is ready (`onYoutubePlayerReady`).
  Pause, or leaving the song, drops it.
- BUFFERING counts as playing (`isBuffering` in `LabsYouTubePlayer`). It cues both layers, which see
  the held clock and know which beat they owe. Taken for a stop, it lost beat 1 of every play and
  every loop pass.
- Beat 1 sounds at the first moving reading: about 0.1 s late on a first Play and 0.2 s on a section
  start or loop pass. Nothing earlier says the music has started. Later beats are on the grid.
- Both layers ask the player if it is loading (`isMediaLoading`) and hold the beat. A jump ahead needs
  that: its clock never runs backwards, and beat 1 sounded about 0.3 s before the music.
- Stems still wait for PLAYING, and the loop tick skips a loading player: a held clock is no position
  to wrap from.
- A video that has not played yet starts by itself on `seekTo`. `LabsYouTubePlayer` holds the position
  until something plays the video, in the app or inside the frame. It then reports that position until
  the player does: for up to 100 ms the player still says 0, and the beat at 0:00 would sound.

`e2e/helpers/fakeYouTubePlayer.ts` stands in for the player with these timings.

**Renders while playing.** No frame can queue a beat while the page renders, so a render that spans
the loop wrap makes beat 1 late by its own length. React's dev build makes about two renders a second
3-4 times slower: it records a stack for the first 10,000 elements of each second. So:

- State that moves with the beat lives in a leaf: the drum highlight is in `StanzaLiveDrums`. In
  `StanzaWorkspace` it rendered the whole page 8 times a second.
- The playing `timeupdate`, YouTube's playing reports and the loop wrap's playhead jump are transitions.
  A paused seek is urgent.
- The last `timeupdate` of a song has `paused` set, with `pause` and `ended` still to come. It is not
  a stop: `ended` decides.

Dev server, 4x CPU throttle, 20 wraps each: the worst beat 1 went from 340 ms late to 76 ms. On YouTube
at 6x, beat 1 was lost on every pass after the first; now it is there on all of them.

## Transposed playback (local files)

`AudioBufferSourceNode` cannot shift pitch without shifting speed: it plays at
`playbackRate * 2^(detune / 1200)`. A transposed song therefore plays through a time-stretch
worklet ([Signalsmith Stretch](https://www.npmjs.com/package/signalsmith-stretch), MIT, loaded on
first use), which takes speed and pitch separately. The element stays the transport clock, silent.

- `TransposeStretchFollower` (`src/shared/audio/transposeStretchFollower.ts`) reads the element every
  20 ms and keeps the worklet on it. Speed changes, seeks, stalls and loop wraps need no restart.
- `TransposeFollow` (`transposeFollow.ts`) holds the maths. It nudges the speed to close a small
  error, moves past 30 ms, and goes silent past 150 ms or while the element is not moving. It uses
  `MediaClockTiming`, so the music waits for the same proof of playback as the click.
- Loading the worklet on a first Play stops the audio clock for a moment, then it steps. So the
  follower takes its place only after both clocks have run at the same pace between two readings, and
  takes it again until something sounds. Before this, first plays under load began up to 65 ms off.
- The worklet plays decoded buffers, not live input. It reads ahead and cancels its own latency;
  live input would put the music a block (50-120 ms) behind the click.
- The worklet loads from the library's own file (`moduleUrl`, `stretchNode.ts`). Left to itself the
  library builds it from its functions' source text, which minifying breaks: silent in production,
  fine on the dev server. The app starts a real node before it silences the element, so a failure
  shows an error and the song plays on in its own key. Check changes here on a production build.
- Export renders through the same library (`renderTransposedOffline.ts`).

Measured for a minute at each of 1x, 0.75x and 0.5x with +/-2 and +/-5 semitones: at most 1.8 ms of
drift a minute. Measure again after changing any of this:

```bash
LABS_TRANSPOSE_DRIFT_SEC=60 npx playwright test e2e/smoke/stanza-transpose-tempo.spec.ts --workers=1
```

## Skipped sections

- **Manual seeks** (`userSeekUnified`) may land inside skipped sections; honored until the playhead leaves that section.
- **Forward playback / loop wraps** use `nextNonSkippedTimeForwardPlayback` and `resolvePlayableWindowAnchors`.
- If **no playable section** overlaps the loop window, skip advance returns `null` and transport **pauses once** (no infinite seek loop).

## Duration trust model (local files)

**Source of truth for “how long is this file?”** (highest wins):

1. **Decoded `AudioBuffer.duration`** — `useStanzaLocalDecodedDuration` (PCM length; ignores short HTML5 metadata).
2. **Probed fingerprint duration** — `size:duration` from import (`stanzaFingerprintDurationSec`).
3. **Live element** — `max(HTMLMediaElement.duration, seekable.end)`.
4. **Grown transport** — RAF may extend `durationRef` if the playhead runs past reported metadata.

**Marker / section layout duration is separate** — it may be longer than the local file (YouTube markers on a dual-source song) and must **not** drive loop/play-through end.

**Play-through premature `ended`:** Resume only with **evidence** (longer seekable/buffered, or known horizon from decode/fingerprint). No speculative nudges without evidence. Resume uses `playUnified` so transpose/stems restart.

**Non-advancing element (hard EOF):** A media element cannot seek past its own hard `duration`. When a Drive mp4's container end is shorter than the decoded horizon, resuming on the analyzed horizon alone re-clamps to `duration` and re-fires `ended` forever, hanging playback before the timeline end. `resolvePrematureMediaEndResume` takes `previousResumeTargetSec`; if the element ends again at the prior target with no element range past it, we stop at the element's authoritative end. An element that actually advanced (real VBR tail) or grew seekable/buffered still resumes. `useStanzaTransportLoop` clears the stored target only on genuine motion relative to it — the playhead moved past it (`> target + STANZA_PREMATURE_RESUME_STALL_WINDOW_SEC`), landed well before it, the media element changed (song swap), or playback paused. It must **not** clear while the playhead sits at/just below the target — that is the frozen-bug state itself, and clearing there lets the next `ended` resume again. Covered by `useStanzaTransportLoop.prematureEnd.test.ts` (two `ended` events with a tick between).

**Sticky duration:** Media `timeupdate` / `durationchange` / source-switch writers must use `resolveStickyTransportDurationSec` so short HTML5 metadata never shrinks a longer decoded/fingerprint horizon.

## Tests

| Layer       | Files                                                                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Policy      | `stanzaPlaybackLoop.test.ts`, `stanzaSkippedSections.test.ts`, `stanzaLoopWrapDecision.test.ts`, `stanzaLoopWrapGuard.test.ts`, `stanzaMediaDuration.test.ts` |
| Integration | `stanzaTransportLoop.integration.test.ts`, `useStanzaTransportLoop.test.ts`                                                                                   |
| E2e         | `e2e/smoke/stanza-loop-whole-song.spec.ts`, `e2e/smoke/stanza-playthrough-tail.spec.ts`                                                                       |

When changing wrap or skip semantics, update the integration tests first, then the hook.

## Agent checklist

1. Prefer extending **pure utils** + integration tests before editing `StanzaWorkspace.tsx`.
2. Loop wrap must use **playable anchors**, not raw marker span ends, when skips exist.
3. New wrap entry points must go through **`createStanzaLoopWrapGuard`** (or `useStanzaTransportLoop`).
4. Code that restarts the song by itself checks **`pauseAskedRef`** first. Pause can be pressed between a wrap and its restart, and an ended element sends no event for it. Guard: `stanza-practice-journey.spec.ts`.
5. Local pause paths must stop **transpose mirror / stem bus** (same as `pauseUnified`).
6. Shell / provider changes → run `npm run presubmit` and scoped e2e (`stanza-loop-whole-song` / `stanza-playthrough-tail` when touching transport).
7. Local duration trust: prefer decoded PCM / fingerprint over HTML5 metadata; never drive play-through end from marker layout duration.
