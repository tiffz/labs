/**
 * Projects whose Drive package is newer than what this device has applied.
 *
 * The gallery merge stamps the newest clock onto each local project row, so by the time the
 * package download runs, the local clock no longer says whether this device holds the remote
 * content. The merge records the gap here instead, and only a successful package apply clears it,
 * so a failed download is retried on the next sync rather than forgotten.
 */
const STORAGE_KEY = 'labs_lyrefly_pending_package_pulls_v1';

/**
 * Marks and clears made this session, which win over storage. A Drive write refused for a comic
 * marks it pending so the pull fetches it; if storage is full or blocked, that mark must still
 * hold, or every push for the rest of the session is refused again.
 */
const sessionMarks = new Map<string, boolean>();

function readStored(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function read(): Set<string> {
  const ids = readStored();
  for (const [id, pending] of sessionMarks) {
    if (pending) ids.add(id);
    else ids.delete(id);
  }
  return ids;
}

function write(ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    /* storage full or blocked: the next merge records the gap again */
  }
}

export function markLyreflyPackagePullPending(projectId: string): void {
  sessionMarks.set(projectId, true);
  const ids = read();
  write(ids);
}

export function isLyreflyPackagePullPending(projectId: string): boolean {
  return read().has(projectId);
}

export function clearLyreflyPackagePullPending(projectId: string): void {
  sessionMarks.set(projectId, false);
  write(read());
}

/** Test seam: forget this session's marks (each test clears storage itself). */
export function resetLyreflyPendingPackagePullsForTests(): void {
  sessionMarks.clear();
}

const BACKFILL_KEY = 'labs_lyrefly_pending_package_pulls_backfill_v1';

/**
 * Before pending pulls existed, a device that already held a comic skipped every later remote
 * edit to it. Mark every synced comic pending once so those missed edits are merged in; each mark
 * clears as its package applies, so a failed download is still retried.
 */
export function backfillLyreflyPackagePullsOnce(projectIds: readonly string[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.localStorage.getItem(BACKFILL_KEY)) return;
    const ids = read();
    for (const id of projectIds) ids.add(id);
    write(ids);
    window.localStorage.setItem(BACKFILL_KEY, new Date().toISOString());
  } catch {
    /* storage blocked: retry the backfill on the next sync */
  }
}
