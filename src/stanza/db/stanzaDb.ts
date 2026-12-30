import Dexie, { type Table } from 'dexie';

import type { FieldClocks } from '../../shared/drive/fieldEditClocks';
import type { PersistedAnalysisBundle } from '../../shared/beat/analysisVersion';
import type { SongKey } from '../../shared/music/songKeyFormat';
import { replayPendingStanzaEdits } from './stanzaPendingEdits';

export interface StanzaMarker {
  /** Stable key for segment ids and drag; assigned on save if missing. */
  id?: string;
  time: number;
  label: string;
}

export interface SegmentStat {
  totalMs: number;
  lastPracticed: number;
}

export type StanzaSegmentMetronomeSource = 'tap' | 'analysis';

/** Whether the tempo rail edits whole-song timing vs the selected section. */
export type StanzaMetronomeTimingScope = 'song' | 'section';

export interface StanzaSegmentMetronomeCalibration {
  bpm: number;
  /** Media-time seconds of a beat phase reference for click alignment. */
  anchorMediaTime: number;
  /**
   * Seconds from this section’s start to the first downbeat (“1”) the metronome aligns to.
   * When set, phase follows the section boundary; {@link anchorMediaTime} should equal section start + this offset on save.
   */
  firstBeatOffsetSec?: number;
  source: StanzaSegmentMetronomeSource;
  /** Present when `source === 'analysis'` (0–1). */
  confidence?: number;
  analyzedAt?: number;
  /** The grid sits on the beats, but nobody has said which one is 1. Show no "1" and accent none. */
  beatOneUnset?: true;
}

/** Optional extra audio layers (e.g. instrumental) mixed with the primary local/Drive blob. See ADR 0003. */
export interface StanzaStemTrack {
  id: string;
  label: string;
  localBlob: Blob;
  /** Google Drive file id for this layer's audio (under Stanza `stem_audio/`). */
  driveFileId?: string;
  /** `${size}:${type}` of bytes last uploaded to {@link driveFileId}. */
  driveStemBytesFingerprint?: string;
  muted?: boolean;
  /** Linear gain 0–1 (default 1). */
  gain?: number;
}

export interface StanzaSong {
  id: string;
  ytId: string | null;
  title: string;
  markers: StanzaMarker[];
  stats: Record<string, SegmentStat>;
  updatedAt: number;
  /** When the row was created from Encore “Practice in Stanza” (`?df=`) or a future Drive picker. */
  driveSourceFileId?: string;
  /** Link to Encore repertoire row when federated overlay sync is active (ADR 0007). */
  encoreSongId?: string;
  /** Last uploaded main-recording blob fingerprint (`size:mime`) for Stanza `main_audio/` sync. */
  driveMainMediaBytesFingerprint?: string;
  /** Local file backing when `ytId` is null */
  localAudioBlob?: Blob;
  /**
   * Cross-device identity for local uploads (`size:duration` or `size:name:…`).
   * Drive backup matches metadata to the same file on another device when ids differ.
   */
  localMediaFingerprint?: string;
  /** First-frame JPEG preview for {@link localAudioBlob} video types (library grid). */
  localVideoThumbnailBlob?: Blob;
  /** Extra stems (local-only bytes; not included in Drive metadata backup). */
  stems?: StanzaStemTrack[];
  /** Main local/Drive file level 0–1 (default 1). Ignored for YouTube. */
  primaryGain?: number;
  /** Mute the main file only; stems follow their own mutes. */
  primaryMuted?: boolean;
  /** Per-section metronome calibration keyed by stable segment ids from `deriveSegments`. */
  metronomeBySegmentId?: Record<string, StanzaSegmentMetronomeCalibration>;
  /** Whole-song metronome grid (beat 1 relative to media t = 0). Sections inherit until overridden. */
  metronomeSongCalibration?: StanzaSegmentMetronomeCalibration;
  /** User pitch shift for uploaded audio only (−12…+12 semitones); uses decoded-buffer detune (main + stems when layered). */
  localTransposeSemitones?: number;
  /**
   * Which primary source drives playback when both {@link ytId} and {@link localAudioBlob} exist.
   * Defaults to YouTube when `ytId` is set, otherwise local file.
   */
  practiceSource?: 'youtube' | 'local';
  /** Detected or user-selected original key for local uploads (pitch class only). */
  /** User-set key for pitch shift / playback display (`C major`, `Am`, …). */
  localOriginalKey?: SongKey;
  /** Which timing target the Practice rail is editing (default: song; see ADR 0008). */
  metronomeTimingScope?: StanzaMetronomeTimingScope;
  /** User preference: attempt synced clicks while playing (requires tempo calibration). */
  metronomeEnabled?: boolean;
  /**
   * Linear metronome click level 0–1 (default 1). Multiplies the engine's downbeat/off-beat ratio
   * (see {@link useStanzaMetronomeSync}); this is the user-facing "Metronome" Mix slider.
   */
  metronomeGain?: number;
  /** Mute the metronome from the Mix without disabling its calibration. */
  metronomeMuted?: boolean;
  /**
   * Playback speed for this song, as a media `playbackRate` multiplier (1 = normal).
   *
   * Per-song, not global: the speed you need for a fast passage belongs to that song, and it was
   * previously React state only — `applyPlaybackRate` set the media element and `setPlayback`, and
   * nothing wrote it anywhere. Every reload silently reset it to 1, which reads as "my settings did
   * not save".
   *
   * Absent means 1, so rows written before this field keep their meaning with no migration.
   */
  playbackRate?: number;
  /**
   * "Add drums" master switch (see ADR 0009). When true, the drums panel renders below the
   * metronome strip. {@link drumPattern} stores the user's Darbuka notation for this song.
   */
  drumsEnabled?: boolean;
  /** Darbuka-style notation for the whole-song drum groove (synced via Drive `progress.json`). */
  drumPattern?: string;
  /** Per-section drum pattern overrides keyed by stable segment id. Sections inherit {@link drumPattern} until overridden. */
  drumPatternBySegmentId?: Record<string, string>;
  /** Linear drums level 0–1 (default 0.7). Global only. */
  drumsGain?: number;
  /** Mute the drum groove from the Mix without disabling the pattern or calibration. */
  drumsMuted?: boolean;
  /**
   * Sections the user marked to skip during forward playback (e.g. instrumental breaks while
   * practicing vocals). Keyed by stable segment id from `deriveSegments`. Crossing into a
   * skipped section auto-advances to the next non-skipped start; manual scrubs are unaffected.
   */
  skippedBySegmentId?: Record<string, true>;
  /**
   * `markerId → deletedAt` (ms). Lets the Drive merge express section DELETION, which a per-id
   * union cannot. Without it the merge fell back to "whichever side has more markers wins", so a
   * delete was undone by any device that still had the section, and concurrent edits on the
   * smaller side were discarded. See `stanzaMarkerTombstones.ts`.
   */
  deletedMarkerIds?: Record<string, number>;
  /** `markerId → restoredAt` (ms): a snapshot restore brought it back, so an older delete is void. */
  restoredMarkerIds?: Record<string, number>;
  /** When each tempo or section drum pattern was last edited (`shared/drive/fieldEditClocks.ts`). */
  fieldEditedAt?: FieldClocks;
  /**
   * Device-local cached Find-the-Beat analysis for uploaded media (not synced to Drive).
   * See ADR 0013.
   */
  analysisCache?: PersistedAnalysisBundle;
}

