import { DriveHttpError } from '../driveFetchErrors';

export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

export type InMemoryDriveFile = {
  id: string;
  name: string;
  parents: string[];
  mimeType: string;
  content: string;
  size: number;
  modifiedTime: string;
  version: number;
  trashed: boolean;
};

export type InMemoryDriveBeforePatchHook = {
  fileId: string;
  run: () => void;
};

/**
 * Faithful in-memory Google Drive fake shared across write-baseline tests (Lyrefly, Originals, etc.).
 *
 * Mirrors real Drive v3 behavior:
 * - Moves `modifiedTime` and increments `etag` on every write.
 * - Enforces HTTP `If-Match` (throws 412 when the etag no longer matches).
 * - Serves trashed files by id with `trashed: true` (real Drive only hides trashed files from
 *   `trashed=false` listings — it does NOT 404 them on `files.get` or `files.update`).
 */
export function createInMemoryDriveFake(options?: { idPrefix?: string }) {
  const idPrefix = options?.idPrefix ?? 'f';
  const files = new Map<string, InMemoryDriveFile>();
  let nextId = 0;
  let clock = 0;
  let beforePatch: InMemoryDriveBeforePatchHook | null = null;

  function tick(): string {
    clock += 1;
    return new Date(Date.UTC(2026, 11, 1, 0, 0, clock)).toISOString();
  }

  function etagOf(file: InMemoryDriveFile): string {
    return `"${file.id}-v${file.version}"`;
  }

  function addFile(
    name: string,
    parentId: string,
    mimeType: string,
    content = '',
    size = content.length,
    explicitId?: string,
  ): InMemoryDriveFile {
    nextId += 1;
    const id = explicitId ?? `${idPrefix}${nextId}`;
    const file: InMemoryDriveFile = {
      id,
      name,
      parents: parentId ? [parentId] : [],
      mimeType,
      content,
      size,
      modifiedTime: tick(),
      version: 1,
      trashed: false,
    };
    files.set(id, file);
    return file;
  }

  function saveContent(file: InMemoryDriveFile, content: string): InMemoryDriveFile {
    file.content = content;
    file.size = content.length;
    file.version += 1;
    file.modifiedTime = tick();
    return file;
  }

  function putFile(id: string, content: string, name = id, parentId = ''): InMemoryDriveFile {
    const existing = files.get(id);
    if (existing) return saveContent(existing, content);
    return addFile(name, parentId, 'application/json', content, content.length, id);
  }

  /** Real Drive serves a trashed file by id (flagged); only missing ids return 404. */
  function getById(id: string): InMemoryDriveFile {
    const file = files.get(id);
    if (!file) throw new DriveHttpError(`404 ${id}`, 404, '');
    return file;
  }

  function list(q: string): InMemoryDriveFile[] {
    const name = /name='((?:[^'\\]|\\.)*)'/.exec(q)?.[1]?.replace(/\\'/g, "'");
    const parent = /'([^']+)' in parents/.exec(q)?.[1];
    const foldersOnly = q.includes(`mimeType='${DRIVE_FOLDER_MIME}'`);
    return [...files.values()].filter(
      (f) =>
        !(f.trashed && q.includes('trashed=false')) &&
        (!parent || f.parents.includes(parent)) &&
        (name === undefined || f.name === name) &&
        (!foldersOnly || f.mimeType === DRIVE_FOLDER_MIME),
    );
  }

  function patchContent(id: string, body: string, ifMatch: string | undefined): {
    id: string;
    modifiedTime: string;
    etag: string;
  } {
    if (beforePatch && beforePatch.fileId === id) {
      const hook = beforePatch;
      beforePatch = null;
      hook.run();
    }
    const file = getById(id);
    if (ifMatch && ifMatch !== etagOf(file)) {
      throw new DriveHttpError('412 Precondition Failed', 412, '');
    }
    saveContent(file, body);
    return { id, modifiedTime: file.modifiedTime, etag: etagOf(file) };
  }

  function getMetadata(id: string): {
    id: string;
    modifiedTime: string;
    etag: string;
    size: string;
    trashed: boolean;
  } {
    const file = getById(id);
    return {
      id,
      modifiedTime: file.modifiedTime,
      etag: etagOf(file),
      size: String(file.size),
      trashed: file.trashed,
    };
  }

  function trash(id: string): void {
    getById(id).trashed = true;
  }

  function reset(): void {
    files.clear();
    nextId = 0;
    clock = 0;
    beforePatch = null;
  }

  return {
    files,
    tick,
    etagOf,
    addFile,
    saveContent,
    putFile,
    getById,
    list,
    patchContent,
    getMetadata,
    trash,
    reset,
    get beforePatch(): InMemoryDriveBeforePatchHook | null {
      return beforePatch;
    },
    set beforePatch(hook: InMemoryDriveBeforePatchHook | null) {
      beforePatch = hook;
    },
  };
}
