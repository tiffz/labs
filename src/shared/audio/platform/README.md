# Shared audio platform

Unified clocks, look-ahead scheduling, mix bus, drum players, and metronome UI for Labs music apps.

**Agent entry:** [`docs/SHARED_AUDIO_PLATFORM.md`](../../../../docs/SHARED_AUDIO_PLATFORM.md) · ADR [0021](../../../../docs/adr/0021-shared-audio-platform.md)

## Layout

| Directory     | Purpose                                                |
| ------------- | ------------------------------------------------------ |
| `clocks/`     | `MediaTimelineClock` and its timing helpers (Stanza)   |
| `scheduling/` | `LookAheadAudioScheduler`, `scheduleDrumPatternWindow` |
| `mix/`        | `LabsAudioMixBus`, `useAudioMixBus`                    |
| `players/`    | `createDrumAudioPlayer` factory                        |
| `metronome/`  | Preferences and split control UI                       |
| `hooks/`      | Media-timeline metronome + drum schedulers             |

## Rules

1. **Grid-aligned audio** → look-ahead on `AudioContext.currentTime` via `PreciseScheduler` / `LookAheadAudioScheduler`.
2. **Never** fire samples on React state beat crossings (`playClickSampleAt(ctx, sample, ctx.currentTime)`).
3. **Slave clocks** (Stanza media, score transport, rhythm loop) project beat times onto the Web Audio timeline.
4. **Mix** — bind app sliders to `useAudioMixBus`; do not duplicate gain math.
5. Register app patterns in `audioPatternRegistry.ts`; guardrails in `audioPatternRegistry.test.ts`.

## Imports

Import from the folder or file you need, such as `platform/metronome` or `platform/scheduling`. There is
no top-level barrel.
