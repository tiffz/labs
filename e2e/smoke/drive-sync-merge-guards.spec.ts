import { expect, test } from '../labsTest';
import { labsDriveAutoPushAllowed } from '../../src/shared/drive/labsDriveSyncGuard';
import { uniteWithFile, type Library } from '../../src/encore/drive/repertoireLibraryMerge';
import { mergeOriginalSongPreservingContent } from '../../src/encore/originals/drive/encoreOriginalsMerge';
import type { EncoreOriginalSong } from '../../src/encore/originals/types';
import { mergeLyreflySyncPayload } from '../../src/lyrefly/drive/lyreflyDriveMerge';
import type { LyreflySyncPayload } from '../../src/lyrefly/drive/lyreflyDriveEnvelope';
import { mergeZineboxSyncPayload } from '../../src/zinebox/drive/zineboxDriveMerge';
import type { ZineboxSyncPayload } from '../../src/zinebox/drive/zineboxDriveEnvelope';

/** Encore's library with one song that has one exercise, or none. */
function encoreLibrary(updatedAt: string, answers: string[] | null): Library {
  const startedAt = '2026-01-01T00:00:00.000Z';
  const run = { id: 'run-1', kind: 'characterNineQuestions' as const, status: 'draft' as const, startedAt, updatedAt };
  const song = { id: 's1', title: 'Because of You', artist: 'A', journalMarkdown: '', createdAt: startedAt, updatedAt };
  return {
    version: 1,
    exportedAt: updatedAt,
    songs: [{ ...song, practiceExerciseRuns: answers ? [{ ...run, answers }] : [] }],
    performances: [],
    venueCatalog: [],
    milestoneTemplate: [],
  };
}

/**
 * Drive sync merge / stewardship guards — runs merge + gate logic in Node (no live Drive / OAuth).
 * Complements unit tests; templates from docs/DRIVE_SYNC_DATA_LOSS_PREVENTION.md § Testing.
 */
test.describe('Drive sync merge guards', () => {
  test('empty device must not auto-push before pull or manual backup', () => {
    expect(labsDriveAutoPushAllowed(false, false)).toBe(false);
    expect(labsDriveAutoPushAllowed(true, false)).toBe(true);
    expect(labsDriveAutoPushAllowed(false, true)).toBe(true);
  });

  test('zinebox union merge drops tombstoned comics', () => {
    const local: ZineboxSyncPayload = { comics: [], collections: [] };
    const remote: ZineboxSyncPayload = {
      comics: [
        {
          id: 'deleted-comic',
          title: 'Gone',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        } as unknown as ZineboxSyncPayload['comics'][number],
      ],
      collections: [],
    };
    const { payload } = mergeZineboxSyncPayload(local, remote, {
      tombstoneComicIds: new Set(['deleted-comic']),
    });
    expect(payload.comics).toHaveLength(0);
  });

  test('lyrefly union merge drops tombstoned projects', () => {
    const local: LyreflySyncPayload = { projects: [] };
    const remote: LyreflySyncPayload = {
      projects: [
        {
          id: 'deleted-project',
          title: 'Gone',
          status: 'draft',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };
    const { payload } = mergeLyreflySyncPayload(local, remote, {
      tombstoneProjectIds: new Set(['deleted-project']),
    });
    expect(payload.projects).toHaveLength(0);
  });

  test('encore: an exercise that was cleared here does not come back from a file that older code has written', () => {
    const here = { ...encoreLibrary('2026-01-02T00:00:00.000Z', null), deletedExerciseRunIds: ['run-1'] };
    const { theirs } = uniteWithFile(here, encoreLibrary('2026-01-01T00:00:00.000Z', ['filled']));
    expect(theirs.songs[0]?.practiceExerciseRuns).toEqual([]);
  });

  test('encore originals content merge keeps filled lyrics over newer sparse remote', () => {
    const local: EncoreOriginalSong = {
      id: 's1',
      title: 'Song',
      key: 'C',
      tempo: 80,
      lyricsAndChords: '[C]Filled chart',
      takes: [],
      mainTakeId: null,
      history: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const remote: EncoreOriginalSong = {
      ...local,
      lyricsAndChords: '',
      tempo: 100,
      updatedAt: '2026-01-02T00:00:00.000Z',
    };
    const merged = mergeOriginalSongPreservingContent(local, remote);
    expect(merged.lyricsAndChords).toBe('[C]Filled chart');
    expect(merged.tempo).toBe(100);
  });

  test('encore: a newer copy without answers does not clobber the filled ones', () => {
    const filled = encoreLibrary('2026-01-01T00:00:00.000Z', ['filled']);
    const emptyAndNewer = encoreLibrary('2026-01-02T00:00:00.000Z', ['']);
    for (const { theirs } of [uniteWithFile(filled, emptyAndNewer), uniteWithFile(emptyAndNewer, filled)]) {
      expect(theirs.songs[0]?.practiceExerciseRuns).toMatchObject([{ answers: ['filled'] }]);
    }
  });
});
