// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseRhythm } from '../../../rhythm/rhythmParser';
import { rhythmPlayer } from '../../../rhythm/rhythmPlayer';
import { createSeededRandom } from '../../../test/deterministicRandom';
import { stretchInputAt, TransposeFollow } from '../../transposeFollow';
import type { MediaLoopBounds } from '../clocks/mediaClockStep';
import { defaultMetronomePreferences } from '../metronome/preferences';
import { createMediaTimelineDrumScheduler } from './useMediaTimelineDrumScheduler';
import {
  __resetPlatformMetronomeAudioForTests,
  primePlatformMetronomeAudio,
  usePlatformMediaMetronome,
  type UsePlatformMediaMetronomeOptions,
} from './usePlatformMediaMetronome';

/**
 * Random songs played through the real drum scheduler, the real metronome hook and the real
 * transpose follower. Only the browser is simulated: the audio clocks, the media player, animation
 * frames and timers. No slow machine is needed to hit a slow machine's timing.
 *
 * The rules, checked against what the listener hears of the song:
 * - each beat sounds once per layer, with the music: never before it, late only where it lands;
 * - the drums and the click sound the same beats at the same times;
 * - nothing sounds after Stop;
 * - a transposed copy is silent while the song is, and in its place while it plays.
 *
 * Every range below was measured (see `mediaClockStep.ts` and `fakeYouTubePlayer.ts`). A failure
 * names its seed: PLAYBACK_FUZZ_SEED=<seed> npx vitest run <this file> replays that one alone.
 */

const WORLDS = Number(process.env.PLAYBACK_FUZZ_SEEDS) || 400;
const ONLY = Number(process.env.PLAYBACK_FUZZ_SEED) || null;
const SONG_SEC = 9;
/** Hits this close to the end may still be waiting for their beat. */
const TAIL_SEC = 0.6;

/** How far ahead of the music a hit may sound: read jitter and the creep a plain start trusts. */
const EARLY_SEC = 0.035;
const START_EARLY_SEC = 0.06;
/** How late: the late gate, plus a frame. */
const LATE_SEC = 0.07;
/** The layers may look at different moments, and each lets the clock wander 15 ms before it re-times. */
const AGREE_SEC = 0.017;
/** Two hits of one layer this close are one beat sounding twice. */
const TWICE_SEC = 0.04;
/** A click asked for "now" starts 2 ms later, so one can start just after Stop. */
const STOP_SEC = 0.003;

// ---- the browser ---------------------------------------------------------------------------

type Layer = 'drum' | 'click';
type Sound = { layer: Layer; at: number; cancelledAt: number | null };

/** World time, in seconds. Every audio clock runs with it, each from its own zero. */
let now = 0;
let sounds: Sound[] = [];
let frames = new Map<number, FrameRequestCallback>();
let timers = new Map<number, () => void>();
let nextId = 1;
let hidden = false;
let contexts = 0;

const param = () => ({
  value: 1,
  setValueAtTime: () => undefined,
  exponentialRampToValueAtTime: () => undefined,
  linearRampToValueAtTime: () => undefined,
  cancelScheduledValues: () => undefined,
});

class SimulatedAudioContext {
  state = 'running';
  destination = {};
  /** Two layers, two clocks: a time read from one means nothing to the other. */
  private readonly zero = (contexts++ % 2) * 3.7;
  get currentTime() {
    return now + this.zero;
  }
  createGain = () => ({
    connect: () => undefined,
    disconnect: () => undefined,
    gain: param(),
  });
  createBufferSource = () => {
    let sound: Sound | null = null;
    const source = {
      buffer: null as { layer: Layer } | null,
      context: this,
      playbackRate: { value: 1 },
      onended: null,
      connect: () => undefined,
      disconnect: () => undefined,
      start: (when = 0) => {
        const at = Math.max(when - this.zero, now);
        sound = { layer: source.buffer!.layer, at, cancelledAt: null };
        sounds.push(sound);
      },
      stop: (when = 0) => {
        const at = Math.max(when - this.zero, now);
        if (sound && sound.at > now && at <= sound.at) sound.cancelledAt = now;
      },
    };
    return source;
  };
  decodeAudioData = async (data: { url: string }) => ({
    layer: data.url.includes('click') ? 'click' : 'drum',
    sampleRate: 1000,
    getChannelData: () => new Float32Array([1]),
  });
  resume = async () => undefined;
  close = async () => undefined;
  addEventListener = () => undefined;
  removeEventListener = () => undefined;
}

