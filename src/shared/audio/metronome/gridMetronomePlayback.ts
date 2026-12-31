import { CLICK_SAMPLE_URL } from '../drumSampleUrls';
import { QueuedSounds } from '../queuedSounds';
import {
  loadClickSample,
  playClickSampleAt,
  type LoadedClickSample,
} from '../clickService';
import { ensureAudioContextRunning } from '../../playback/audioContextLifecycle';
import type { TimeSignature } from '../../rhythm/types';
import {
  getDefaultBeatGrouping,
  isCompoundTimeSignature,
} from '../../rhythm/timeSignatureUtils';
import { createBrightClicks } from './brightClick';
import { buildSubdivisionGrid, type SubdivGridEntry } from './gridBuilder';
import { MEDIA_HIT_LATE_SEC, MediaHitQueue } from '../platform/clocks/mediaHitQueue';
import {
  mediaClockLandingLateBudgetSec,
  type MediaClockObserveOptions,
} from '../platform/clocks/mediaClockStep';
import {
  resolveRhythmMetronomeClick,
  resolveRhythmMetronomeDrum,
  resolveRhythmMetronomeVoice,
  type RhythmMetronomeClickPrefs,
} from './rhythmMetronomeClick';
import {
  loadMetronomeDrumSamples,
  playMetronomeDrumSampleAt,
  type MetronomeDrumSound,
} from './metronomeDrumSamples';
import {
  eighthBaseSlotsPerEighth,
  slotsPerBeat,
  VOICE_SUBDIV_MIN_DUR,
  type SubdivisionLevel,
  type VoiceMode,
} from './types';
import { scheduleVoiceSampleOnContext } from './scheduleVoiceSample';
import { VoicePackLoader } from './voicePackLoader';
import type {
  MetronomeVisualDot,
  MetronomeDotTier,
} from './metronomeVisualDots';

export function gridSubdivDurationSec(
  bpm: number,
  timeSignature: TimeSignature,
  subdivisionLevel: SubdivisionLevel
): number {
  const secsPerQuarter = 60 / bpm;

  if (timeSignature.denominator === 8) {
    const secsPerEighth = secsPerQuarter / 2;
    return secsPerEighth / eighthBaseSlotsPerEighth(subdivisionLevel);
  }

  if (subdivisionLevel === 'swing8') {
    return secsPerQuarter / 3;
  }

  return secsPerQuarter / slotsPerBeat(subdivisionLevel);
}

export type GridMetronomePlaybackPrefs = RhythmMetronomeClickPrefs & {
  subdivisionLevel: SubdivisionLevel;
  voiceMode: VoiceMode;
};

function tierForEntry(entry: SubdivGridEntry): MetronomeDotTier {
  if (entry.subdivision === 'accent') return 'downbeat';
  if (entry.subdivision === 'quarter') return 'beat';
  return 'subdivision';
}

function dotFromGridEntry(
  entry: SubdivGridEntry,
  slotInMeasure: number
): MetronomeVisualDot {
  return {
    positionInSixteenths: slotInMeasure,
    tier: tierForEntry(entry),
    subdivision: entry.subdivision,
    sampleId: entry.sampleId,
    silent: entry.silent,
  };
}

function buildGrid(
  timeSignature: TimeSignature,
  prefs: GridMetronomePlaybackPrefs
): SubdivGridEntry[] {
  return buildSubdivisionGrid({
    timeSignature,
    grouping: getDefaultBeatGrouping(timeSignature),
    voiceMode: prefs.voiceMode,
    subdivisionLevel: prefs.subdivisionLevel,
    compound: isCompoundTimeSignature(timeSignature),
  });
}

/** What the player says about its clock; see `MediaClockObserveOptions`. */
export type MediaPollOptions = MediaClockObserveOptions & {
  /** Where the song stops, when the player knows. */
  songEndSec?: number;
  /**
   * `ctx.currentTime` when `timelineSec` was worked out from it. The clock can move between two
   * reads in one task (measured: 5.3 ms), which shifts every click by that much.
   */
  audioTime?: number;
  /** Timeline seconds per audio-clock second (`playbackRate`). Omitted or invalid means 1. */
  rate?: number;
};

/** How clicks sound. Omitted means `click.mp3`, with beat 1 accented. */
export type GridClickStyle = {
  /** Synthesized clicks that carry over a finished song; see `brightClick.ts`. */
  bright: boolean;
  /** False while beat 1 is unknown: every beat then sounds the same. */
  accentBeatOne: boolean;
};

/** Default click gain is 0.5; this puts a bright beat 1 at 0.7, the most that leaves headroom. */
const BRIGHT_CLICK_GAIN = 1.4;

