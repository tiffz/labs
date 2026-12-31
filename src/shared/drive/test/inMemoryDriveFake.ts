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
 *
 * `now` sets Drive's clock, for code that compares its own times with Drive's. Without it, Drive
 * starts on 1 December 2026 and moves one second per write.
 *
 * To run an app's real `driveFetch.ts` against it, use `serveInMemoryDrive`.
 */
export function createInMemoryDriveFake(options?: { idPrefix?: string; now?: () => number }) {
  const idPrefix = options?.idPrefix ?? 'f';
  const files = new Map<string, InMemoryDriveFile>();
  let nextId = 0;
  let clock = 0;
  let beforePatch: InMemoryDriveBeforePatchHook | null = null;

  function tick(): string {
    clock += 1;
    if (!options?.now) return new Date(Date.UTC(2026, 11, 1, 0, 0, clock)).toISOString();
    clock = Math.max(options.now(), clock);
    return new Date(clock).toISOString();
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

export type InMemoryDriveFake = ReturnType<typeof createInMemoryDriveFake>;

export type InMemoryDriveRequest = {
  method: string;
  fileId: string;
  /** True for a request that reads or writes the file's content, not only its metadata. */
  content: boolean;
  status: number;
};

export type CutConnection = 'now' | 'before a write' | 'once the next request has landed';

/** When an interruption runs: before Drive gets the request, or between its answer and the app. */
export type InterruptionTime = 'before it lands' | 'before its answer arrives';

/** What becomes of one request. A tab that has closed waits for no answer. */
export type RequestFate = 'answered' | 'lost' | 'landed, answer lost' | 'lands late' | 'lands late, nobody waits';

/**
 * Answers `fetch` from an in-memory Drive, so a test can run an app's whole sync, `driveFetch.ts`
 * included: `vi.stubGlobal('fetch', served.fetch)`. It knows files by id (metadata, content and content
 * writes), lists of files, and new folders and JSON files.
 *
 * Nobody has seen yet whether Drive lets a page read its ETag, so a sync has to be right both ways.
 * Run its tests with `etagReadable` true and false.
 */
export function serveInMemoryDrive(
  drive: InMemoryDriveFake,
  options: {
    etagReadable: boolean;
    /** Holds each request until the test says what becomes of it. */
    decide?: (request: { accessToken: string; method: string }) => Promise<RequestFate>;
  },
) {
  const requests: InMemoryDriveRequest[] = [];
  const late: (() => void)[] = [];
  let interruption: { requestsLeft: number; run: () => Promise<void>; when: InterruptionTime } | null = null;
  let connection: 'up' | 'down' | CutConnection = 'up';

  /** A new folder, or a new JSON file that comes with its content. */
  function create(body: string): Response {
    const [metadata = body, content = ''] = [...body.matchAll(/\r\n\r\n([^]*?)\r\n--/g)].map((part) => part[1]);
    const { name, parents = [], mimeType } = JSON.parse(metadata) as Pick<InMemoryDriveFile, 'name' | 'parents' | 'mimeType'>;
    const { id, modifiedTime } = drive.addFile(name, parents[0] ?? 'root', mimeType, content);
    return new Response(JSON.stringify({ id, modifiedTime }), { status: 200 });
  }

  function answer(method: string, fileId: string, content: boolean, init: RequestInit, query: string | null = null): Response {
    if (query !== null) return new Response(JSON.stringify({ files: drive.list(query) }));
    if (method === 'POST') return create(String(init.body));
    try {
      const written =
        method === 'PATCH'
          ? drive.patchContent(fileId, String(init.body), (init.headers as Record<string, string>)['If-Match'])
          : undefined;
      const { etag, ...metadata } = drive.getMetadata(fileId);
      const body = content && !written ? drive.getById(fileId).content : JSON.stringify(metadata);
      return new Response(body, { status: 200, headers: options.etagReadable ? { ETag: etag } : {} });
    } catch (e) {
      if (e instanceof DriveHttpError) return new Response('{}', { status: e.status });
      throw e;
    }
  }

  return {
    requests,
    /** Requests that have not arrived yet, though their sender has given up. */
    late,
    landLate: () => late.shift()?.(),

    /** Run `run` once, at the nth request from now (0 is the next one). */
    interruptAt(request: number, run: () => Promise<void>, when: InterruptionTime = 'before it lands'): void {
      interruption = { requestsLeft: request, run, when };
    },
    clearInterruption(): void {
      interruption = null;
    },
    /** From the moment given, no request gets an answer until {@link reconnect}. */
    cutConnection(from: CutConnection): void {
      connection = from;
    },
    reconnect(): void {
      connection = 'up';
    },

    fetch: async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
      const url = new URL(String(input));
      const [, encodedId = '', rest = ''] = /\/files\/([^/]+)(\/.*)?$/.exec(url.pathname) ?? [];
      // A push pins old revisions in the background. That says nothing about the sync, so it is not counted.
      if (rest.startsWith('/revisions')) return new Response(JSON.stringify({ revisions: [] }));

      let interruptAnswer: (() => Promise<void>) | undefined;
      if (interruption && interruption.requestsLeft-- === 0) {
        const { run, when } = interruption;
        interruption = null;
        if (when === 'before it lands') await run();
        else interruptAnswer = run;
      }
      const method = init.method ?? 'GET';
      const fileId = decodeURIComponent(encodedId);
      const content = method === 'PATCH' || url.searchParams.get('alt') === 'media';
      // Not a TypeError: `driveFetch` would wait and try again, and the test with it.
      const lost = new Error('The test cut this connection.');
      if (connection === 'now' || (connection === 'before a write' && method === 'PATCH')) connection = 'down';
      if (connection === 'down') throw lost;
      const accessToken = (init.headers as Record<string, string>).Authorization?.replace('Bearer ', '') ?? '';
      const fate = (await options.decide?.({ accessToken, method })) ?? 'answered';
      if (fate === 'lost') throw lost;
      if (fate.startsWith('lands late')) {
        late.push(() => void answer(method, fileId, content, init));
        if (fate === 'lands late') throw lost;
        return new Promise(() => {});
      }
      const response = answer(method, fileId, content, init, url.searchParams.get('q'));
      requests.push({ method, fileId, content, status: response.status });
      await interruptAnswer?.();
      if (fate === 'landed, answer lost') throw lost;
      if (connection === 'once the next request has landed') {
        connection = 'down';
        throw lost;
      }
      return response;
    },
  };
}

export type ServedInMemoryDrive = ReturnType<typeof serveInMemoryDrive>;