beforeAll(() => {
  vi.stubGlobal('AudioContext', SimulatedAudioContext);
  vi.stubGlobal('fetch', async (url: string) => ({
    ok: true,
    arrayBuffer: async () => ({ url: String(url) }),
  }));
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    frames.set(nextId, run);
    return nextId++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('setInterval', (run: () => void) => {
    timers.set(nextId, run);
    return nextId++;
  });
  vi.stubGlobal('clearInterval', (id: number) => timers.delete(id));
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() =>
    hidden ? 'hidden' : 'visible'
  );
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Let the promises behind a frame settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 12; i++) await null;
}

// ---- a random world ------------------------------------------------------------------------

type EventKind =
  | 'seek'
  | 'pause'
  | 'rate'
  | 'beat 1'
  | 'drag beat 1'
  | 'tempo'
  | 'tab'
  | 'stall'
  | 'buffer';
/** `perBeat` hits to a beat, evenly spaced. */
type Grid = { bpm: number; anchor: number; perBeat: 1 | 2 };

/** A stretch the listener hears without a break: from `from`, the song plays on from `media`. */
type Piece = {
  how: 'start' | 'land' | 'load' | 'go on';
  /** When the page asked for it; the music follows at `from`. */
  askedAt: number;
  from: number;
  to: number;
  media: number;
  rate: number;
  grid: Grid;
  /** The first look at the clock that shows the song is playing: no beat can be timed before. */
  provedAt: number;
  /** After a jump the clock creeps before the music, so a layer waits until it is past that. */
  creeps: boolean;
  /** The player ran out of data and carried on from the same place. */
  inPlace: boolean;
  /** The user is dragging Beat 1: this grid is a small step from the last. */
  dragged: boolean;
  /** The tab was hidden at some point before it was proved. */
  hidden: boolean;
};

const chooser = (seed: number) => {
  const next = createSeededRandom(seed);
  return {
    in: (lo: number, hi: number) => lo + next() * (hi - lo),
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!,
    chance: (p: number) => next() < p,
  };
};

