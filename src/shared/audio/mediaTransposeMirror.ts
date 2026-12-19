import type { TransportClock } from './transposeFollow';
import {
  TransposeStretchFollower,
  type TransposeStretchFollowerOptions,
} from './transposeStretchFollower';

const MAIN = 'main';

/**
 * Plays a decoded local track transposed, while the `<audio>` / `<video>` element stays the
 * transport clock (often silent: `volume = 0`).
 *
 * Tempo follows the element and pitch follows `transposeSemitones`, independently. The element's
 * rate, seeks and stalls are picked up on their own; owners only start, stop and set gain.
 */
export class MediaTransposeMirror {
  private readonly follower: TransposeStretchFollower;
  private buffer: AudioBuffer | null = null;

  constructor(options?: TransposeStretchFollowerOptions) {
    this.follower = new TransposeStretchFollower(options);
  }

  setBuffer(buffer: AudioBuffer | null): void {
    this.buffer = buffer;
    this.follower.setTracks(buffer ? new Map([[MAIN, buffer]]) : new Map());
  }

  getBuffer(): AudioBuffer | null {
    return this.buffer;
  }

  isReady(): boolean {
    return this.buffer != null && this.buffer.duration > 0;
  }

  hasActiveSource(): boolean {
    return this.follower.isFollowing();
  }

  setLinearGain(linearGain: number): void {
    this.follower.setGain(MAIN, linearGain);
  }

  stop(): void {
    this.follower.stop();
  }

  dispose(): void {
    this.follower.dispose();
    this.buffer = null;
  }

  /** Follow `media` at `transposeSemitones`. Calling again only updates pitch and gain. */
  startOrRestart(
    media: TransportClock,
    transposeSemitones: number,
    linearGain: number
  ): void {
    if (!this.buffer) return;
    if (linearGain <= 0) {
      this.stop();
      return;
    }
    this.follower.setGain(MAIN, linearGain);
    this.follower.follow(() => media, transposeSemitones);
  }

  /** One follow step now (tests). */
  syncNow(): void {
    this.follower.syncNow();
  }
}
