import type { ZineboxCollection, ZineboxComic } from '../types';
import { labsTombstoneFields, type LabsBroughtBack, type LabsTombstone } from '../../shared/drive/labsPortfolioDriveTombstones';
import { ZINEBOX_TOMBSTONES } from './zineboxDriveTombstones';

export const ZINEBOX_DRIVE_APP_ID = 'zinebox' as const;
export const ZINEBOX_DRIVE_COMICS_FOLDER = 'comics';

export type ZineboxSyncPayload = {
  comics: ZineboxComic[];
  collections: ZineboxCollection[];
};

export interface ZineboxDriveEnvelopeV1 {
  schemaVersion: 1;
  exportedAt: string;
  app: typeof ZINEBOX_DRIVE_APP_ID;
  comics: ZineboxComic[];
  collections: ZineboxCollection[];
  /** Comics removed on any device — prevents union merge from resurrecting deletes. */
  deletedComicIds?: LabsTombstone[];
  /** Stacks dissolved/deleted on any device — prevents union merge from resurrecting stacks. */
  deletedStackIds?: LabsTombstone[];
  /** Issues removed from a stack — prevents union merge from re-linking them. */
  removedStackMemberships?: LabsTombstone[];
  broughtBack?: LabsBroughtBack;
}

export function buildZineboxDriveEnvelope(payload: ZineboxSyncPayload): ZineboxDriveEnvelopeV1 {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: ZINEBOX_DRIVE_APP_ID,
    comics: payload.comics,
    collections: payload.collections,
    ...labsTombstoneFields(ZINEBOX_TOMBSTONES),
  };
}

export function serializeZineboxDriveEnvelope(envelope: ZineboxDriveEnvelopeV1): string {
  return JSON.stringify(envelope);
}

export function parseZineboxDriveEnvelope(json: string): ZineboxDriveEnvelopeV1 {
  const data = JSON.parse(json) as Partial<ZineboxDriveEnvelopeV1>;
  if (data.schemaVersion !== 1) throw new Error('Unsupported backup version.');
  if (data.app !== ZINEBOX_DRIVE_APP_ID) throw new Error('This backup is not from Zine Box.');
  if (!Array.isArray(data.comics)) throw new Error('Backup has no comic list.');
  if (!Array.isArray(data.collections)) throw new Error('Backup has no collection list.');
  if (typeof data.exportedAt !== 'string') throw new Error('Backup is missing a timestamp.');
  return data as ZineboxDriveEnvelopeV1;
}

export function envelopeToPayload(envelope: ZineboxDriveEnvelopeV1): ZineboxSyncPayload {
  return {
    comics: envelope.comics,
    collections: envelope.collections,
  };
}