export interface StanzaTake {
  id: string;
  songId: string;
  segmentId: string;
  blob: Blob;
  isGuided: boolean;
  createdAt: number;
}

export type StanzaDriveUndoSnapshotTrigger =
  | 'manual-backup'
  | 'pre-pull'
  | 'pre-restore'
  | 'pre-merge'
  | 'history-recovery';

export interface StanzaDriveUndoSnapshotRow {
  id?: number;
  createdAt: number;
  label: string;
  trigger: StanzaDriveUndoSnapshotTrigger;
  envelopeJson: string;
}

export class StanzaDB extends Dexie {
  songs!: Table<StanzaSong, string>;
  takes!: Table<StanzaTake, string>;
  undoSnapshots!: Table<StanzaDriveUndoSnapshotRow, number>;

  constructor() {
    /*
     * No optimistic query cache. Dexie's cache paints a write before it commits and orders those
     * writes by when each REQUEST was issued, but IndexedDB commits in TRANSACTION order. When a
     * background read-modify-write (`Table.update`) opens first and an undo's `put` issues first,
     * the live query ends on the update's row while the database holds the undo's — the beat grid
     * and click then stuck on the undone Beat 1 until reload. With the cache off, every live query
     * re-reads after commit. Covered by `stanzaDbLiveQueryConsistency.test.ts`.
     */
    super('stanza-practice', { cache: 'disabled' });
    this.version(1).stores({
      songs: 'id, updatedAt, title, ytId',
      takes: 'id, songId, segmentId, createdAt, isGuided',
    });
    this.version(2).stores({
      songs: 'id, updatedAt, title, ytId',
      takes: 'id, songId, segmentId, createdAt, isGuided',
    });
    this.version(3).stores({
      songs: 'id, updatedAt, title, ytId, driveSourceFileId',
      takes: 'id, songId, segmentId, createdAt, isGuided',
    });
    this.version(4).stores({
      songs: 'id, updatedAt, title, ytId, driveSourceFileId',
      takes: 'id, songId, segmentId, createdAt, isGuided',
    });
    this.version(5).stores({
      songs: 'id, updatedAt, title, ytId, driveSourceFileId',
      takes: 'id, songId, segmentId, createdAt, isGuided',
    });
    this.version(6).stores({
      songs: 'id, updatedAt, title, ytId, driveSourceFileId',
      takes: 'id, songId, segmentId, createdAt, isGuided',
    });
    this.version(7).stores({
      songs: 'id, updatedAt, title, ytId, driveSourceFileId',
      takes: 'id, songId, segmentId, createdAt, isGuided',
    });
    this.version(8).stores({
      songs: 'id, updatedAt, title, ytId, driveSourceFileId',
      takes: 'id, songId, segmentId, createdAt, isGuided',
      undoSnapshots: '++id, createdAt',
    });
    this.version(9).stores({
      songs: 'id, updatedAt, title, ytId, driveSourceFileId',
      takes: 'id, songId, segmentId, createdAt, isGuided',
      undoSnapshots: '++id, createdAt',
    });
    // Dexie holds every other query until this resolves, so nothing reads or syncs the old row.
    this.on('ready', (db) => replayPendingStanzaEdits(db));
  }
}

export const stanzaDb = new StanzaDB();
