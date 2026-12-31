/**
 * The Drive version a device last reconciled with, and the write precondition built on it.
 *
 * A device may overwrite `progress.json` only if the copy on Drive is still the one its local
 * state already includes. Checking against a freshly read etag proved nothing: a device that
 * pulled an hour ago read the current etag a moment before writing and overwrote everything
 * another device had saved in between (red-team #10).
 *
 * The baseline is Drive's `modifiedTime`, not its etag. Reads never move `modifiedTime`, and
 * the PATCH response returns the exact value for the version this device wrote, so the
 * baseline can never adopt a version this device has not seen.
 *
 * The HTTP `If-Match` uses the etag read just before the write, so nothing can land between the check
 * and the write. That is an extra: it is not known whether Drive sends an etag to a web page. Without
 * one, two devices can write in the same moment, and the later write replaces the earlier one.
 */

import { DriveHttpError } from './driveFetch';

/**
 * The version this device's local state includes. `null` means no pull, write or resolved
 * conflict this session has established one, so the next write must pull first.
 */
export type LabsDriveWriteBaseline = { modifiedTime: string | undefined } | null;

/**
 * The baseline at a version this device wrote or a conflict dialog showed. An unknown time
 * gives `null`, so the next write pulls first instead of switching the check off.
 */
export function labsDriveBaselineAt(modifiedTime: string | undefined): LabsDriveWriteBaseline {
  return modifiedTime ? { modifiedTime } : null;
}

/**
 * Drive moved past this device's baseline. Internal signal: the write path pulls, merges and
 * retries once, so callers only see it if that retry is refused too.
 */
export class LabsDriveRemoteChangedError extends Error {
  readonly appFolderName: string;

  constructor(appFolderName: string, message?: string) {
    super(
      message ??
        'Drive changed again while this device was saving. It will try again after your next edit.',
    );
    this.name = 'LabsDriveRemoteChangedError';
    this.appFolderName = appFolderName;
  }
}

/**
 * Drive moved, and the pull that should have merged it stopped for a conflict instead.
 * Writing now would overwrite the rows waiting for a choice, so the write is refused.
 */
export class LabsDriveRemoteNeedsReviewError extends Error {
  readonly appFolderName: string;

  constructor(appFolderName: string) {
    super('Drive has changes that need a choice before this device can save. Open your account menu to resolve.');
    this.name = 'LabsDriveRemoteNeedsReviewError';
    this.appFolderName = appFolderName;
  }
}

/**
 * True when the copy on Drive is not the version in `baseline`.
 *
 * When either side has no `modifiedTime` the answer is unknown. That returns false so the
 * write proceeds under the fresh-etag `If-Match`, the behaviour before this check existed;
 * failing closed would refuse every write forever, because a pull cannot supply the value.
 */
export function labsDriveRemoteMovedSinceBaseline(
  baseline: LabsDriveWriteBaseline,
  current: { modifiedTime?: string },
): boolean {
  if (baseline === null) return true;
  if (baseline.modifiedTime === undefined || current.modifiedTime === undefined) return false;
  return !sameInstant(baseline.modifiedTime, current.modifiedTime);
}

/** The PATCH response and `files.get` both report `modifiedTime`; compare instants, not spellings. */
function sameInstant(a: string, b: string): boolean {
  if (a === b) return true;
  const at = Date.parse(a);
  return Number.isFinite(at) && at === Date.parse(b);
}

/**
 * Run `writeOnce`; when Drive moved first (stale baseline or a 412), pull and merge, then
 * write once more. If the pull stopped for a conflict, refuse instead of writing over it.
 *
 * `reconcile` resolves true only when it merged Drive into local and advanced the baseline.
 */
export async function runLabsDriveWriteWithReconcile(opts: {
  appFolderName: string;
  writeOnce: () => Promise<void>;
  reconcile: () => Promise<boolean>;
}): Promise<void> {
  try {
    await opts.writeOnce();
  } catch (e) {
    const remoteMoved =
      e instanceof LabsDriveRemoteChangedError || (e instanceof DriveHttpError && e.status === 412);
    if (!remoteMoved) throw e;
    if (!(await opts.reconcile())) throw new LabsDriveRemoteNeedsReviewError(opts.appFolderName);
    await opts.writeOnce();
  }
}

/** Backup content with sorted keys, without the fields that move when nothing was edited. */
function backupContent(json: string, selfMovingFields: readonly string[]): string {
  return JSON.stringify(JSON.parse(json), (key, value: unknown) => {
    if (key === 'exportedAt' || key === 'syncMark' || selfMovingFields.includes(key)) return undefined;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)));
  });
}

/**
 * True when Drive already holds what `body` would save. Skip that write: it would only give Drive
 * a new version and export time, and the next edit on another device would then look like a clash.
 *
 * `baselineJson` is the file as of the write baseline, or null when that is unknown.
 */
export function labsDriveAlreadyHolds(
  baselineJson: string | null,
  body: string,
  selfMovingFields: readonly string[] = [],
): boolean {
  return (
    baselineJson !== null &&
    backupContent(baselineJson, selfMovingFields) === backupContent(body, selfMovingFields)
  );
}

/** The library changed between the read a merge used and its write-back. Nothing was written. */
export class LabsDriveLocalChangedError extends Error {
  constructor() {
    super('Your library changed while it synced. It will sync again shortly.');
    this.name = 'LabsDriveLocalChangedError';
  }
}

/**
 * Call first inside the transaction that writes a merge back. A row saved after the merge read the
 * library is not in the merge, so writing it back would erase that row.
 *
 * `basedOn` is what the merge read. Sync always passes it; only a caller that knows no edit can
 * land in between (a test) may leave it out.
 */
export function assertLabsDriveLocalUnchanged(live: unknown, basedOn: unknown): void {
  if (basedOn !== undefined && JSON.stringify(live) !== JSON.stringify(basedOn)) throw new LabsDriveLocalChangedError();
}

const MERGE_ATTEMPTS = 5;

/** Read, merge and write back. When an edit lands in between, merge again with it. A null merge writes nothing. */
export async function mergeLabsDriveIntoLocal<P, R extends { payload: P } | null>(opts: {
  read: () => Promise<P>;
  merge: (local: P) => R;
  write: (merged: P, basedOn: P) => Promise<void>;
}): Promise<R> {
  for (let attempt = 1; ; attempt += 1) {
    const local = await opts.read();
    const result = opts.merge(local);
    if (!result) return result;
    try {
      await opts.write(result.payload, local);
      return result;
    } catch (e) {
      if (!(e instanceof LabsDriveLocalChangedError) || attempt === MERGE_ATTEMPTS) throw e;
    }
  }
}
