/**
 * What Drive held for each row when this device last agreed with it.
 *
 * A merge sees two copies of a row. Without the copy they both started from, it cannot tell an old
 * value from a new edit, so it kept this device's copy and a later push put the old value over
 * another device's edit. With that base, a field this device has not touched takes Drive's value, a
 * field Drive has not changed keeps this device's, and only a field both changed is left to the
 * app's merge and, when the values clash, to the person.
 *
 * No clock decides this. The base is used only when Drive's copy is known to descend from it: every
 * save lists the saves it was merged from (`syncMark`). An old build drops that list, and a device
 * that overwrote a save blind lacks it. In both cases the app's merge decides alone, as before.
 */

/** Names one save of `progress.json` and the saves merged into it, newest first. */
type SyncMark = { id: string; after: string[]; fieldCount: number };
/** Short hash of every field, by `list:rowId`, as saved in {@link SyncMark}. */
type Base = SyncMark & { rows: Record<string, Record<string, string>> };
/** `sent` is a save that started. Drive may have it even when this device never heard back. */
type Stored = { base?: Base; sent?: Base };

type Row = { id: string };
type Envelope = Record<string, unknown>;

export type LabsDriveRowBaseConfig = {
  /** Drive app folder name; also the storage key. */
  appFolderName: string;
  /** Lists of `{ id }` rows in the backup file whose fields hold one value, not a tally. */
  lists: readonly string[];
  /**
   * How many row fields this build knows, when it drops the ones it does not. A file from a build
   * that knows fewer may lack a field that nobody cleared.
   */
  fieldCount?: number;
  /** Fields tied to bytes on this device. When only Drive changed one, the app's merge takes it. */
  deviceFields?: readonly string[];
};

/** Clocks move without an edit, so they never count as one. */
const CLOCK_FIELDS = new Set(['updatedAt', 'lastIndexedAt']);
/** Ancestors listed in a save. A device away for longer falls back to the app's merge. */
const MAX_ANCESTORS = 200;

const storageKey = (appFolderName: string) => `labs_drive_row_base_v1_${appFolderName}`;

function load(appFolderName: string): Stored {
  try {
    return JSON.parse(localStorage.getItem(storageKey(appFolderName)) ?? '{}') as Stored;
  } catch {
    return {};
  }
}

function store(appFolderName: string, value: Stored): void {
  const key = storageKey(appFolderName);
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // An old base would mistake a value set back on purpose for an untouched one. None is safe.
    try {
      localStorage.removeItem(key);
    } catch {
      /* storage blocked: there was no base to begin with */
    }
  }
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
}

/** 53-bit string hash (cyrb53). */
function hash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Longer texts are pictures. Hashing all of every cover on each pull would stall the page. */
const PICTURE_LENGTH = 4000;

/** `undefined`, `null` and a missing field mean the same in a backup file. */
function stamp(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value !== 'string' || value.length < PICTURE_LENGTH) return hash(canonical(value));
  const middle = Math.floor(value.length / 2);
  return hash(`${value.length}:${value.slice(0, 500)}${value.slice(middle, middle + 1000)}${value.slice(-500)}`);
}

function rowsIn(envelope: Envelope, list: string): Row[] {
  const rows = envelope[list];
  return Array.isArray(rows) ? (rows as Row[]) : [];
}

function stampRows(envelope: Envelope, lists: readonly string[]): Base['rows'] {
  const rows: Base['rows'] = {};
  for (const list of lists) {
    for (const row of rowsIn(envelope, list)) {
      const fields: Record<string, string> = {};
      for (const [field, value] of Object.entries(row)) {
        const s = CLOCK_FIELDS.has(field) ? undefined : stamp(value);
        if (s) fields[field] = s;
      }
      rows[`${list}:${row.id}`] = fields;
    }
  }
  return rows;
}

function markOf(json: string, modifiedTime: string | undefined): SyncMark {
  const mark = (JSON.parse(json) as { syncMark?: Partial<SyncMark> }).syncMark;
  return {
    id: mark?.id ?? `at:${Date.parse(modifiedTime ?? '')}`,
    after: Array.isArray(mark?.after) ? mark.after : [],
    fieldCount: mark?.fieldCount ?? 0,
  };
}

const descends = (from: SyncMark, to: SyncMark) => to.id === from.id || to.after.includes(from.id);

function later(a: unknown, b: unknown): unknown {
  if (a == null || b == null) return a ?? b;
  return (a as string | number) < (b as string | number) ? b : a;
}