export class GridMetronomeScheduler {
  private clickStyle: GridClickStyle = { bright: false, accentBeatOne: true };
  private brightClicks: ReturnType<typeof createBrightClicks> | null = null;
  private voicePack = new VoicePackLoader();
  private voiceLoaded = false;
  private clickSample: LoadedClickSample | null = null;
  private clickLoading: Promise<LoadedClickSample | null> | null = null;
  private drumSamples = new Map<MetronomeDrumSound, AudioBuffer>();
  private drumLoading: Promise<Map<MetronomeDrumSound, AudioBuffer>> | null =
    null;
  private grid: SubdivGridEntry[] = [];
  private slotsPerMeasure = 1;
  private slotDurationSec = 0.5;
  /** A quarter note in timeline seconds, as the drum layer counts beats. */
  private beatSec = 0.5;
  private anchorSec = 0;
  private configuredKey = '';
  private pollInFlight = false;
  /** Sounds scheduled on the context, so the ones still in the future can be called off. */
  private readonly pending = new QueuedSounds();
  /** What the queued sounds were made from; their level is fixed once queued. */
  private queuedPrefs: GridMetronomePlaybackPrefs | null = null;
  private queuedVolume = 0;
  /** What to queue next, by the same rules as the drums. */
  private readonly queue = new MediaHitQueue();

  configure(
    bpm: number,
    timeSignature: TimeSignature,
    prefs: GridMetronomePlaybackPrefs,
    anchorSec = 0
  ): void {
    const grid = buildGrid(timeSignature, prefs);
    const slotsPerMeasure = Math.max(1, grid.length);
    const slotDurationSec = gridSubdivDurationSec(
      bpm,
      timeSignature,
      prefs.subdivisionLevel
    );
    const configuredKey = JSON.stringify({
      bpm,
      timeSignature,
      subdivisionLevel: prefs.subdivisionLevel,
      voiceMode: prefs.voiceMode,
      anchorSec,
      slotsPerMeasure,
      slotDurationSec,
    });

    if (configuredKey !== this.configuredKey) {
      this.configuredKey = configuredKey;
      // Clicks queued on the old grid must not sound on the new one.
      this.pending.cancel();
      this.queue.replace();
    }

    this.grid = grid;
    this.slotsPerMeasure = slotsPerMeasure;
    this.slotDurationSec = slotDurationSec;
    this.beatSec = 60 / bpm;
    this.anchorSec = anchorSec;
  }

  setClickStyle(style: GridClickStyle): void {
    this.clickStyle = style;
  }

  reset(): void {
    this.queue.reset();
    this.pending.cancel();
  }

  /** Muting or turning down a sound reaches the ones already queued: call them off and queue again. */
  private requeueOnChange(
    prefs: GridMetronomePlaybackPrefs,
    volume: number
  ): void {
    if (this.queuedPrefs === prefs && this.queuedVolume === volume) return;
    this.queuedPrefs = prefs;
    this.queuedVolume = volume;
    this.queue.replace();
  }

  private async ensureAudio(
    ctx: AudioContext,
    prefs: GridMetronomePlaybackPrefs
  ): Promise<void> {
    await ensureAudioContextRunning(ctx);
    await this.warm(ctx, prefs);
  }

  /**
   * Load the samples `prefs` needs, without resuming `ctx` (decoding works on a suspended
   * context). Call it before playback starts: a first poll that has to load them first loses the
   * race with beat 1, which then plays late or not at all.
   */
  /** True once every sample `prefs` needs is decoded, so playback can start at once. */
  isWarm(prefs: GridMetronomePlaybackPrefs): boolean {
    return (
      (this.clickStyle.bright
        ? this.brightClicks !== null
        : this.clickSample !== null) &&
      (!prefs.sourceEnabled.voice || this.voiceLoaded) &&
      (!prefs.sourceEnabled.drum || this.drumSamples.size > 0)
    );
  }

  async warm(
    ctx: AudioContext,
    prefs: GridMetronomePlaybackPrefs
  ): Promise<void> {
    if (prefs.sourceEnabled.voice && !this.voiceLoaded) {
      await this.voicePack.load(ctx);
      this.voiceLoaded = true;
    }
    if (this.clickStyle.bright) {
      this.brightClicks ??= createBrightClicks(ctx);
    } else if (!this.clickSample) {
      if (!this.clickLoading) {
        this.clickLoading = loadClickSample(ctx, CLICK_SAMPLE_URL).then((s) => {
          this.clickSample = s;
          if (!s) this.clickLoading = null; // Offline, say: the next beat tries again.
          return s;
        });
      }
      await this.clickLoading;
    }
    if (prefs.sourceEnabled.drum && this.drumSamples.size === 0) {
      if (!this.drumLoading) {
        this.drumLoading = loadMetronomeDrumSamples(ctx).then((samples) => {
          this.drumSamples = samples;
          if (samples.size === 0) this.drumLoading = null;
          return samples;
        });
      }
      await this.drumLoading;
    }
  }