async function playWorld(seed: number): Promise<string[]> {
  const rnd = chooser(seed);
  now = 0;
  sounds = [];
  frames = new Map();
  timers = new Map();
  hidden = false;

  const youtube = rnd.chance(0.35);
  let grid: Grid = {
    bpm: rnd.int(60, 190),
    anchor: rnd.chance(0.5) ? 0 : rnd.in(0, 0.6),
    perBeat: rnd.pick([1, 1, 2]),
  };
  let rate = rnd.pick([1, 1, 1, 0.5, 0.75, 1.25]);
  const beat = 60 / grid.bpm;
  const barAt = (bar: number) => grid.anchor + bar * 4 * beat;
  const firstBar = rnd.int(0, 2);
  const loop: MediaLoopBounds | null = rnd.chance(0.5)
    ? { start: barAt(firstBar), end: barAt(firstBar + rnd.int(1, 2)) }
    : null;
  /** A whole-song loop: the player ends, which stops the layers, and starts again. */
  const loopStops = rnd.chance(0.3);
  const frameSec = rnd.chance(0.7) ? 1 / 60 : rnd.in(0.03, 0.1);
  const jitterSec = rnd.pick([0, 0.003]);
  const log: string[] = [];
  const note = (what: string) => log.push(`${now.toFixed(3)} ${what}`);

  // ---- the player: what is heard, and what the page reads
  const pieces: Piece[] = [];
  const stops: { at: number; until: number }[] = [];
  let playing = false;
  let stalledAt = -1;
  let dragFrames = 0;
  let dragging = false;
  let media = loop?.start ?? (rnd.chance(0.5) ? barAt(firstBar) : 0);
  /** A song that ends: its clock stops there, and the page hears of it later. */
  const songSec =
    !loop && rnd.chance(0.5) ? media + rnd.in(2, 12) : Number.POSITIVE_INFINITY;
  let over = false;
  let overHeardAt = 0;
  /** Playing again from before here is a jump back. */
  let stoppedMedia = 0;
  let seekingUntil = 0;
  let loadingUntil = 0;
  /** The page's clock is frozen until here, then creeps up to `creepSec` ahead of the music. */
  let frozenUntil = 0;
  let creepSec = 0;
  let reading = media;
  /** Every read in one task gives one answer. */
  let lookedAt = -1;
  let jitter = 0;
  /** Things the player does by itself, at a moment of its own. */
  let reports: { at: number; run: () => void }[] = [];

  const piece = () => pieces.at(-1)!;
  const heardAt = (at: number, p = piece()) =>
    p.media + Math.max(0, at - p.from) * p.rate;
  const cut = () => {
    if (pieces.length > 0) piece().to = Math.min(piece().to, now);
  };
  const look = () => {
    if (now !== lookedAt) jitter = rnd.in(-jitterSec, jitterSec);
    lookedAt = now;
    if (!playing) reading = media;
    else {
      const p = piece();
      const crept =
        now > frozenUntil
          ? Math.min(creepSec, (now - frozenUntil) * p.rate)
          : 0;
      const music =
        now >= p.from && now >= frozenUntil ? heardAt(now) + jitter : 0;
      reading = Math.min(songSec, Math.max(p.media + crept, music));
    }
  };
  /** The layers look at the clock now. */
  const seen = (onReport = false) => {
    look();
    const p = piece();
    if (!playing || p.provedAt < Infinity) return;
    p.hidden ||= hidden;
    // Hidden, only the timer looks for sure: a render makes one layer look and not the other.
    if (hidden && onReport) return;
    const proof = p.creeps ? 0.06 * p.rate : 0.001;
    if (reading > p.media + proof && now >= loadingUntil) p.provedAt = now;
  };
  const begin = (
    how: Piece['how'],
    at: number,
    { from = now, provedAt = Infinity } = {}
  ) => {
    cut();
    media = at;
    if (how === 'go on') creepSec = 0;
    const base = { askedAt: now, to: Infinity, rate, grid, hidden };
    const inPlace = how === 'load' && pieces.length > 0 && at === stalledAt;
    pieces.push({
      ...base,
      how,
      from,
      media: at,
      provedAt,
      inPlace,
      dragged: dragging,
      creeps:
        how === 'land' || (how === 'start' && at < stoppedMedia - EARLY_SEC),
    });
    look();
  };
  /** The song starts at `at`, or lands there after a seek: held, then the music. */
  const land = (how: 'start' | 'land' | 'load', at: number) => {
    reports = [];
    if (youtube) {
      // Loading holds the clock. The music starts first; the page hears of it 0.1-0.2 s later, and
      // now and then the new time shows a frame or two before that.
      const from = now + rnd.in(0.1, 0.4);
      begin('load', at, { from });
      loadingUntil = from + rnd.in(0.02, 0.19);
      frozenUntil = loadingUntil - rnd.pick([0, 0, 0.04]);
      creepSec = 0;
      reports.push({ at: loadingUntil, run: report });
    } else if (how === 'start') {
      const from = now + rnd.in(0, 0.12);
      begin('start', at, { from });
      frozenUntil = Math.max(now, from - rnd.in(0, 0.04));
      creepSec = 0.043 * rate;
      reports.push({ at: from, run: report });
    } else {
      const hold = rnd.in(0.03, rnd.chance(0.3) ? 0.4 : 0.12);
      begin('land', at, { from: now + hold });
      seekingUntil = now + hold * rnd.in(0.3, 0.9);
      frozenUntil = seekingUntil;
      creepSec = rnd.in(0, 0.043) * rate;
      reports.push({ at: seekingUntil, run: report });
    }
    look();
  };

  // ---- the host: Stanza's wiring of both layers, and of the transposed copy
  __resetPlatformMetronomeAudioForTests();
  primePlatformMetronomeAudio();
  const timeSignature = { numerator: 4, denominator: 4 };
  const clock = {
    getMediaTime: () => reading,
    getPlaybackRate: () => rate,
    isMediaLoading: () => youtube && playing && now < loadingUntil,
    isMediaSeeking: () => !youtube && playing && now < seekingUntil,
    getSongEnd: () => songSec,
    getLoopEnd: () => loop,
  };
  const drumOpts = {
    ...clock,
    bpm: grid.bpm,
    timeSignature,
    anchorMediaTime: grid.anchor,
    isPlaying: false,
  };
  const drums = createMediaTimelineDrumScheduler(drumOpts);
  drums.setCallback((from, to, beatZeroAt, tempo) => {
    const { perBeat } = grid;
    for (let k = Math.max(0, Math.ceil(from * perBeat)); k < to * perBeat; k++)
      drums.playAt('dum', beatZeroAt + (k * 60) / tempo / perBeat, 1);
  });
  await drums.whenReady();
  const preferences = defaultMetronomePreferences(timeSignature, {
    subdivisionLevel: grid.perBeat,
    subdivisionVolumes: { accent: 1, quarter: 0.8, eighth: 0.6, sixteenth: 0 },
  });
  const clickOpts = (): UsePlatformMediaMetronomeOptions => ({
    ...clock,
    enabled: true,
    bpm: grid.bpm,
    timeSignature,
    anchorMediaTime: grid.anchor,
    isPlaying: drumOpts.isPlaying,
    audioEnabled: true,
    preferences,
    muted: false,
  });
  const click = renderHook(usePlatformMediaMetronome, {
    initialProps: clickOpts(),
  });
  await click.result.current.whenReady();
  await settle();
  const follow = new TransposeFollow();
  const transposed: string[] = [];

  let rendered = '';
  const render = () => {
    drumOpts.bpm = grid.bpm;
    drumOpts.anchorMediaTime = grid.anchor;
    // As in `StanzaWorkspace`: an effect, which runs only when what it reads has changed.
    const reads = JSON.stringify([drumOpts.isPlaying, grid]);
    if (reads !== rendered) {
      if (drumOpts.isPlaying) drums.uncue();
      drums.syncPlayback();
    }
    rendered = reads;
    act(() => click.rerender(clickOpts()));
  };
  /** The player reported a change: both layers read its clock at once. */
  function report() {
    seen(true);
    click.result.current.tickNow();
    drums.tickNow();
  }
  /** When the host renders what it last heard of the player: 20 to 470 ms later (measured). */
  let renderAt = Infinity;
  /** The click that asked for a seek renders the page before the next frame. */
  let busySec = 0;
  const play = (how: 'start' | 'land') => {
    playing = true;
    land(how, media);
    note(`play from ${media.toFixed(3)}`);
    click.result.current.cue();
    drums.cue();
    renderAt = now + rnd.in(0.02, 0.4);
    if (stops.length > 0) stops.at(-1)!.until = now;
  };
  const stop = () => {
    if (!over) {
      media = heardAt(now);
      cut();
      stops.push({ at: now, until: Infinity });
    }
    stoppedMedia = over ? songSec : media;
    playing = false;
    over = false;
    look();
    note(`stop at ${media.toFixed(3)}`);
    click.result.current.halt();
    drums.halt();
    follow.reset();
    // Until the stop is rendered, any other render still says the song plays.
    if (rnd.chance(0.3)) render();
    renderAt = now + rnd.in(0, 0.47);
  };
  /** The music has run out. */
  const runOut = () => {
    const p = piece();
    over = true;
    p.to = Math.min(p.to, p.from + (songSec - p.media) / p.rate);
    stops.push({ at: p.to, until: Infinity });
    note('the song ends');
    overHeardAt = now + rnd.pick([0, rnd.in(0, 0.9)]);
    media = 0;
  };
  const seek = (to: number) => {
    note(`seek ${reading.toFixed(3)} to ${to.toFixed(3)}`);
    land('land', to);
    // As in `seekUnified`: the page may draw no frame until the seek is long over.
    report();
    follow.reset();
    if (rnd.chance(0.3)) busySec = rnd.in(0.05, rnd.chance(0.3) ? 0.9 : 0.3);
  };
  const followSong = () => {
    if (youtube || !playing || over) return;
    const anchor = follow.observe({
      ctxTime: now,
      elementTime: reading,
      elementRate: rate,
      seeking: clock.isMediaSeeking(),
      hidden,
      sounding: follow.anchor !== null,
    });
    if (!anchor || hidden || piece().hidden) return;
    if (now < piece().from - START_EARLY_SEC)
      transposed.push(`transposed song before the music at ${now.toFixed(3)}`);
    const off = stretchInputAt(anchor, now) - heardAt(now);
    if (Math.abs(off) > 0.06)
      transposed.push(
        `transposed song ${Math.round(off * 1000)} ms off at ${now.toFixed(3)}`
      );
  };

  // ---- the run
  const KINDS: EventKind[] = [
    'seek',
    'seek',
    'pause',
    'rate',
    'beat 1',
    'drag beat 1',
    'tempo',
    'tab',
    'stall',
    'stall',
    'buffer',
  ];
  const events: { at: number; kind: EventKind }[] = [];
  for (let at = rnd.in(0.1, 2); at < SONG_SEC; at += rnd.in(0.5, 3))
    events.push({ at, kind: rnd.pick(KINDS) });
  let playAt = 0;
  let dragBy = 0;
  let timerAt = Infinity;
  /** The first timer after hiding can be a whole second away, and no frame comes again. */
  const nextTimer = () => now + rnd.pick([0.5, 0.5, 1]);

  const regrid = (next: Grid) => {
    grid = next;
    begin('go on', heardAt(now), {
      from: Math.max(now, piece().from),
      provedAt: piece().provedAt,
    });
    render();
  };
  const happen = (kind: EventKind): number => {
    const p = piece();
    const settled =
      playing && !over && now > p.from && now > p.provedAt + LATE_SEC;
    if (kind === 'stall') {
      const sec = rnd.in(0.1, 0.35);
      note(`page stalls for ${sec.toFixed(3)}`);
      return sec;
    }
    if (kind === 'tab') {
      hidden = !hidden;
      note(hidden ? 'tab hidden' : 'tab shown');
      document.dispatchEvent(new Event('visibilitychange'));
      timerAt = hidden ? nextTimer() : Infinity;
    }
    if (!settled) return 0;
    // Nobody drags in a tab they cannot see. A new section still brings its own grid.
    if (
      hidden &&
      (kind === 'rate' || kind === 'tempo' || kind === 'drag beat 1')
    )
      return 0;
    if (kind === 'pause') {
      stop();
      playAt = now + rnd.in(0.05, 1);
    } else if (kind === 'seek') {
      const to = loop
        ? rnd.in(loop.start, loop.end - 0.2)
        : rnd.chance(0.7)
          ? grid.anchor + (rnd.int(0, 30) * 60) / grid.bpm
          : rnd.in(0, 14);
      // A tiny step back in a loading player looks like a stall in place, so its beat stays silent.
      const back = heardAt(now) - to;
      if (to < songSec - 0.5 && (!youtube || back < 0 || back > 0.15)) seek(to);
    } else if (kind === 'rate') {
      rate = rnd.pick([0.5, 0.75, 1, 1.25]);
      note(`speed ${rate}`);
      begin('go on', heardAt(now), { provedAt: now });
    } else if (kind === 'beat 1') {
      const anchor = Math.max(0, grid.anchor + rnd.in(-0.3, 0.3));
      note(`beat 1 to ${anchor.toFixed(3)}`);
      dragFrames = 0;
      regrid({ ...grid, anchor });
    } else if (kind === 'tempo') {
      const bpm = rnd.int(60, 190);
      note(`tempo ${bpm}`);
      dragFrames = 0;
      regrid({ ...grid, bpm });
    } else if (kind === 'drag beat 1') {
      dragFrames = rnd.int(5, 40);
      dragBy = rnd.pick([0.002, 0.005, 0.012, -0.004]);
      note(`drag beat 1 by ${dragBy} for ${dragFrames} frames`);
    } else if (kind === 'buffer' && youtube) {
      note(`buffers at ${heardAt(now).toFixed(3)}`);
      stalledAt = heardAt(now);
      land('load', stalledAt);
    }
    return 0;
  };

  while (now < SONG_SEC) {
    look();
    if (!playing && now >= playAt) play('start');
    if (playing && !over && now > piece().from && heardAt(now) >= songSec)
      runOut();
    if (over && now >= overHeardAt) {
      stop();
      playAt = now + rnd.in(0.05, 1);
    }
    if (now >= renderAt) {
      renderAt = Infinity;
      drumOpts.isPlaying = playing;
      render();
    }
    if (loop && playing && reading >= loop.end - 0.008 && now > piece().from) {
      if (loopStops) {
        stop();
        media = loop.start;
        play('land');
      } else seek(loop.start);
    }
    let blockedSec = busySec;
    while (events.length > 0 && now >= events[0]!.at)
      blockedSec += happen(events.shift()!.kind);
    if (
      dragFrames > 0 &&
      playing &&
      !over &&
      !hidden &&
      piece().provedAt < now
    ) {
      dragFrames--;
      dragging = true;
      regrid({ ...grid, anchor: Math.max(0, grid.anchor + dragBy) });
      dragging = false;
    }
    look();
    const busy = busySec > 0;
    blockedSec = Math.max(blockedSec, busySec);
    busySec = 0;
    if (busy) note(`page busy for ${blockedSec.toFixed(3)}`);
    else if (!hidden) {
      seen();
      const due = frames;
      frames = new Map();
      for (const run of due.values()) run(now * 1000);
    } else if (now >= timerAt) {
      timerAt = nextTimer();
      seen();
      for (const run of [...timers.values()]) run();
    }
    if (!busy) followSong();
    await settle();
    // Reports arrive between frames, or as soon as a blocked page comes back.
    const nextFrame = now + frameSec + blockedSec;
    const freeAt = now + blockedSec;
    for (const { at, run } of reports.filter((r) => r.at < nextFrame)) {
      now = Math.max(now, freeAt, at);
      run();
      await settle();
    }
    reports = reports.filter((r) => r.at >= nextFrame);
    now = nextFrame;
  }
  const end = now - TAIL_SEC;
  drums.destroy();
  click.unmount();

  const broken = [
    ...judge(
      pieces,
      stops,
      loop,
      end,
      sounds.filter((s) => s.cancelledAt === null)
    ),
    ...transposed.slice(0, 1),
  ];
  if (broken.length === 0) return [];
  const setup = `${youtube ? 'YouTube' : 'local'} ${grid.bpm} bpm, ${grid.perBeat} to the beat, frame ${Math.round(frameSec * 1000)} ms, loop ${loop ? `${loop.start.toFixed(3)}-${loop.end.toFixed(3)}` : 'off'}`;
  return [
    `seed ${seed} (${setup}): ${broken.slice(0, 4).join('; ')}\n    ${log.join(', ')}`,
  ];
}

