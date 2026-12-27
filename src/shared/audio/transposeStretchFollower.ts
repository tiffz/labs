import { createManagedAudioContext } from '../playback/audioContextLifecycle';
import {
  createSignalsmithStretchNode,
  loadBufferIntoStretchNode,
  type StretchNodeFactory,
  type StretchNodeLike,
} from './stretchNode';
import {
  stretchInputAt,
  TransposeFollow,
  type StretchAnchor,
  type TransportClock,
} from './transposeFollow';

interface ContextHandle {
  context: AudioContext;
  dispose: () => void;
}

interface Track {
  id: string;
  /** Identity only: holding the buffer too would double a long song's memory. */
  source: WeakRef<AudioBuffer>;
  /** Held until the node has its own copy. */
  buffer: AudioBuffer | null;
  linearGain: number;
  node: StretchNodeLike | null;
  gainNode: GainNode | null;
  /** One try per buffer. A failure is logged and not retried on every tick. */
  loadStarted: boolean;
  /** The anchor this node was last given; `null` while it is silent. */
  applied: StretchAnchor | null;
}

export interface TransposeStretchFollowerOptions {
  createNode?: StretchNodeFactory;
  createContext?: () => ContextHandle;
  tickMs?: number;
}

/**
 * How often the follower re-reads the element. After a loop wrap the music stays silent until the
 * clock moves, so a slow tick would clip beat 1. Hidden tabs stretch this to about 1 s.
 */
const FOLLOW_TICK_MS = 20;

/**
 * Plays decoded buffers transposed, at the media element's tempo and position.
 *
 * The element stays the transport clock (usually silent). Every tick the follower reads its
 * time, rate and paused state and keeps each stretch node on it: rate changes, seeks and stalls
 * all land without the owner having to restart anything.
 */
export class TransposeStretchFollower {
  private readonly createNode: StretchNodeFactory;
  private readonly createContext: () => ContextHandle;
  private readonly tickMs: number;
  private handle: ContextHandle | null = null;
  private readonly tracks = new Map<string, Track>();
  private clock: (() => TransportClock | null) | null = null;
  private semitones = 0;
  private readonly position = new TransposeFollow();
  private timer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor(options: TransposeStretchFollowerOptions = {}) {
    this.createNode = options.createNode ?? createSignalsmithStretchNode;
    this.createContext =
      options.createContext ??
      (() => createManagedAudioContext({ latencyHint: 'interactive' }));
    this.tickMs = options.tickMs ?? FOLLOW_TICK_MS;
  }

  /** Replace the buffers. A track whose buffer is unchanged keeps its loaded node. */
  setTracks(buffers: ReadonlyMap<string, AudioBuffer>): void {
    for (const [id, track] of this.tracks) {
      if (buffers.get(id) !== track.source.deref()) {
        releaseTrack(track);
        this.tracks.delete(id);
      }
    }
    for (const [id, buffer] of buffers) {
      if (!this.tracks.has(id)) {
        this.tracks.set(id, {
          id,
          source: new WeakRef(buffer),
          buffer,
          linearGain: 1,
          node: null,
          gainNode: null,
          loadStarted: false,
          applied: null,
        });
      }
    }
    if (this.tracks.size === 0) this.stop();
  }

  hasTracks(): boolean {
    return this.tracks.size > 0;
  }

  setGain(id: string, linearGain: number): void {
    const track = this.tracks.get(id);
    if (!track) return;
    const next = Math.max(0, linearGain);
    const wasSilent = track.linearGain <= 0;
    track.linearGain = next;
    if (track.gainNode) track.gainNode.gain.value = next;
    if (next <= 0) quiet(track);
    else if (wasSilent && this.timer != null) this.syncNow();
  }

  isFollowing(): boolean {
    return this.timer != null;
  }

  /** Follow `clock` (normally the media element) at `semitones`. Safe to call again. */
  follow(clock: () => TransportClock | null, semitones: number): void {
    if (this.disposed) return;
    this.clock = clock;
    if (semitones !== this.semitones) {
      this.semitones = semitones;
      for (const track of this.tracks.values()) {
        if (track.applied) track.node?.schedule({ semitones });
      }
    }
    if (this.timer == null) {
      this.timer = setInterval(() => this.syncNow(), this.tickMs);
    }
    this.syncNow();
  }

  stop(): void {
    if (this.timer != null) clearInterval(this.timer);
    this.timer = null;
    this.silence();
  }

  dispose(): void {
    this.stop();
    this.disposed = true;
    for (const track of this.tracks.values()) releaseTrack(track);
    this.tracks.clear();
    this.handle?.dispose();
    this.handle = null;
  }

  /** One follow step. Runs on the timer; exposed so tests can step time by hand. */
  syncNow(): void {
    if (this.disposed) return;
    const clock = this.clock?.() ?? null;
    if (!clock || clock.paused || this.tracks.size === 0) {
      this.silence();
      return;
    }
    const context = this.ensureContext();
    for (const track of this.tracks.values()) {
      if (track.linearGain > 0) this.ensureLoaded(track, context);
    }
    // iOS adds an `interrupted` state, so test for running and not for suspended.
    if (context.state !== 'running') {
      void context.resume().catch(() => undefined);
      this.silence();
      return;
    }

    const now = context.currentTime;
    const anchor = this.position.observe({
      ctxTime: now,
      elementTime: clock.currentTime,
      elementRate: clock.playbackRate,
      seeking: clock.seeking,
      hidden: typeof document !== 'undefined' && document.hidden,
      sounding: [...this.tracks.values()].some((track) => track.applied),
    });
    for (const track of this.tracks.values()) {
      if (!track.node) continue;
      if (!anchor || track.linearGain <= 0) {
        quiet(track);
        continue;
      }
      if (track.applied === anchor) continue;
      // A node that joins late starts where the others are now, not at the old anchor.
      track.node.schedule({
        active: true,
        output: now,
        input: stretchInputAt(anchor, now),
        rate: anchor.rate,
        semitones: this.semitones,
      });
      track.applied = anchor;
    }
  }

  private silence(): void {
    this.position.reset();
    for (const track of this.tracks.values()) quiet(track);
  }

  private ensureContext(): AudioContext {
    if (!this.handle) this.handle = this.createContext();
    return this.handle.context;
  }

  private ensureLoaded(track: Track, context: AudioContext): void {
    const buffer = track.buffer;
    if (track.loadStarted || !buffer) return;
    track.loadStarted = true;
    void (async () => {
      const node = await this.createNode(context);
      await loadBufferIntoStretchNode(node, buffer, context.sampleRate);
      if (this.disposed || this.tracks.get(track.id) !== track) {
        node.disconnect();
        return;
      }
      const gainNode = context.createGain();
      gainNode.gain.value = track.linearGain;
      node.connect(gainNode);
      gainNode.connect(context.destination);
      track.node = node;
      track.gainNode = gainNode;
      track.buffer = null;
      if (this.timer != null) this.syncNow();
    })().catch((err: unknown) => {
      console.warn('[transpose] stretch node failed to load', err);
    });
  }
}

function quiet(track: Track): void {
  if (track.applied) track.node?.schedule({ active: false });
  track.applied = null;
}

function releaseTrack(track: Track): void {
  try {
    track.node?.schedule({ active: false });
    track.node?.disconnect();
  } catch {
    /* already gone */
  }
  try {
    track.gainNode?.disconnect();
  } catch {
    /* already gone */
  }
  void track.node?.dropBuffers().catch(() => undefined);
  track.node = null;
  track.gainNode = null;
}
