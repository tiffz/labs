import { loadClickSample, playClickSampleAt, type LoadedClickSample } from '../shared/audio/clickService';
import { CLICK_SAMPLE_URL } from '../shared/audio/drumSampleUrls';
import { midiToFrequency } from '../shared/music/scoreTypes';
import { PianoSynthesizer } from '../shared/playback/instruments/pianoSynth';
import type { Placement, Tune } from './types';

/** Long enough for the first sound to be scheduled, short enough to feel instant. */
const LEAD_SEC = 0.12;
/** A blocked browser leaves `resume()` waiting for ever, so stop waiting and say so. */
const RESUME_TIMEOUT_MS = 1500;
/** On a stalled connection, a plain tick now beats the usual click later. */
const CLICK_TIMEOUT_MS = 2000;
const HOME_NOTES = [0, 4, 7, 4, 0];
const HOME_NOTE_SEC = 0.6;

/** The browser would not play sound. A tap usually fixes it. */
export class SoundBlockedError extends Error {}

/** A short tick, for when the click sample does not arrive. A run must never be silent. */
function plainTick(ctx: AudioContext): LoadedClickSample {
  const length = Math.round(ctx.sampleRate * 0.04);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = 0.6 * Math.sin((2 * Math.PI * 1000 * i) / ctx.sampleRate) * Math.exp(-i / (length / 6));
  }
  return { buffer };
}

/** One pass through a tune, after a bar of clicks. Time comes from the audio clock only. */
export interface Run {
  /** Seconds from the first beat of the tune. Negative while counting in. */
  position: () => number;
}

export interface Take {
  blob: Blob;
  /** Where the tune's first beat falls in the recording. */
  tuneStartSec: number;
}

/**
 * The app's only AudioContext. A phrase is short and fully known, so every click and note is placed
 * on the audio clock before the phrase starts. Nothing plays from a timer.
 */
export class LessonAudio {
  private ctx: AudioContext | null = null;
  private piano: PianoSynthesizer | null = null;
  private click: LoadedClickSample | null = null;
  private playing: AudioScheduledSourceNode[] = [];
  /** Goes up on every start and stop, so a slow start that was cancelled stays silent. */
  private turn = 0;

  /**
   * Call from a tap. Returns `null` when something newer started meanwhile, which is not a fault, and
   * throws `SoundBlockedError` when the browser refuses sound. Every method below does the same.
   */
  private async begin(): Promise<{ ctx: AudioContext; turn: number } | null> {
    this.stop();
    const turn = this.turn;
    const ctx = (this.ctx ??= new AudioContext());
    if (ctx.state !== 'running') {
      await Promise.race([
        ctx.resume().catch(() => undefined),
        new Promise((resolve) => window.setTimeout(resolve, RESUME_TIMEOUT_MS)),
      ]);
    }
    if (turn !== this.turn) return null;
    if (ctx.state !== 'running') throw new SoundBlockedError();
    this.piano = new PianoSynthesizer(ctx);
    this.piano.connect(ctx.destination);
    return { ctx, turn };
  }

  private note(midi: number, startTime: number, duration: number, velocity = 0.8): void {
    this.piano?.playNote({ frequency: midiToFrequency(midi), startTime, duration, velocity });
  }

  private notes(tune: Tune, placement: Placement, at: number, velocity?: number): number {
    const beatSec = 60 / tune.bpm;
    for (const { fromDo, startBeat, beats } of tune.notes) {
      if (fromDo !== null) this.note(placement.doMidi + fromDo, at + startBeat * beatSec, beats * beatSec, velocity);
    }
    return tune.totalBeats * beatSec;
  }

  /** Do, mi, sol, mi, do. Returns how long it lasts. */
  async playKey(placement: Placement): Promise<number | null> {
    const begun = await this.begin();
    if (!begun || begun.turn !== this.turn) return null;
    const { ctx } = begun;
    const at = ctx.currentTime + LEAD_SEC;
    HOME_NOTES.forEach((step, i) =>
      this.note(placement.doMidi + step, at + i * HOME_NOTE_SEC, HOME_NOTE_SEC * (i === 4 ? 2 : 1))
    );
    return LEAD_SEC + HOME_NOTE_SEC * (HOME_NOTES.length + 1);
  }

  async playTune(tune: Tune, placement: Placement): Promise<number | null> {
    const begun = await this.begin();
    if (!begun || begun.turn !== this.turn) return null;
    const { ctx } = begun;
    return LEAD_SEC + this.notes(tune, placement, ctx.currentTime + LEAD_SEC);
  }

  /** Counts in one bar, then clicks through the tune. */
  async startRun(tune: Tune): Promise<Run | null> {
    const begun = await this.begin();
    if (!begun || begun.turn !== this.turn) return null;
    const { ctx, turn } = begun;
    this.click ??= await Promise.race([
      loadClickSample(ctx, CLICK_SAMPLE_URL),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), CLICK_TIMEOUT_MS)),
    ]);
    if (turn !== this.turn) return null;
    const click = this.click ?? plainTick(ctx);
    const beatSec = 60 / tune.bpm;
    const countIn = ctx.currentTime + LEAD_SEC;
    const start = countIn + tune.beatsPerBar * beatSec;
    for (let beat = -tune.beatsPerBar; beat < tune.totalBeats; beat += 1) {
      const downbeat = beat % tune.beatsPerBar === 0;
      this.playing.push(
        playClickSampleAt(ctx, click, start + beat * beatSec, downbeat ? 0.7 : 0.4, downbeat ? 1.25 : 1)
      );
    }
    return { position: () => ctx.currentTime - start };
  }

  /** The recording, with a quiet piano under it. `lagSec` slides the piano to meet the voice. */
  async playTake(take: Take, tune: Tune, placement: Placement, lagSec: number): Promise<number | null> {
    const begun = await this.begin();
    if (!begun || begun.turn !== this.turn) return null;
    const { ctx, turn } = begun;
    const voice = await ctx.decodeAudioData(await take.blob.arrayBuffer());
    if (turn !== this.turn) return null;
    const source = ctx.createBufferSource();
    source.buffer = voice;
    source.connect(ctx.destination);
    const at = ctx.currentTime + LEAD_SEC;
    source.start(at, Math.min(voice.duration, Math.max(0, take.tuneStartSec + lagSec)));
    this.playing.push(source);
    return LEAD_SEC + this.notes(tune, placement, at, 0.3);
  }

  stop(): void {
    this.turn += 1;
    for (const source of this.playing) {
      try {
        source.stop();
      } catch {
        /* It had not started, or had already ended. */
      }
    }
    this.playing = [];
    this.piano?.dispose();
    this.piano = null;
  }

  close(): void {
    this.stop();
    void this.ctx?.close();
    this.ctx = null;
  }
}