// ---- the rules -----------------------------------------------------------------------------

type Due = {
  at: number;
  early: number;
  late: number;
  must: boolean;
  what: string;
};

/** Every beat the listener should hear, and how far from the music it may be. */
function beatsDue(
  pieces: Piece[],
  loop: MediaLoopBounds | null,
  end: number
): Due[] {
  const due: Due[] = [];
  for (const [i, p] of pieces.entries()) {
    const to = Math.min(p.to, end);
    if (to <= p.from) continue;
    const beat = 60 / p.grid.bpm;
    const step = beat / p.grid.perBeat;
    const reach = 0.052 * p.rate;
    const first = Math.ceil((p.media - reach - p.grid.anchor) / step - 1e-6);
    for (let k = Math.max(0, first); ; k++) {
      const song = p.grid.anchor + k * step;
      const at = p.from + (song - p.media) / p.rate;
      if (at >= to + LATE_SEC || (loop && song >= loop.end - 1e-6)) break;
      const past = (song - p.media) / p.rate;
      if (p.inPlace && past < -EARLY_SEC) continue; // it sounded before the stall
      const landing = p.how !== 'go on' && past <= 0.052;
      const budget = Math.max(0.45, beat / p.rate);
      // A landing beat waits for the first look that shows the song is playing, and no longer.
      const late =
        landing || (p.how === 'load' && past <= 0.102)
          ? Math.max(0, Math.min(p.provedAt - at, budget)) + LATE_SEC
          : LATE_SEC;
      const before = song < p.media - 1e-6;
      const must =
        !before &&
        at < to - 0.04 &&
        !(p.hidden && at < p.provedAt + 1.1) &&
        (landing
          ? p.provedAt < Math.min(to, at + step / p.rate - 0.1)
          : at > p.provedAt + 0.005) &&
        // A new grid or speed, or a stall in place: a beat beside it may have sounded before it.
        !(p.how === 'go on' && at < p.from + LATE_SEC) &&
        // Seen late, only the hit it landed on is owed.
        !(p.how !== 'go on' && past > 0.045 && at < p.provedAt) &&
        !(p.inPlace && at < p.from + EARLY_SEC);
      let early = p.how === 'start' ? START_EARLY_SEC : EARLY_SEC;
      // Held until it is proved, so what sounds sooner was queued before the jump.
      if (landing && p.how !== 'start' && !p.hidden)
        early = Math.min(early, at - p.provedAt + 0.01);
      due.push({ at, early, late, must, what: `hit ${k} of ${p.how} ${i}` });
    }
  }
  return due;
}

