import { describe, expect, it } from 'vitest';
import { mergeStanzaRicherSongMetadataWithReport } from './stanzaSongMetadataMerge';
import {
  STANZA_SONG_MERGE_POLICY,
  STANZA_SONG_MERGED_FIELDS,
  type StanzaSongMergedField,
} from './stanzaSongMergePolicy';
import type { StanzaSong } from '../db/stanzaDb';
import { mergeDriveRowsIntoLocalLibrary } from '../drive/stanzaDriveMerge';
import type { StanzaSongDriveRow } from '../drive/stanzaDriveEnvelope';

/**
 * Field-coverage contract for the song merge.
 *
 * `mergeStanzaRicherSongMetadataWithReport` starts from `{ ...local }` and then hand-enumerates
 * the fields it resolves. Any field NOT in that list silently keeps the local value forever —
 * remote edits to it are dropped with no error, no conflict prompt, and nothing in the merge
 * report. That is invisible partial sync: "some parts of songs sync and others don't".
 *
 * Two fields were missing when this test was written, both verified against the shipped code:
 *
 *  - `driveMainMediaBytesFingerprint` — drives `mainMediaNeedsDriveUpload`. A device that adopts
 *    the remote `driveSourceFileId` (which IS merged) but keeps its own empty fingerprint
 *    concludes the bytes need uploading, re-uploads them, and trashes the file the other device
 *    just made — with the trash step wrapped in a swallowed catch. That is the duplicate-file
 *    churn the owner reported.
 *  - `encoreSongId` — the Encore federation link (ADR 0007) never reaches a second device.
 *
 * `ytId` is deliberately NOT merged: the YouTube tombstone guard in `stanzaDriveMerge` only runs
 * on the remote-only branch, so on the merge path local-wins is the only thing stopping a
 * removed video from being resurrected by a stale remote row. See the policy entry.
 */

function song(overrides: Partial<StanzaSong> = {}): StanzaSong {
  return {
    id: 's1',
    ytId: null,
    title: 'Song',
    markers: [],
    stats: {},
    updatedAt: 1000,
    ...overrides,
  } as StanzaSong;
}

/** A distinguishable value per merged field. The type makes a missing one a compile error. */
const REMOTE_VALUES: Required<Pick<StanzaSong, StanzaSongMergedField>> = {
  title: 'Remote title',
  markers: [{ id: 'm1', time: 3, label: 'Remote section' }],
  stats: { seg: { playCount: 4 } } as unknown as StanzaSong['stats'],
  updatedAt: 20,
  driveSourceFileId: 'remote-file',
  encoreSongId: 'remote-encore',
  driveMainMediaBytesFingerprint: 'remote-fp',
  localMediaFingerprint: 'remote-media-fp',
  primaryGain: 0.33,
  primaryMuted: true,
  metronomeBySegmentId: { seg: { bpm: 91 } } as unknown as Required<StanzaSong>['metronomeBySegmentId'],
  metronomeSongCalibration: { bpm: 92 } as unknown as Required<StanzaSong>['metronomeSongCalibration'],
  localTransposeSemitones: 7,
  practiceSource: 'local',
  localOriginalKey: 'Am' as Required<StanzaSong>['localOriginalKey'],
  metronomeTimingScope: 'section',
  metronomeEnabled: true,
  metronomeGain: 0.42,
  metronomeMuted: true,
  drumsEnabled: true,
  drumPattern: 'K---K---K---K---',
  drumPatternBySegmentId: { seg: 'D---D---' },
  drumsGain: 0.21,
  drumsMuted: true,
  skippedBySegmentId: { seg: true },
  deletedMarkerIds: { gone: 15 },
  restoredMarkerIds: { back: 16 },
  fieldEditedAt: { metronomeSongCalibration: '2026-01-01T00:00:00.000Z' },
  playbackRate: 0.75,
};

/** Settings where the newer row's value replaces the older one, whatever the song's source. */
const LOCAL_VALUES = {
  primaryGain: 0.9,
  primaryMuted: false,
  localTransposeSemitones: -2,
  localOriginalKey: 'C major',
  metronomeTimingScope: 'song',
  metronomeGain: 0.8,
  metronomeMuted: false,
  drumPattern: 'T---T---',
  drumsGain: 0.6,
  drumsMuted: false,
  playbackRate: 1.25,
} as const;
const NEWEST_WINS_FIELDS = Object.keys(LOCAL_VALUES) as (keyof typeof LOCAL_VALUES)[];

/** One per way `stanzaDriveMerge` rebuilds a remote row. */
const SOURCES: { name: string; source: Partial<StanzaSong> }[] = [
  { name: 'YouTube song', source: { ytId: 'yt' } },
  { name: 'Drive-linked song', source: { driveSourceFileId: 'file-1' } },
  { name: 'keyless upload', source: { ytId: null } },
];

