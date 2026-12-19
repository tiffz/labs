/**
 * Clock maths for transposed playback that follows a media element.
 *
 * A time-stretch node plays a decoded buffer, and its position is a straight line in AudioContext
 * time: `input + (ctxTime - output) * rate`. The `<audio>` / `<video>` element is the transport
 * clock. {@link TransposeFollow} keeps the line on the element: it holds, nudges the rate a little,
 * moves the line, or stays silent while the element is not playing yet.
 *
 * Tempo and pitch are separate here on purpose. The previous mirror played an
 * `AudioBufferSourceNode` whose effective speed is `playbackRate * 2^(detune / 1200)`, so any
 * transpose also changed tempo: +2 semitones ran 12% fast at every speed setting.
 */
import { MediaClockTiming } from './platform/clocks/mediaClockStep';

/** What the stretch node was last told: at context time `output`, play buffer time `input`. */
export interface StretchAnchor {
  output: number;
  input: number;
  rate: number;
  /** The element rate this anchor follows; `rate` may differ by a small nudge. */
  elementRate: number;
}

/** The media element, or anything that reads like one. */
export interface TransportClock {
  readonly currentTime: number;
  readonly playbackRate: number;
  readonly paused: boolean;
  readonly seeking?: boolean;
}

/** Start correcting past this smoothed error. Clock reads jitter by a few ms. */
const CORRECT_ABOVE_SEC = 0.004;
/** Stop correcting below this one, so the rate does not flip on every read. */
const CORRECT_UNTIL_SEC = 0.001;
/** Past this the line moves to the element: a nudge would leave a flam for seconds. */
const MOVE_ABOVE_SEC = 0.03;
/** Past this the element has stalled or leapt: go silent until it proves it is playing. */
const LOST_ABOVE_SEC = 0.15;
/** A reading that has not moved for this long is a stall, not two reads of one step. */
const STALLED_SEC = 0.08;
/** A nudge closes the error over about this long. */
const CORRECT_OVER_SEC = 1;
/** Time constant of the error average. */
const SMOOTH_SEC = 0.12;
/** Rate steps smaller than this fraction are not worth a message to the node. */
const RATE_STEP = 0.0005;

/** Buffer position the node is playing at `ctxTime`. */
export function stretchInputAt(anchor: StretchAnchor, ctxTime: number): number {
  return anchor.input + (ctxTime - anchor.output) * anchor.rate;
}

export interface TransposeFollowReading {
  ctxTime: number;
  elementTime: number;
  elementRate: number;
  /** The element says it is seeking: `currentTime` is the target, and nothing plays yet. */
  seeking?: boolean;
  /** Hidden tabs tick about once a second; waiting for proof of motion would cost a second. */
  hidden?: boolean;
}

/**
 * Follows one element. `anchor` is the line the nodes should be on, or `null` for silence; it is
 * the same object until it changes. An anchor starts at the reading that made it, so applying it
 * never rewrites the past.
 */
export class TransposeFollow {
  anchor: StretchAnchor | null = null;
  /** Decides when a started, sought or looped element is really playing, as the click does. */
  private readonly timing = new MediaClockTiming();
  private started = false;
  private error = 0;
  private correcting = false;
  private lastCtxTime = 0;
  /** The latest distinct element time, and when it was first read. */
  private moved = { elementTime: Number.NaN, ctxTime: 0 };

  reset(): void {
    this.timing.reset();
    this.started = false;
    this.anchor = null;
  }

  observe(reading: TransposeFollowReading): StretchAnchor | null {
    const { ctxTime, elementTime, elementRate, seeking, hidden } = reading;
    if (!(elementRate > 0) || !Number.isFinite(elementTime)) {
      this.reset();
      return null;
    }
    const anchor = this.anchor;
    const raw = anchor ? elementTime - stretchInputAt(anchor, ctxTime) : 0;
    if (elementTime !== this.moved.elementTime) {
      this.moved = { elementTime, ctxTime };
    }
    const stalled = ctxTime - this.moved.ctxTime >= STALLED_SEC;
    const lost =
      !!anchor &&
      anchor.elementRate === elementRate &&
      (stalled || Math.abs(raw) > LOST_ABOVE_SEC);
    const update = this.timing.observe(
      { mediaTime: elementTime, audioTime: ctxTime, rate: elementRate },
      {
        trustFrozen: hidden,
        landed: !hidden && (!this.started || !!seeking || lost),
      }
    );
    this.started = true;
    const elapsed = Math.max(0, ctxTime - this.lastCtxTime);
    this.lastCtxTime = ctxTime;

    if (update.kind === 'held') {
      this.anchor = null;
      return null;
    }
    if (!anchor || anchor.elementRate !== elementRate || lost) {
      return this.moveTo(ctxTime, elementTime, elementRate);
    }

    this.error += (raw - this.error) * (1 - Math.exp(-elapsed / SMOOTH_SEC));
    const playing = stretchInputAt(anchor, ctxTime);
    if (Math.abs(this.error) > MOVE_ABOVE_SEC) {
      return this.moveTo(ctxTime, playing + this.error, elementRate);
    }
    this.correcting =
      Math.abs(this.error) >
      (this.correcting ? CORRECT_UNTIL_SEC : CORRECT_ABOVE_SEC);
    const rate = this.correcting
      ? elementRate + this.error / CORRECT_OVER_SEC
      : elementRate;
    const worthSending = this.correcting
      ? Math.abs(rate - anchor.rate) > elementRate * RATE_STEP
      : rate !== anchor.rate;
    if (worthSending) {
      this.anchor = { output: ctxTime, input: playing, rate, elementRate };
    }
    return this.anchor;
  }

  private moveTo(output: number, input: number, rate: number): StretchAnchor {
    this.error = 0;
    this.correcting = false;
    this.anchor = { output, input, rate, elementRate: rate };
    return this.anchor;
  }
}