function judge(
  pieces: Piece[],
  stops: { at: number; until: number }[],
  loop: MediaLoopBounds | null,
  end: number,
  heard: Sound[]
): string[] {
  const broken: string[] = [];
  const ms = (sec: number) => Math.round(sec * 1000);
  const timesOf = (layer: Layer) =>
    heard
      .filter((s) => s.layer === layer)
      .map((s) => s.at)
      .sort((a, b) => a - b);
  // Hidden, a page looks once a second and takes the clock at its word: that look may be early.
  const blind = pieces
    .filter((p) => p.hidden)
    .map((p) => [p.askedAt - 0.05, Math.min(p.provedAt + 0.05, p.to)] as const);
  const isBlind = (at: number) => blind.some(([a, b]) => at >= a && at <= b);

  const due = beatsDue(pieces, loop, end).sort(
    (a, b) => Number(b.must) - Number(a.must)
  );
  for (const layer of ['drum', 'click'] as const) {
    const times = timesOf(layer);
    const spare = new Set(times.map((_, i) => i));
    // What must sound has first pick of what did.
    for (const { at, early, late, must, what } of due) {
      let best = -1;
      for (const i of spare) {
        const off = times[i]! - at;
        if (off < -early || off > late) continue;
        if (best < 0 || Math.abs(off) < Math.abs(times[best]! - at)) best = i;
      }
      if (best >= 0) spare.delete(best);
      else if (must)
        broken.push(`${layer} missing at ${at.toFixed(3)} (${what})`);
    }
    for (const i of spare) {
      const at = times[i]!;
      if (at < end - LATE_SEC && !isBlind(at))
        broken.push(
          `${layer} at ${at.toFixed(3)} belongs to no beat of the music`
        );
    }
    times.forEach((at, i) => {
      const gap = i > 0 ? at - times[i - 1]! : Infinity;
      const landed = pieces.some(
        (p) =>
          p.how !== 'go on' && p.askedAt <= at && p.askedAt >= times[i - 1]!
      );
      // Seen this late, the beat it landed on sounds right before the next hit, but never with it. (An
      // off-beat hit it landed on can: the queue does not know what falls between beats.)
      const late = pieces.find(
        (p) =>
          p.provedAt - p.from > 0.05 &&
          Math.abs(times[i - 1]! - p.provedAt) < 0.02
      );
      const beats = late
        ? ((late.media - late.grid.anchor) * late.grid.bpm) / 60
        : 0;
      const onBeat = Math.abs(beats - Math.round(beats)) < 0.05;
      // A click asked for "now" starts 2 ms later, which may be the next click's time.
      const together = onBeat && layer === 'drum' ? 0.0005 : 0;
      const least = late ? together : TWICE_SEC;
      // A grid that jumps can bring an off-beat hit right after one it replaced.
      const jumped = pieces.some(
        (p, n) =>
          p.how === 'go on' &&
          p.grid.perBeat > 1 &&
          p.askedAt >= times[i - 1]! - EARLY_SEC &&
          p.askedAt <= at &&
          !p.dragged &&
          p.grid !== pieces[n - 1]?.grid
      );
      if (gap < least && !landed && !jumped && !isBlind(at))
        broken.push(
          `${layer} twice at ${at.toFixed(3)}, ${ms(gap)} ms after the last`
        );
      if (stops.some((s) => at > s.at + STOP_SEC && at < s.until))
        broken.push(`${layer} at ${at.toFixed(3)} after Stop`);
    });
  }
  const clicks = timesOf('click');
  for (const at of timesOf('drum')) {
    if (at > end || isBlind(at)) continue;
    const pair = clicks.findIndex((c) => Math.abs(c - at) < AGREE_SEC);
    if (pair < 0) broken.push(`drum at ${at.toFixed(3)} has no click`);
    else clicks.splice(pair, 1);
  }
  for (const at of clicks)
    if (at <= end && !isBlind(at))
      broken.push(`click at ${at.toFixed(3)} has no drum`);
  return broken;
}