function settleRow(opts: {
  localRow: Row;
  localSaved: Row;
  remote: Row;
  base: Record<string, string>;
  /** False when the file may lack a field that nobody cleared. */
  trustMissing: boolean;
  deviceFields: ReadonlySet<string>;
}) {
  const { localRow, localSaved, remote, base, trustMissing, deviceFields } = opts;
  const local = { ...localRow } as Record<string, unknown>;
  const mine = localSaved as Record<string, unknown>;
  const theirs = { ...remote } as Record<string, unknown>;
  let localEdits = 0;
  let remoteEdits = 0;
  let leftToMerge = false;
  for (const field of new Set([...Object.keys(mine), ...Object.keys(theirs), ...Object.keys(base)])) {
    if (field === 'id' || CLOCK_FIELDS.has(field)) continue;
    const l = stamp(mine[field]);
    const r = stamp(theirs[field]);
    if (l === r) continue;
    if (l === base[field]) {
      remoteEdits += 1;
      if (deviceFields.has(field) || (r === undefined && !trustMissing)) leftToMerge = true;
      else if (r === undefined) delete local[field];
      else local[field] = theirs[field];
    } else if (r === base[field]) {
      localEdits += 1;
      if (l === undefined) delete theirs[field];
      else theirs[field] = mine[field];
    } else {
      localEdits += 1;
      remoteEdits += 1;
    }
  }
  if (!leftToMerge && (localEdits === 0 || remoteEdits === 0)) {
    // One side holds every change, so the row clocks have nothing left to decide.
    for (const field of CLOCK_FIELDS) {
      if (mine[field] === undefined && theirs[field] === undefined) continue;
      local[field] = theirs[field] = later(mine[field], theirs[field]);
    }
  }
  return { local: local as Row, remote: theirs as Row };
}

export function createLabsDriveRowBase(config: LabsDriveRowBaseConfig) {
  const { appFolderName, lists, fieldCount = 0 } = config;
  const deviceFields = new Set(config.deviceFields);

  /** The base, when the file `json` descends from it. */
  function baseFor(json: string, modifiedTime: string | undefined): Base | null {
    const mark = markOf(json, modifiedTime);
    const { base, sent } = load(appFolderName);
    if (sent && descends(sent, mark)) return sent;
    return base && descends(base, mark) ? base : null;
  }

  return {
    /** True when this device knows what it held when it last agreed with an ancestor of `json`. */
    knows: (json: string, modifiedTime: string | undefined) => baseFor(json, modifiedTime) !== null,

    /**
     * Give each side the fields only the other one changed. The merge then sees a difference only
     * where both did.
     *
     * `saved` is `local` as this device would write it to the file.
     */
    settle<L, R>(opts: {
      json: string;
      modifiedTime: string | undefined;
      local: L;
      saved: unknown;
      remote: R;
    }): { local: L; remote: R } {
      const base = baseFor(opts.json, opts.modifiedTime);
      if (!base) return { local: opts.local, remote: opts.remote };
      const trustMissing = markOf(opts.json, opts.modifiedTime).fieldCount >= fieldCount;
      const local = { ...opts.local } as Envelope;
      const remote = { ...opts.remote } as Envelope;
      for (const list of lists) {
        const savedById = new Map(rowsIn(opts.saved as Envelope, list).map((row) => [row.id, row]));
        const localById = new Map(rowsIn(local, list).map((row) => [row.id, row]));
        remote[list] = rowsIn(remote, list).map((theirs) => {
          const mine = localById.get(theirs.id);
          const saved = savedById.get(theirs.id);
          const known = base.rows[`${list}:${theirs.id}`];
          if (!mine || !saved || !known) return theirs;
          const settled = settleRow({
            localRow: mine,
            localSaved: saved,
            remote: theirs,
            base: known,
            trustMissing,
            deviceFields,
          });
          localById.set(theirs.id, settled.local);
          return settled.remote;
        });
        local[list] = rowsIn(local, list).map((row) => localById.get(row.id) ?? row);
      }
      return { local: local as L, remote: remote as R };
    },

    /** Local now includes the file `json`. */
    pulled(json: string, modifiedTime: string | undefined): void {
      const mark = markOf(json, modifiedTime);
      const { base, sent } = load(appFolderName);
      const mine = [base, sent].flatMap((b) => (b ? [b.id, ...b.after] : []));
      const after = [...new Set([...mark.after, ...mine])].filter((id) => id !== mark.id);
      store(appFolderName, {
        base: {
          ...mark,
          after: after.slice(0, MAX_ANCESTORS),
          rows: stampRows(JSON.parse(json) as Envelope, lists),
        },
      });
    },

    /** Call before a save. Returns the body to send, which names this save and its ancestors. */
    beforeWrite(body: string): string {
      const { base } = load(appFolderName);
      const mark: SyncMark = {
        id: crypto.randomUUID().slice(0, 8),
        fieldCount,
        after: (base ? [base.id, ...base.after] : []).slice(0, MAX_ANCESTORS),
      };
      const envelope = JSON.parse(body) as Envelope;
      store(appFolderName, { base, sent: { ...mark, rows: stampRows(envelope, lists) } });
      return JSON.stringify({ ...envelope, syncMark: mark });
    },

    /** Drive accepted the save. */
    written(): void {
      const { sent } = load(appFolderName);
      if (sent) store(appFolderName, { base: sent });
    },
  };
}

export type LabsDriveRowBase = ReturnType<typeof createLabsDriveRowBase>;
