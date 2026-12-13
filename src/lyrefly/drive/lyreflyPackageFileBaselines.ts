/**
 * The Drive version of each project-package text file that this device's local data includes.
 *
 * A package is many small files (`project.json`, `layout.json`, `pages/{id}/node.json`, …) that
 * each device rewrites whole from its own database. Writing one over a version this device never
 * merged throws away whatever another device saved there (red-team #26). So a device records the
 * `modifiedTime` of every file it downloads and merges, or writes itself, and may overwrite a file
 * only while Drive still holds that version.
 *
 * `modifiedTime`, not the etag, for the same reason as `labsDriveWriteBaseline.ts`: reads never
 * move it, and `files.list` returns it, so a download can record it without a request per file.
 *
 * Kept in memory as well as localStorage. If storage is full or blocked, a download could not
 * record what it merged, and every later write would be refused for the rest of the session.
 */
const STORAGE_KEY = 'labs_lyrefly_package_file_baselines_v1';

export type LyreflyPackageFileBaseline = { fileId: string; modifiedTime: string };

const memory = new Map<string, LyreflyPackageFileBaseline>();

function key(projectId: string, relativePath: string): string {
  return `${projectId}/${relativePath}`;
}

function isBaseline(value: unknown): value is LyreflyPackageFileBaseline {
  const v = value as Partial<LyreflyPackageFileBaseline> | null;
  return typeof v?.fileId === 'string' && typeof v.modifiedTime === 'string';
}

function readStored(): Record<string, LyreflyPackageFileBaseline> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, LyreflyPackageFileBaseline>) : {};
  } catch {
    return {};
  }
}

function writeStored(all: Record<string, LyreflyPackageFileBaseline>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* storage full or blocked: the in-memory copy still holds it for this session */
  }
}

/**
 * The version this device last merged or wrote, or `undefined` when it never has. Memory wins over
 * storage: storage can hold an older entry when a later write to it failed.
 */
export function readLyreflyPackageFileBaseline(
  projectId: string,
  relativePath: string,
): LyreflyPackageFileBaseline | undefined {
  const k = key(projectId, relativePath);
  const inMemory = memory.get(k);
  if (inMemory) return inMemory;
  const stored = readStored()[k];
  return isBaseline(stored) ? stored : undefined;
}

/**
 * Record the versions local now includes. A file with no known `modifiedTime` is forgotten
 * instead of trusted. `replaceProject` (a full download) first drops every older record for the
 * project, so files no longer on Drive do not pile up.
 */
export function recordLyreflyPackageFileBaselines(
  projectId: string,
  entries: ReadonlyArray<{ relativePath: string; fileId: string; modifiedTime: string | undefined }>,
  options: { replaceProject?: boolean } = {},
): void {
  if (entries.length === 0 && !options.replaceProject) return;
  const all = readStored();
  if (options.replaceProject) {
    const prefix = key(projectId, '');
    for (const k of Object.keys(all)) if (k.startsWith(prefix)) delete all[k];
    for (const k of [...memory.keys()]) if (k.startsWith(prefix)) memory.delete(k);
  }
  for (const { relativePath, fileId, modifiedTime } of entries) {
    const k = key(projectId, relativePath);
    if (modifiedTime) {
      const entry = { fileId, modifiedTime };
      memory.set(k, entry);
      all[k] = entry;
    } else {
      memory.delete(k);
      delete all[k];
    }
  }
  writeStored(all);
}

/** Test seam: forget every in-memory baseline (each test clears storage itself). */
export function resetLyreflyPackageFileBaselinesForTests(): void {
  memory.clear();
}
