import { describe, expect, it } from 'vitest';
import type { DriveFileContentFingerprint } from '../../shared/drive/driveFetch';
import type { EncoreDriveFileRef } from './encoreDriveFileRefs';
import { groupFingerprintsIntoDuplicates } from './driveDuplicateDetection';

function fp(
  rawId: string,
  mediaId: string,
  md5: string,
  name: string,
  createdTime: string,
): DriveFileContentFingerprint {
  return {
    id: rawId,
    mediaFileId: mediaId,
    name,
    md5Checksum: md5,
    size: '1000',
    createdTime,
    isShortcutRow: false,
  };
}

describe('groupFingerprintsIntoDuplicates', () => {
  it('groups files with the same md5 into one duplicate set', () => {
    const refs: EncoreDriveFileRef[] = [
      { fileId: 'raw-a', label: 'Song · Chart', songId: 's1' },
      { fileId: 'raw-b', label: 'Song · Recording', songId: 's1' },
    ];
    const rawToFingerprint = new Map<string, DriveFileContentFingerprint>([
      ['raw-a', fp('raw-a', 'media-a', 'abc', 'Chart.pdf', '2024-01-01T00:00:00Z')],
      ['raw-b', fp('raw-b', 'media-b', 'abc', 'Chart (1).pdf', '2024-02-01T00:00:00Z')],
    ]);
    const groups = groupFingerprintsIntoDuplicates(refs, rawToFingerprint);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.members.every((m) => Array.isArray(m.allRefs))).toBe(true);
    expect(groups[0]?.canonicalMediaFileId).toBe('media-a');
    expect(groups[0]?.members).toHaveLength(2);
    expect(groups[0]?.fileIdsToTrash).toContain('media-b');
    expect(groups[0]?.members[0]?.allRefs).toHaveLength(1);
    expect(groups[0]?.members[1]?.allRefs).toHaveLength(1);
  });

  it('returns no groups when md5 differs', () => {
    const refs: EncoreDriveFileRef[] = [{ fileId: 'a', label: 'A' }];
    const rawToFingerprint = new Map<string, DriveFileContentFingerprint>([
      ['a', fp('a', 'm1', 'one', 'a.pdf', '2024-01-01T00:00:00Z')],
    ]);
    expect(groupFingerprintsIntoDuplicates(refs, rawToFingerprint)).toHaveLength(0);
  });

  it('never populates fileIdsToTrash from a name-stem fallback key when md5 is absent', () => {
    const refs: EncoreDriveFileRef[] = [
      { fileId: 'doc-1', label: 'Song A · Chart', songId: 's1' },
      { fileId: 'doc-2', label: 'Song B · Chart', songId: 's2' },
    ];
    const rawToFingerprint = new Map<string, DriveFileContentFingerprint>([
      [
        'doc-1',
        {
          id: 'doc-1',
          mediaFileId: 'doc-1',
          name: 'Chart.pdf',
          size: '1000',
          mimeType: 'application/pdf',
          createdTime: '2024-01-01T00:00:00Z',
          isShortcutRow: false,
        },
      ],
      [
        'doc-2',
        {
          id: 'doc-2',
          mediaFileId: 'doc-2',
          name: 'Chart (1).pdf',
          size: '1000',
          mimeType: 'application/pdf',
          createdTime: '2024-02-01T00:00:00Z',
          isShortcutRow: false,
        },
      ],
    ]);

    const groups = groupFingerprintsIntoDuplicates(refs, rawToFingerprint);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.key).toMatch(/^name:/);
    expect(groups[0]?.fileIdsToTrash).toEqual([]);
  });
});