  /**
   * Schedule clicks/voice for grid slots up to `timelineSec + lookAheadSec`; `MediaHitQueue` picks
   * them. The look-ahead must outlast the gap between polls: a hidden tab polls about once a second.
   */
  async pollTimeline(
    ctx: AudioContext,
    timelineSec: number,
    prefs: GridMetronomePlaybackPrefs,
    legacyMetVolume: number,
    audioLeadSec: number,
    lookAheadSec = 0,
    { audioTime: givenAudioTime, rate: givenRate, ...observe }: MediaPollOptions = {}
  ): Promise<void> {
    if (this.pollInFlight) return;
    if (this.slotsPerMeasure <= 0 || this.slotDurationSec <= 0) return;

    this.pollInFlight = true;
    // The audio time that goes with `timelineSec`. Read it now: the first poll awaits sample loads
    // below, and reading `ctx.currentTime` after that wait shifted every click of the poll late by
    // the load time.
    const audioTime = givenAudioTime ?? ctx.currentTime;
    // Timeline seconds per audio-clock second: at 0.5x a second of song takes two of audio clock.
    const rate =
      givenRate != null && Number.isFinite(givenRate) && givenRate > 0
        ? givenRate
        : 1;
    try {
      this.requeueOnChange(prefs, legacyMetVolume);
      const { anchorSec, beatSec, slotDurationSec } = this;
      const { stale, owed, due } = this.queue.next(
        { mediaTime: timelineSec, audioTime, rate },
        { anchorSec, beatSec },
        { ...observe, lookAheadSec }
      );
      if (stale) this.pending.cancel();

      const slots: { slot: number; lateSec: number }[] = [];
      const slotAt = (songSec: number) =>
        Math.max(0, Math.ceil((songSec - anchorSec) / slotDurationSec));
      if (owed) {
        const lateSec = mediaClockLandingLateBudgetSec(beatSec / rate);
        for (let slot = slotAt(owed.from); slot < slotAt(owed.to); slot++)
          slots.push({ slot, lateSec });
      }
      if (due)
        for (let slot = slotAt(due.from); slot < slotAt(due.to); slot++)
          slots.push({ slot, lateSec: MEDIA_HIT_LATE_SEC });
      if (slots.length === 0) return;

      // With everything loaded, queue now: even a settled await lets the caller's own work run first,
      // and building a chord takes 260 ms on a slow device.
      if (ctx.state !== 'running' || !this.isWarm(prefs)) await this.ensureAudio(ctx, prefs);

      for (const { slot, lateSec } of slots) {
        const entry = this.grid[slot % this.slotsPerMeasure];
        if (!entry) continue;

        const startAt =
          this.queue.audioTimeAt(anchorSec + slot * slotDurationSec) + audioLeadSec;
        // Reset while the samples loaded: playback stopped, so there is no time to play at.
        if (!Number.isFinite(startAt)) return;
        if (startAt < ctx.currentTime - lateSec) continue;

        const dot = dotFromGridEntry(entry, slot % this.slotsPerMeasure);

        const { bright, accentBeatOne } = this.clickStyle;
        const tier =
          dot.subdivision === 'accent' && !accentBeatOne
            ? 'quarter'
            : dot.subdivision;
        const click = resolveRhythmMetronomeClick(
          { ...dot, subdivision: tier },
          prefs,
          // `prefs` holds the slider too, so half on it played a quarter. Bright clicks apply it
          // once; the rest keep the level their users are used to.
          bright && legacyMetVolume > 0 ? 100 : legacyMetVolume
        );
        if (click && bright && this.brightClicks) {
          this.pending.add(
            playClickSampleAt(
              ctx,
              { buffer: this.brightClicks[tier] },
              startAt,
              click.volume * BRIGHT_CLICK_GAIN
            ),
            startAt
          );
        } else if (click && this.clickSample) {
          this.pending.add(
            playClickSampleAt(
              ctx,
              this.clickSample,
              startAt,
              click.volume,
              click.playbackRate
            ),
            startAt
          );
        }

        const voice = resolveRhythmMetronomeVoice(
          dot,
          prefs,
          legacyMetVolume,
          slotDurationSec,
          VOICE_SUBDIV_MIN_DUR
        );
        if (voice?.sampleId) {
          scheduleVoiceSampleOnContext(
            ctx,
            this.voicePack,
            voice.sampleId,
            startAt,
            voice.volume,
            slotDurationSec / rate,
            (source) => this.pending.add(source, startAt)
          );
        }

        const drum = resolveRhythmMetronomeDrum(dot, prefs, legacyMetVolume);
        if (drum && this.drumSamples.size > 0) {
          this.pending.add(
            playMetronomeDrumSampleAt(
              ctx,
              this.drumSamples,
              drum.sound,
              startAt,
              drum.volume,
              slotDurationSec / rate
            ),
            startAt
          );
        }
      }
    } finally {
      this.pollInFlight = false;
    }
  }
}
