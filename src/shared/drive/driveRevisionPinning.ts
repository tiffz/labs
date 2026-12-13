import {
  driveListRevisions,
  driveUpdateRevisionKeepForever,
  type DriveRevisionRow,
} from './driveFetch';

/** Keep this many daily pinned revisions (~1 week of dense overwrite recovery). */
export const LABS_DAILY_PINNED_REVISION_RETENTION = 7;

function utcDayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function pinStorageKey(fileId: string): string {
  return `labs.drive.dailyPinDay:${fileId}`;
}

function readLastPinnedDay(fileId: string): string | null {
  try {
    return window.localStorage.getItem(pinStorageKey(fileId));
  } catch {
    return null;
  }
}

function writeLastPinnedDay(fileId: string, day: string): void {
  try {
    window.localStorage.setItem(pinStorageKey(fileId), day);
  } catch {
    /* ignore quota */
  }
}

function sortRevisionsNewestFirst(rows: DriveRevisionRow[]): DriveRevisionRow[] {
  return [...rows].sort((a, b) => {
    const at = a.modifiedTime ?? '';
    const bt = b.modifiedTime ?? '';
    return bt.localeCompare(at);
  });
}

/**
 * Once per UTC day after a successful progress/repertoire write, pin the newest revision
 * (`keepForever`) and unpin pins older than {@link LABS_DAILY_PINNED_REVISION_RETENTION} days.
 * Best-effort: failures never fail the sync write.
 */
export async function maybePinDailyDriveFileRevision(
  accessToken: string,
  fileId: string,
): Promise<{ pinned: boolean; reason: string }> {
  const day = utcDayKey();
  if (readLastPinnedDay(fileId) === day) {
    return { pinned: false, reason: 'already-pinned-today' };
  }

  try {
    const revisions = sortRevisionsNewestFirst(await driveListRevisions(accessToken, fileId));
    const newest = revisions.find((row) => row.id?.trim());
    if (!newest?.id) {
      return { pinned: false, reason: 'no-revision' };
    }

    if (!newest.keepForever) {
      await driveUpdateRevisionKeepForever(accessToken, fileId, newest.id, true);
    }

    const cutoff = Date.now() - LABS_DAILY_PINNED_REVISION_RETENTION * 24 * 60 * 60 * 1000;
    for (const row of revisions) {
      if (!row.id || row.id === newest.id || !row.keepForever) continue;
      const modified = row.modifiedTime ? Date.parse(row.modifiedTime) : NaN;
      if (!Number.isFinite(modified) || modified >= cutoff) continue;
      await driveUpdateRevisionKeepForever(accessToken, fileId, row.id, false);
    }

    writeLastPinnedDay(fileId, day);
    return { pinned: true, reason: 'pinned' };
  } catch {
    return { pinned: false, reason: 'error' };
  }
}
