// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  buildZineboxDriveEnvelope,
  parseZineboxDriveEnvelope,
  serializeZineboxDriveEnvelope,
  ZINEBOX_DRIVE_APP_ID,
} from './zineboxDriveEnvelope';
import { removedComics } from './zineboxDriveTombstones';

describe('zineboxDriveEnvelope', () => {
  it('round-trips through serialize and parse', () => {
    const envelope = buildZineboxDriveEnvelope({
      comics: [
        {
          id: 'c1',
          title: 'Test zine',
          source: 'Local',
          fileId: 'c1',
          coverThumbnailBase64: 'data:image/png;base64,',
          readStatus: 'unread',
          progressPercentage: 0,
        },
      ],
      collections: [],
    });
    const json = serializeZineboxDriveEnvelope(envelope);
    const parsed = parseZineboxDriveEnvelope(json);
    expect(parsed.app).toBe(ZINEBOX_DRIVE_APP_ID);
    expect(parsed.comics).toHaveLength(1);
    expect(parsed.comics[0]?.title).toBe('Test zine');
  });

  it('includes deletedComicIds when tombstones are present', () => {
    removedComics.record(['deleted-1'], '2026-01-01T00:00:00.000Z');
    const envelope = buildZineboxDriveEnvelope({ comics: [], collections: [] });
    expect(envelope.deletedComicIds).toHaveLength(1);
    expect(envelope.deletedComicIds?.[0]?.id).toBe('deleted-1');
  });

  it('rejects backups from other apps', () => {
    const envelope = buildZineboxDriveEnvelope({ comics: [], collections: [] });
    const wrongApp = { ...envelope, app: 'gesture' as typeof ZINEBOX_DRIVE_APP_ID };
    expect(() => parseZineboxDriveEnvelope(JSON.stringify(wrongApp))).toThrow(/not from Zine Box/);
  });
});
