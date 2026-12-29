import { CLICK_SAMPLE_URL } from '../drumSampleUrls';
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
import {
  MEDIA_CLOCK_LANDING_REACH_SEC,
  MediaClockTiming,
  mediaClockLandingLateBudgetSec,
  type MediaLoopBounds,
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

export type MediaPollOptions = {
  /**
   * `ctx.currentTime` when `timelineSec` was worked out from it. The clock can move between two
   * reads in one task (measured: 5.3 ms), which shifts every click by that much.
   */
  audioTime?: number;
  /** Timeline seconds per audio-clock second (`playbackRate`). Omitted or invalid means 1. */
  rate?: number;
  /**
   * The loop playback is in, or null when it does not loop. A click at or past its end belongs to the next pass, whose beat 1 is queued after the wrap lands.
   */
  loop?: MediaLoopBounds | null;
  /** See `MediaClockObserveOptions.trustFrozen`: set for a hidden tab. */
  trustFrozen?: boolean;
  /** See `MediaClockObserveOptions.starting`: set while the layer is cued. */
  starting?: boolean;
  /** See `MediaClockObserveOptions.loading`. */
  loading?: boolean;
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
  /** Highest slot already scheduled. With look-ahead this runs AHEAD of the playhead. */
  private lastGlobalSlot = -1;
  /** Slot the playhead was in on the previous poll; used to spot a real backwards seek. */
  private lastSeenSlot = -1;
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
  private pending: { source: AudioScheduledSourceNode; startAt: number; slot: number }[] = [];
  /** What the queued sounds were made from; their level is fixed once queued. */
  private queuedPrefs: GridMetronomePlaybackPrefs | null = null;
  private queuedVolume = 0;
  private tempoChanged = false;
  /** The timeline reading every queued click is timed from; tells a seek or drift from playback. */
  private readonly timing = new MediaClockTiming();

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
      this.lastGlobalSlot = -1;
      // Clicks queued on the old grid must not sound on the new one.
      this.cancelPending();
    }

    this.grid = grid;
    this.slotsPerMeasure = slotsPerMeasure;
    this.slotDurationSec = slotDurationSec;
    if (this.beatSec !== 60 / bpm) this.tempoChanged = true;
    this.beatSec = 60 / bpm;
    this.anchorSec = anchorSec;
  }

  setClickStyle(style: GridClickStyle): void {
    this.clickStyle = style;
  }

  reset(): void {
    this.lastGlobalSlot = -1;
    this.lastSeenSlot = -1;
    this.timing.reset();
    this.cancelPending();
  }

  /**
   * Stop every scheduled sound that has not started yet, so it never sounds. Sounds already playing
   * ring out. Called on pause, mute, a grid change, a seek and a speed change: with a look-ahead,
   * each leaves clicks queued for a moment that no longer exists.
   */
  cancelPending(): void {
    for (const { source, startAt } of this.pending) {
      if (startAt <= source.context.currentTime) continue;
      try {
        source.stop();
      } catch {
        // Already stopped
      }
    }
    this.pending = [];
  }

  private track(
    source: AudioScheduledSourceNode | undefined,
    startAt: number,
    slot: number
  ): void {
    if (source) this.pending.push({ source, startAt, slot });
  }

  /** Muting or turning down a sound reaches the ones already queued: call them off and queue again. */
  private requeueOnChange(
    ctx: AudioContext,
    prefs: GridMetronomePlaybackPrefs,
    volume: number
  ): void {
    if (this.queuedPrefs === prefs && this.queuedVolume === volume) return;
    this.queuedPrefs = prefs;
    this.queuedVolume = volume;
    const waiting = this.pending.filter((p) => p.startAt > ctx.currentTime);
    if (waiting.length === 0) return;
    this.cancelPending();
    this.lastGlobalSlot = Math.min(...waiting.map((p) => p.slot)) - 1;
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
   * Schedule clicks/voice for grid slots up to `timelineSec + lookAheadSec`.
   *
   * This used to schedule only slots ALREADY CROSSED, so every click landed at or before
   * `ctx.currentTime` and the 50ms late-gate below discarded the rest — an effective horizon of
   * zero. Invisible at 60Hz, fatal at the ~1Hz a browser clamps a hidden tab to: a whole second of
   * slots collapsed to whichever fell in the last 50ms, so the click dropped to about one tick a
   * second and returned on an arbitrary beat, while the drum layer (which schedules 4s ahead) kept
   * perfect time.
   *
   * `lookAheadSec` defaults to 0 to preserve the exact previous behaviour for callers that have not
   * opted in; pass the gap between polls, doubled. `media` describes a media-slaved timeline; see
   * `MediaPollOptions`.
   */
  async pollTimeline(
    ctx: AudioContext,
    timelineSec: number,
    prefs: GridMetronomePlaybackPrefs,
    legacyMetVolume: number,
    audioLeadSec: number,
    lookAheadSec = 0,
    media: MediaPollOptions = {}
  ): Promise<void> {
    if (this.pollInFlight) return;
    if (this.slotsPerMeasure <= 0 || this.slotDurationSec <= 0) return;

    this.pollInFlight = true;
    // The audio time that goes with `timelineSec`. Read it now: the first poll awaits sample loads
    // below, and reading `ctx.currentTime` after that wait shifted every click of the poll late by
    // the load time.
    const pollAudioTime = media.audioTime ?? ctx.currentTime;
    // Timeline seconds per audio-clock second: at 0.5x a second of song takes two of audio clock.
    const rate =
      media.rate != null && Number.isFinite(media.rate) && media.rate > 0
        ? media.rate
        : 1;
    try {
      const adjusted = timelineSec - this.anchorSec;
      const globalSlot = Math.floor(adjusted / this.slotDurationSec + 1e-9);

      this.pending = this.pending.filter((p) => p.startAt > pollAudioTime);
      this.requeueOnChange(ctx, prefs, legacyMetVolume);
      /*
       * With a look-ahead, clicks sit queued long enough for the timeline to move under them: a
       * seek, a speed change, or a media clock that wanders (see `MediaClockTiming`). Every click is
       * timed from one reference reading and re-queued when the timeline leaves it. With no
       * look-ahead none of this runs, and each poll times its clicks from itself.
       */
      const mediaSlaved = lookAheadSec > 0;
      // Chords and charts work their position out from the tempo, so changing it moves them. A small
      // move passes for clock jitter, which would keep the old timing.
      if (this.tempoChanged && media.trustFrozen) this.timing.reset();
      this.tempoChanged = false;
      /** The slot a jump back landed on is owed from here: it may sound later than the rest. */
      let owedFromSec: number | null = null;
      if (mediaSlaved) {
        const update = this.timing.observe(
          { mediaTime: timelineSec, audioTime: pollAudioTime, rate },
          {
            trustFrozen: media.trustFrozen,
            starting: media.starting,
            loading: media.loading,
            loop: media.loop,
          }
        );
        if (update.kind === 'held') {
          // Not playing yet after a jump back: nothing can be timed.
          this.cancelPending();
          this.lastGlobalSlot = Math.max(-1, globalSlot - 1);
          this.lastSeenSlot = globalSlot;
          return;
        }
        if (update.kind === 'resumed') {
          this.cancelPending();
          owedFromSec = update.owedFrom;
          this.lastGlobalSlot = Math.max(
            -1,
            Math.ceil(
              (owedFromSec - this.anchorSec) / this.slotDurationSec - 1e-9
            ) - 1
          );
        } else if (update.kind === 'jumped') {
          this.cancelPending();
          this.lastGlobalSlot = Math.max(-1, globalSlot - 1);
        } else if (update.kind === 'drifted') {
          this.cancelPending();
          // Slots up to `soundedUpTo` started by the old timing; re-queue the ones after. A slot
          // the timeline has since passed is re-queued in the past, and the late gate below drops
          // it unless it is within 50 ms.
          const soundedSlot = Math.floor(
            (update.soundedUpTo - this.anchorSec) / this.slotDurationSec + 1e-9
          );
          this.lastGlobalSlot = Math.min(
            this.lastGlobalSlot,
            Math.max(-1, soundedSlot)
          );
        }
      }
      /** Audio time of a timeline moment: by the reference reading when media-slaved. */
      const audioTimeOf = (slotTimelineSec: number): number =>
        mediaSlaved
          ? this.timing.audioTimeAt(slotTimelineSec) + audioLeadSec
          : pollAudioTime + audioLeadSec + (slotTimelineSec - timelineSec);

      // The horizon is audio-clock time; at 0.5x it covers half as much timeline.
      let horizonSlot = Math.floor(
        (adjusted + Math.max(0, lookAheadSec) * rate) / this.slotDurationSec +
          1e-9
      );
      // Stop short of the loop end: a slot exactly on it is the next pass's.
      if (media.loop && Number.isFinite(media.loop.end)) {
        const lastBeforeEnd =
          Math.ceil(
            (media.loop.end - this.anchorSec) / this.slotDurationSec - 1e-9
          ) - 1;
        horizonSlot = Math.min(horizonSlot, lastBeforeEnd);
      }

      /*
       * Before the anchor this used to `return` on a negative slot, which skipped the look-ahead
       * as well — so slot 0 was never scheduled IN ADVANCE. It was first considered on the poll
       * after the anchor had already passed, by which point its audio time is in the past and the
       * late-drop below discards it.
       *
       * That is why the first click "sometimes doesn't play", and why a first-beat offset does not
       * help you line up a song that starts off the beat: setting an offset puts the playhead
       * before the anchor at start, which is exactly the condition that loses beat 1 — the one
       * beat the offset exists to place.
       *
       * Keep scheduling while the horizon can still reach slot 0; only the slots themselves are
       * clamped to >= 0 below.
       */
      if (horizonSlot < 0) return;

      if (this.lastGlobalSlot < 0 && owedFromSec === null) {
        this.lastGlobalSlot = Math.max(-1, globalSlot - 1);
      }

      /*
       * Backwards seek or loop wrap. Compare against where the PLAYHEAD was, not against what we
       * have scheduled — with a look-ahead horizon `lastGlobalSlot` is legitimately ahead of the
       * playhead, so the old `globalSlot < lastGlobalSlot` test would fire on every poll.
       */
      if (this.lastSeenSlot >= 0 && globalSlot < this.lastSeenSlot) {
        this.lastGlobalSlot = Math.max(-1, globalSlot - 1);
        if (lookAheadSec > 0) this.cancelPending();
      }
      this.lastSeenSlot = globalSlot;

      if (horizonSlot <= this.lastGlobalSlot) return;

      // With everything loaded, queue now: even a settled await lets the caller's own work run first,
      // and building a chord takes 260 ms on a slow device.
      if (ctx.state !== 'running' || !this.isWarm(prefs)) await this.ensureAudio(ctx, prefs);

      // Never emit a negative slot: those are before beat 1 and are not part of the grid.
      for (
        let slot = Math.max(0, this.lastGlobalSlot + 1);
        slot <= horizonSlot;
        slot++
      ) {
        const entry = this.grid[slot % this.slotsPerMeasure];
        if (!entry) continue;

        const slotTimelineSec = this.anchorSec + slot * this.slotDurationSec;
        const audioTime = audioTimeOf(slotTimelineSec);
        // Reset while the samples loaded: playback stopped, so there is no time to play at.
        // Leave the slot count alone, or the next play loses its first beats.
        if (!Number.isFinite(audioTime)) return;
        // Only the landing's own slot: everything since would fire on the same sample.
        const owed =
          owedFromSec !== null &&
          slotTimelineSec >= owedFromSec - 1e-6 &&
          slotTimelineSec <
            owedFromSec + 2 * MEDIA_CLOCK_LANDING_REACH_SEC * rate;
        const lateBudget = owed
          ? mediaClockLandingLateBudgetSec(this.beatSec / rate)
          : 0.05;
        if (audioTime < ctx.currentTime - lateBudget) continue;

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
          this.track(
            playClickSampleAt(
              ctx,
              { buffer: this.brightClicks[tier] },
              audioTime,
              click.volume * BRIGHT_CLICK_GAIN
            ),
            audioTime,
            slot
          );
        } else if (click && this.clickSample) {
          this.track(
            playClickSampleAt(
              ctx,
              this.clickSample,
              audioTime,
              click.volume,
              click.playbackRate
            ),
            audioTime,
            slot
          );
        }

        const voice = resolveRhythmMetronomeVoice(
          dot,
          prefs,
          legacyMetVolume,
          this.slotDurationSec,
          VOICE_SUBDIV_MIN_DUR
        );
        if (voice?.sampleId) {
          scheduleVoiceSampleOnContext(
            ctx,
            this.voicePack,
            voice.sampleId,
            audioTime,
            voice.volume,
            this.slotDurationSec / rate,
            (source) => this.track(source, audioTime, slot)
          );
        }

        const drum = resolveRhythmMetronomeDrum(dot, prefs, legacyMetVolume);
        if (drum && this.drumSamples.size > 0) {
          this.track(
            playMetronomeDrumSampleAt(
              ctx,
              this.drumSamples,
              drum.sound,
              audioTime,
              drum.volume,
              this.slotDurationSec / rate
            ),
            audioTime,
            slot
          );
        }
      }

      // Advance to what we SCHEDULED, not to where the playhead is, or the next poll re-emits
      // every slot inside the horizon.
      this.lastGlobalSlot = horizonSlot;
    } finally {
      this.pollInFlight = false;
    }
  }
}