describe('playback timing in random worlds', () => {
  it('every beat sounds once, with the music, on both layers', async () => {
    const failures: string[] = [];
    for (let seed = ONLY ?? 1; seed <= (ONLY ?? WORLDS); seed++)
      failures.push(...(await playWorld(seed)));
    expect({
      failed: failures.length,
      first: failures.slice(0, 5),
    }).toEqual({ failed: 0, first: [] });
  }, 60_000);

  it('the darbuka player goes quiet at Stop, wherever the tab has been', async () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const rnd = chooser(seed);
      now = 0;
      sounds = [];
      frames = new Map();
      timers = new Map();
      hidden = false;
      const bpm = rnd.int(60, 190);
      const hide = (next: boolean) => {
        hidden = next;
        document.dispatchEvent(new Event('visibilitychange'));
      };
      const rhythm = parseRhythm('D---T---K---T---', {
        numerator: 4,
        denominator: 4,
      });
      await rhythmPlayer.play(rhythm, bpm, undefined, undefined, true);
      const stopAt = rnd.in(1, 9);
      while (now < stopAt) {
        if (rnd.chance(hidden ? 0.2 : 0.01)) hide(!hidden);
        now += hidden ? 1 : 1 / 60;
        const due = hidden ? timers : frames;
        if (!hidden) frames = new Map();
        for (const run of [...due.values()]) run(now * 1000);
      }
      rhythmPlayer.stop();
      hidden = false;
      const kept = sounds.filter((s) => s.cancelledAt === null);
      // Stop fades the drums over 15 ms, so one that starts inside that is silent.
      const late = kept.filter((s) => s.at > now + 0.015);
      const beats = Math.floor(((now - 0.05) * bpm) / 60) + 1;
      for (const layer of ['drum', 'click'])
        if (
          kept.filter((s) => s.layer === layer && s.at <= now).length !== beats
        )
          failures.push(`seed ${seed}: not one ${layer} for each of ${beats}`);
      if (late.length > 0)
        failures.push(`seed ${seed}: ${late.length} sounds after Stop`);
    }
    expect(failures).toEqual([]);
  });
});