describe('song merge field coverage', () => {
  it('adopts the remote main-media bytes fingerprint so the file is not re-uploaded', () => {
    // Device B: has the same bytes, no fingerprint of its own, remote knows the upload already
    // happened. Without this, B re-uploads and trashes A's file.
    const local = song({ updatedAt: 10, localAudioBlob: new Blob(['x']) } as Partial<StanzaSong>);
    const remote = song({
      updatedAt: 20,
      driveSourceFileId: 'file-A',
      driveMainMediaBytesFingerprint: '1:audio/mpeg',
    });

    const merged = mergeStanzaRicherSongMetadataWithReport(local, remote).song;

    expect(merged.driveMainMediaBytesFingerprint).toBe('1:audio/mpeg');
  });

  it('does not let a remote fingerprint overwrite a newer local one', () => {
    const local = song({ updatedAt: 99, driveMainMediaBytesFingerprint: 'local-fp' });
    const remote = song({ updatedAt: 1, driveMainMediaBytesFingerprint: 'remote-fp' });

    const merged = mergeStanzaRicherSongMetadataWithReport(local, remote).song;

    expect(merged.driveMainMediaBytesFingerprint).toBe('local-fp');
  });

  it('propagates the Encore federation link to a device that lacks it', () => {
    const local = song({ updatedAt: 10 });
    const remote = song({ updatedAt: 20, encoreSongId: 'encore-123' });

    const merged = mergeStanzaRicherSongMetadataWithReport(local, remote).song;

    expect(merged.encoreSongId).toBe('encore-123');
  });

  it('keeps a locally-removed YouTube id removed', () => {
    // The merge path has no tombstone check; local-wins is the guard. If ytId ever becomes
    // `local.ytId ?? remote.ytId`, a stale remote row resurrects a video the user deleted.
    const local = song({ updatedAt: 20, ytId: null });
    const remote = song({ updatedAt: 99, ytId: 'dQw4w9WgXcQ' });

    const merged = mergeStanzaRicherSongMetadataWithReport(local, remote).song;

    expect(merged.ytId).toBeNull();
  });

  it('every StanzaSong field has a recorded merge disposition', () => {
    // The `satisfies Record<keyof StanzaSong, ...>` on the policy is the real enforcement — it is
    // a COMPILE error to add a field without classifying it. This asserts the runtime table is
    // not empty and that the three dispositions are the only ones in use.
    const dispositions = new Set(Object.values(STANZA_SONG_MERGE_POLICY));
    expect(dispositions.size).toBeGreaterThan(0);
    for (const d of dispositions) {
      expect(['merged', 'local-only', 'local-blob']).toContain(d);
    }
  });

  it('has a remote value for every field marked `merged`', () => {
    // The sweeps below used to SKIP a field with no sentinel, so `deletedMarkerIds` and
    // `playbackRate` were classified `merged`, never checked, and never merged.
    expect(Object.keys(REMOTE_VALUES).sort()).toEqual([...STANZA_SONG_MERGED_FIELDS].sort());
  });

  it.each(STANZA_SONG_MERGED_FIELDS)('the richer merge adopts a remote `%s`', (field) => {
    const local = song({ updatedAt: 10 });
    const remote = song({ updatedAt: 20, [field]: REMOTE_VALUES[field] });

    const merged = mergeStanzaRicherSongMetadataWithReport(local, remote).song;

    expect(merged[field]).toEqual(REMOTE_VALUES[field]);
  });

  /*
   * The same sweep through the entry point a Drive pull calls. The richer merge alone is the wrong
   * thing to measure: when the remote row is newer, `mergeDriveRowsIntoLocalLibrary` first rebuilds
   * it as a `StanzaSong`, and any field that rebuild drops never reaches the richer merge at all.
   */
  describe.each(SOURCES)('Drive pull, $name', ({ source }) => {
    it.each(STANZA_SONG_MERGED_FIELDS)('a newer remote row delivers `%s`', (field) => {
      const local = song({ updatedAt: 10, ...source });
      const remote = song({ updatedAt: 20, ...source, [field]: REMOTE_VALUES[field] });

      const { nextRows } = mergeDriveRowsIntoLocalLibrary([local], [remote as StanzaSongDriveRow]);

      expect(nextRows).toHaveLength(1);
      expect(nextRows[0][field]).toEqual(REMOTE_VALUES[field]);
    });

    it('a row new to this device arrives with every merged field', () => {
      // `driveSourceFileId` would turn the other two sources into Drive-linked rows.
      const values: Partial<StanzaSong> = { ...REMOTE_VALUES };
      delete values.driveSourceFileId;
      const remote = song({ ...values, ...source });

      const { nextRows } = mergeDriveRowsIntoLocalLibrary([], [remote as StanzaSongDriveRow]);

      expect(nextRows).toHaveLength(1);
      expect(nextRows[0]).toMatchObject({ ...values, ...source });
    });

    it.each(NEWEST_WINS_FIELDS)('a newer remote `%s` replaces the local one', (field) => {
      const local = song({ updatedAt: 10, ...source, [field]: LOCAL_VALUES[field] });
      const remote = song({ updatedAt: 20, ...source, [field]: REMOTE_VALUES[field] });

      const { nextRows } = mergeDriveRowsIntoLocalLibrary([local], [remote as StanzaSongDriveRow]);

      expect(nextRows[0][field]).toEqual(REMOTE_VALUES[field]);
    });
  });
});

describe('playbackRate', () => {
  it('is merged, not local-only', () => {
    // Per-song practice setting, like the mix gains: the speed you need for a hard passage belongs
    // to the song, not to the laptop you set it on. It was React state only until 2026-09-07 and
    // reset to 1x on every reload, which read as "my settings did not save".
    expect(STANZA_SONG_MERGE_POLICY.playbackRate).toBe('merged');
  });
});
