import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { encoreDb, patchSyncMeta } from '../db/encoreDb';
import { saveLibraryRows } from '../db/libraryWrites';
import { driveCreateShortcut } from './driveFetch';
import { buildSongAttachmentDriveName, reorganizeAllSongAttachments } from './songAttachmentOrganize';
import { FOLDERS, testSong } from './test/encoreSyncTab';

vi.mock('./driveFetch', () => ({
  driveGetFileMetadata: vi.fn(async (_token: string, id: string) => ({ id, name: 'Chart.pdf', parents: ['outside'] })),
  driveCreateShortcut: vi.fn(async () => ({ id: 'shortcut' })),
  driveMoveFile: vi.fn(),
  driveRenameFile: vi.fn(),
}));

describe('buildSongAttachmentDriveName', () => {
  it('uses title, artist, and extension for charts without a key', () => {
    expect(
      buildSongAttachmentDriveName(
        { title: 'Hello', artist: 'World', performanceKey: undefined },
        { kind: 'chart' },
        '.pdf',
      ),
    ).toBe('Hello - World.pdf');
  });

  it('appends performance key for charts when set', () => {
    expect(
      buildSongAttachmentDriveName(
        { title: 'Song', artist: 'Artist', performanceKey: 'A major' },
        { kind: 'chart' },
        '.pdf',
      ),
    ).toBe('Song - Artist - A major.pdf');
  });

  it('does not append key for recordings', () => {
    expect(
      buildSongAttachmentDriveName(
        { title: 'A', artist: 'B', performanceKey: 'C major' },
        { kind: 'recording' },
        '.m4a',
      ),
    ).toBe('A - B.m4a');
  });

  it('does not append key for backing tracks', () => {
    expect(
      buildSongAttachmentDriveName(
        { title: 'A', artist: 'B', performanceKey: 'C major' },
        { kind: 'backing' },
        '.mp3',
      ),
    ).toBe('A - B.mp3');
  });
});

describe('reorganizeAllSongAttachments', () => {
  it('keeps the title that somebody saves on one song while it works on another', async () => {
    await patchSyncMeta(FOLDERS);
    const [first, second] = ['s1', 's2'].map((id) =>
      testSong(id, 'Start', { attachments: [{ kind: 'chart', driveFileId: `chart-${id}` }] }),
    );
    await encoreDb.songs.bulkPut([first!, second!]);
    vi.mocked(driveCreateShortcut).mockImplementationOnce(async () => {
      await saveLibraryRows({ songs: [{ from: second!, to: { ...second!, title: 'Saved meanwhile' } }] });
      return { id: 'shortcut' };
    });

    expect(await reorganizeAllSongAttachments('tok')).toMatchObject({ shortcutsCreated: 2, errors: 0 });

    expect(await encoreDb.songs.get('s2')).toMatchObject({
      title: 'Saved meanwhile',
      attachments: [{ driveFileId: 'chart-s2', encoreShortcutDriveFileId: 'shortcut' }],
    });
  });
});
