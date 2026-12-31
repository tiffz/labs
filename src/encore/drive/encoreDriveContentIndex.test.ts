import { describe, expect, it } from 'vitest';
import type { DriveFileContentFingerprint } from '../../shared/drive/driveFetch';
import {
  fileUploadGroupKey,
  lookupEncoreDriveContentIndex,
  buildEncoreDriveContentIndex,
  registerFingerprintInEncoreDriveContentIndex,
} from './encoreDriveContentIndex';
import { contentFingerprintGroupKey } from './driveDuplicateDetection';

describe('encoreDriveContentIndex', () => {
  it('lookupEncoreDriveContentIndex matches by name and size key', () => {
    const file = new File(['x'], 'Chart.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'size', { value: 1000 });
    const key = fileUploadGroupKey(file);
    expect(key).toBeTruthy();
    const index = {
      [key!]: {
        driveFileId: 'drive-1',
        mediaFileId: 'drive-1',
        name: 'Chart.pdf',
        sampleLabels: ['My Song · Chart'],
      },
    };
    expect(lookupEncoreDriveContentIndex(index, file)?.driveFileId).toBe('drive-1');
  });

  it('buildEncoreDriveContentIndex keys by md5 when present', () => {
    const fp: DriveFileContentFingerprint = {
      id: 'a',
      mediaFileId: 'a',
      name: 'take.m4a',
      md5Checksum: 'deadbeef',
      size: '2000',
      isShortcutRow: false,
    };
    const key = contentFingerprintGroupKey(fp);
    const index = buildEncoreDriveContentIndex(
      [{ fileId: 'a', label: 'Song · Recording' }],
      new Map([['a', fp]]),
    );
    expect(key).toBe('md5:deadbeef:size:2000');
    expect(index[key!]?.driveFileId).toBe('a');
    expect(index[key!]?.sampleLabels).toContain('Song · Recording');
  });

  // A save writes only the difference, so an index that changes in place would never be saved.
  it('registerFingerprintInEncoreDriveContentIndex adds a label, and leaves the index it was given alone', () => {
    const fp = { id: 'a', mediaFileId: 'a', name: 'take.m4a', md5Checksum: 'md5', size: '2000', isShortcutRow: false };
    const before = registerFingerprintInEncoreDriveContentIndex({}, fp, 'Song · Recording');
    const after = registerFingerprintInEncoreDriveContentIndex(before, fp, 'Song · Chart');
    const key = contentFingerprintGroupKey(fp)!;
    expect(before[key]?.sampleLabels).toEqual(['Song · Recording']);
    expect(after[key]?.sampleLabels).toEqual(['Song · Recording', 'Song · Chart']);
  });
});
