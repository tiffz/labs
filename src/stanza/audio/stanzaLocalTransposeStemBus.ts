import type { TransportClock } from '../../shared/audio/transposeFollow';
import {
  TransposeStretchFollower,
  type TransposeStretchFollowerOptions,
} from '../../shared/audio/transposeStretchFollower';
import type { StanzaStemTrack } from '../db/stanzaDb';
import {
  stanzaSanitizeLinearBusGain,
  stemPlaybackMuted,
} from '../utils/stanzaPlaybackMute';

const MAIN = 'main';
const stemKey = (id: string) => `stem:${id}`;

/**
 * Transposed playback for **main + stems** from decoded `AudioBuffer`s while the `<audio>` /
 * `<video>` element stays the transport clock (typically silent: `volume = 0`). Used when stems
 * are attached and `localTransposeSemitones !== 0`. Each layer follows the element's tempo and
 * position; see {@link TransposeStretchFollower}.
 */
export class StanzaLocalTransposeStemBus {
  private readonly follower: TransposeStretchFollower;
  private mainBuffer: AudioBuffer | null = null;

  constructor(options?: TransposeStretchFollowerOptions) {
    this.follower = new TransposeStretchFollower(options);
  }

  setBuffers(main: AudioBuffer | null, stems: Map<string, AudioBuffer>): void {
    this.mainBuffer = main;
    const tracks = new Map<string, AudioBuffer>();
    if (main) {
      tracks.set(MAIN, main);
      for (const [id, buf] of stems) tracks.set(stemKey(id), buf);
    }
    this.follower.setTracks(tracks);
  }

  getMainBuffer(): AudioBuffer | null {
    return this.mainBuffer;
  }

  hasActiveSources(): boolean {
    return this.follower.isFollowing();
  }

  stop(): void {
    this.follower.stop();
  }

  dispose(): void {
    this.follower.dispose();
    this.mainBuffer = null;
  }

  /** Adjust per-bus gain while playing (Mix slider drag). */
  updateMix(
    primaryMuted: boolean,
    primaryGain: number | undefined,
    stemRows: StanzaStemTrack[]
  ): void {
    this.follower.setGain(
      MAIN,
      primaryMuted ? 0 : stanzaSanitizeLinearBusGain(primaryGain, 1)
    );
    for (const row of stemRows) {
      this.follower.setGain(
        stemKey(row.id),
        stemPlaybackMuted(row)
          ? 0
          : stanzaSanitizeLinearBusGain(row.gain ?? 1, 1)
      );
    }
  }

  /** Follow `media` at `transposeSemitones` with the given mix. Calling again only updates. */
  startOrRestart(
    media: TransportClock,
    transposeSemitones: number,
    primaryMuted: boolean,
    primaryGain: number | undefined,
    stemRows: StanzaStemTrack[]
  ): void {
    if (!this.mainBuffer) return;
    this.updateMix(primaryMuted, primaryGain, stemRows);
    this.follower.follow(() => media, transposeSemitones);
  }
}
