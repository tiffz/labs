import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncorePerformance, EncoreSong } from '../types';
import { normalizeEncorePerformance, syncPerformanceLegacyVideoFields } from '../utils/performanceVideoModel';
import type { DriveDuplicateGroup } from './driveDuplicateDetection';

vi.mock('../../shared/drive/driveFetch', () => ({
  driveTrashFile: vi.fn(),
}));

vi.mock('./bootstrapFolders', () => ({
  ensureEncoreDriveLayout: vi.fn(async () => ({ rootFolderId: 'encore-root' })),
}));

vi.mock('../../shared/drive/driveAncestry', () => ({
  filterDriveFileIdsUnderAncestors: vi.fn(async (_token: string, ids: string[]) => ({
    allowed: ids,
    blocked: [] as string[],
  })),
}));

import { filterDriveFileIdsUnderAncestors } from '../../shared/drive/driveAncestry';
import { driveTrashFile } from '../../shared/drive/driveFetch';
import { encoreDb } from '../db/encoreDb';
import { applyEncoreDriveDuplicateDedup } from './driveDuplicateDedup';

const ISO = '2026-01-01T00:00:00.000Z';

function baseSong(overrides: Partial<EncoreSong> = {}): EncoreSong {
  return {
    id: 's1',
    title: 'Test',
    artist: 'Artist',
    journalMarkdown: '',
    createdAt: ISO,
    updatedAt: ISO,
    ...overrides,
  };
}

function duplicateGroup(): DriveDuplicateGroup {
  return {
    key: 'md5:abc',
    canonicalFileId: 'canonical',
    canonicalMediaFileId: 'canonical',
    members: [
      {
        fileId: 'raw-canonical',
        mediaFileId: 'canonical',
        name: 'Chart.pdf',
        referenceCount: 1,
        sampleRefs: [],
        allRefs: [],
      },
      {
        fileId: 'raw-dup',
        mediaFileId: 'dup-media',
        name: 'Chart (1).pdf',
        referenceCount: 1,
        sampleRefs: [],
        allRefs: [],
      },
    ],
    fileIdsToTrash: ['dup-media', 'raw-dup'],
  };
}

beforeEach(async () => {
  vi.clearAllMocks();
  await Promise.all([encoreDb.songs, encoreDb.performances].map((table) => table.clear()));
});

describe('applyEncoreDriveDuplicateDedup', () => {
  it('rewrites song and performance Drive ids to the canonical file and trashes extras', async () => {
    const song = baseSong({
      sheetMusicDriveFileId: 'dup-media',
      recordingDriveFileIds: ['raw-dup'],
      attachments: [
        {
          kind: 'chart',
          driveFileId: 'raw-dup',
          encoreShortcutDriveFileId: 'shortcut-dup',
        },
      ],
    });
    const performance: EncorePerformance = {
      id: 'p1',
      songId: 's1',
      date: '2026-01-15',
      venueTag: 'Club',
      createdAt: ISO,
      updatedAt: ISO,
      videoTargetDriveFileId: 'dup-media',
      videoShortcutDriveFileId: 'shortcut-dup',
    };

    await encoreDb.songs.put(song);
    await encoreDb.performances.put(performance);

    const result = await applyEncoreDriveDuplicateDedup('tok', [duplicateGroup()]);

    expect(result.songsUpdated).toBe(1);
    expect(result.performancesUpdated).toBe(1);
    expect(result.trashed).toBe(2);
    expect(result.trashErrors).toBe(0);

    const savedSong = await encoreDb.songs.get('s1');
    expect(savedSong?.sheetMusicDriveFileId).toBe('canonical');
    expect(savedSong?.recordingDriveFileIds).toEqual(['canonical']);
    expect(savedSong?.attachments?.[0]?.driveFileId).toBe('canonical');
    expect(savedSong?.attachments?.[0]?.encoreShortcutDriveFileId).toBeUndefined();

    const savedPerf = await encoreDb.performances.get('p1');
    expect(savedPerf?.videoTargetDriveFileId).toBe('canonical');
    expect(savedPerf?.videoShortcutDriveFileId).toBeUndefined();

    expect(filterDriveFileIdsUnderAncestors).toHaveBeenCalledWith(
      'tok',
      expect.arrayContaining(['dup-media', 'raw-dup']),
      new Set(['encore-root']),
    );
    expect(driveTrashFile).toHaveBeenCalledWith('tok', 'dup-media');
    expect(driveTrashFile).toHaveBeenCalledWith('tok', 'raw-dup');
  });

  it('also changes the list of videos, or the next save would point to the file in the trash again', async () => {
    const video = { id: 'v1', videoTargetDriveFileId: 'dup-media', createdAt: ISO };
    await encoreDb.performances.put({
      id: 'p1',
      songId: 's1',
      date: '2026-01-15',
      venueTag: 'Club',
      createdAt: ISO,
      updatedAt: ISO,
      videos: [video, { ...video, id: 'v2', videoTargetDriveFileId: 'another-video' }],
      primaryVideoId: 'v1',
      videoTargetDriveFileId: 'dup-media',
    });

    await applyEncoreDriveDuplicateDedup('tok', [duplicateGroup()]);

    const saved = (await encoreDb.performances.get('p1'))!;
    const savedAgain = syncPerformanceLegacyVideoFields(normalizeEncorePerformance(saved));
    expect(savedAgain.videos?.map((v) => v.videoTargetDriveFileId)).toEqual(['canonical', 'another-video']);
    expect(savedAgain.videoTargetDriveFileId).toBe('canonical');
  });

  it('does not trash duplicates outside the Encore_App tree', async () => {
    vi.mocked(filterDriveFileIdsUnderAncestors).mockResolvedValueOnce({
      allowed: [],
      blocked: ['dup-media', 'raw-dup'],
    });

    const result = await applyEncoreDriveDuplicateDedup('tok', [duplicateGroup()]);

    expect(result.trashed).toBe(0);
    expect(driveTrashFile).not.toHaveBeenCalled();
  });

  it('returns zeros when there is nothing to replace', async () => {
    const result = await applyEncoreDriveDuplicateDedup('tok', []);

    expect(result).toEqual({
      songsUpdated: 0,
      performancesUpdated: 0,
      trashed: 0,
      trashErrors: 0,
    });
    expect(driveTrashFile).not.toHaveBeenCalled();
  });
});
