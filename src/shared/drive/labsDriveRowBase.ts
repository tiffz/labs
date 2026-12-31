/**
 * What Drive held for each row when this device last agreed with it.
 *
 * A merge sees two copies of a row. Without the copy they both started from, it cannot tell an old
 * value from a new edit, so it kept this device's copy and a later push put the old value over
 * another device's edit. With that base, a field this device has not touched takes Drive's value, a
 * field Drive has not changed keeps this device's, and only a field both changed is left to the
 * app's merge and, when the values clash, to the person.
 *
 * Devices that disagreed before this existed still do, and nothing says which one is right. So a
 * value is *sure* only once a person sets it on a build with this module. A sure value replaces an
 * unsure one; two unsure ones are left to the app's merge, as before. Without this, the first push of
 * a device with an old value would pass for an edit.
 *
 * No clock decides any of it. The base is used only when Drive's copy is known to descend from it: every
 * save lists the saves it was merged from (`syncMark`). An old build drops that list, and a device
 * that overwrote a save blind lacks it. In both cases the app's merge decides alone, as before.
 *
 * The base must also be about the library as it is. A tab that still runs an old build pulls into the
 * same library and leaves the base behind, and so does a tab that dies halfway through a pull. What
 * they brought would then pass for an edit made here, so the base steps aside once.
 */

/** Names one save of `progress.json` and the saves merged into it, newest first. */
type SyncMark = {
  id: string;
  after: string[];
  fieldCount: number;
  /** Sure fields by `list:rowId`, cleared ones included. */
  sure: Record<string, string[]>;
};
/**
 * Hash of a field's value: `h` when sure, `?h` when not, `!` for one cleared for sure. `~h` is not
 * sure either, but its row was newer than Drive's when this device first kept a base. It may be an
 * edit from before that, so no sure value replaces it.
 */
type Stamps = Record<string, string>;
/** Every field by `list:rowId`, as in the save the mark names. */
type Base = Omit<SyncMark, 'sure'> & { rows: Record<string, Stamps> };
type Stored = {
  base?: Base;
  /** A save that started. Drive may have it even when this device never heard back. */
  sent?: Base;
  /** What the app's own note of the last sync may say while no other build has synced since. */
  syncedAt?: (string | undefined)[];
  /** A merge is being written to the library, and the base does not know about it yet. */
  merging?: true;
};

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
  /**
   * Fields whose clash the app neither asks about nor settles by clock. When both devices changed
   * one, the row edited last wins; in a `map` it wins each key both hold.
   */
  newestWins?: Readonly<Record<string, 'value' | 'map'>>;
  /** Fields tied to bytes on this device. When only Drive changed one, the app's merge takes it. */
  deviceFields?: readonly string[];
  /** Drive's `modifiedTime` at the last sync, from the note every build of the app keeps. */
  lastSyncedAt: () => string | undefined;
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
function hashOf(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value !== 'string' || value.length < PICTURE_LENGTH) return hash(canonical(value));
  const middle = Math.floor(value.length / 2);
  return hash(`${value.length}:${value.slice(0, 500)}${value.slice(middle, middle + 1000)}${value.slice(-500)}`);
}

function rowsIn(envelope: Envelope, list: string): Row[] {
  const rows = envelope[list];
  return Array.isArray(rows) ? (rows as Row[]) : [];
}

const CLEARED = '!';
const CONTESTED = '~';
const isSure = (known: string | undefined) => known !== undefined && !/^[?~]/.test(known);
/** The hash a stamp stands for; `undefined` for a field without a value. */
const valueOf = (known: string | undefined) => (known === CLEARED ? undefined : known?.replace(/^[?~]/, ''));

function toStamp(value: string | undefined, sure: boolean): string | undefined {
  if (value === undefined) return sure ? CLEARED : undefined;
  return sure ? value : `?${value}`;
}

/** Stamp each field of each row, and each field `known` lists for it, with what `stampOf` returns. */
function stampRows(
  envelope: Envelope,
  lists: readonly string[],
  known: Record<string, Stamps | string[]>,
  stampOf: (key: string, field: string, value: string | undefined, row: Row) => string | undefined,
): Base['rows'] {
  const rows: Base['rows'] = {};
  for (const list of lists) {
    for (const row of rowsIn(envelope, list)) {
      const key = `${list}:${row.id}`;
      const extra = known[key] ?? [];
      const stamps: Stamps = {};
      for (const field of new Set([...Object.keys(row), ...(Array.isArray(extra) ? extra : Object.keys(extra))])) {
        if (field === 'id' || CLOCK_FIELDS.has(field)) continue;
        const value = stampOf(key, field, hashOf((row as Record<string, unknown>)[field]), row);
        if (value) stamps[field] = value;
      }
      rows[key] = stamps;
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
    sure: mark?.sure ?? {},
  };
}

const descends = (from: Base, to: SyncMark) => to.id === from.id || to.after.includes(from.id);

function later(a: unknown, b: unknown): unknown {
  if (a == null || b == null) return a ?? b;
  return (a as string | number) < (b as string | number) ? b : a;
}

/** Rows without `updatedAt` have no clock, so ours may always be the newer one. */
function isNewer(ours: Record<string, unknown>, theirs: Record<string, unknown>): boolean {
  return ours.updatedAt == null || later(theirs.updatedAt, ours.updatedAt) !== theirs.updatedAt;
}

function settleRow(opts: {
  localRow: Row;
  localSaved: Row;
  remote: Row;
  base: Stamps;
  /** Fields of the file's row that are sure. */
  sure: ReadonlySet<string>;
  /** False when the file may lack a field that nobody cleared. */
  trustMissing: boolean;
  deviceFields: ReadonlySet<string>;
  newestWins: NonNullable<LabsDriveRowBaseConfig['newestWins']>;
}) {
  const { localRow, localSaved, remote, base, sure, trustMissing, deviceFields, newestWins } = opts;
  const local = { ...localRow } as Record<string, unknown>;
  const mine = localSaved as Record<string, unknown>;
  const theirs = { ...remote } as Record<string, unknown>;
  let localEdits = 0;
  let remoteEdits = 0;
  let leftToMerge = false;
  let clash = false;
  for (const field of new Set([...Object.keys(mine), ...Object.keys(theirs), ...Object.keys(base)])) {
    if (field === 'id' || CLOCK_FIELDS.has(field)) continue;
    const l = hashOf(mine[field]);
    const r = hashOf(theirs[field]);
    if (l === r) continue;
    const known = base[field];
    const touched = l !== valueOf(known);
    if (touched && r === valueOf(known)) {
      localEdits += 1;
      if (l === undefined) delete theirs[field];
      else theirs[field] = mine[field];
    } else if (touched || !sure.has(field) || known?.startsWith(CONTESTED)) {
      // Both sides changed it, or nobody is known to have.
      leftToMerge = true;
      if (touched && sure.has(field)) clash = true;
      const rule = touched && sure.has(field) ? newestWins[field] : undefined;
      if (rule) {
        const [older, newer] = isNewer(mine, theirs) ? [theirs, mine] : [mine, theirs];
        local[field] = theirs[field] =
          rule === 'map'
            ? { ...(older[field] as object | undefined), ...(newer[field] as object | undefined) }
            : newer[field];
      }
    } else {
      remoteEdits += 1;
      if (deviceFields.has(field) || (r === undefined && !trustMissing)) leftToMerge = true;
      else if (r === undefined) delete local[field];
      else local[field] = theirs[field];
    }
  }
  if (!leftToMerge && (localEdits === 0 || remoteEdits === 0)) {
    // One side holds every change, so the row clocks have nothing left to decide.
    for (const field of CLOCK_FIELDS) {
      if (mine[field] === undefined && theirs[field] === undefined) continue;
      local[field] = theirs[field] = later(mine[field], theirs[field]);
    }
  }
  return { local: local as Row, remote: theirs as Row, clash };
}

export function createLabsDriveRowBase(config: LabsDriveRowBaseConfig) {
  const { appFolderName, lists, fieldCount = 0 } = config;
  const deviceFields = new Set(config.deviceFields);

  const syncedAt = (modifiedTime: string | undefined) => [config.lastSyncedAt(), modifiedTime];
  /** False when the library took in a file that the base does not know about. */
  const isCurrent = (stored: Stored) =>
    !stored.merging && (!stored.syncedAt || stored.syncedAt.includes(config.lastSyncedAt()));

  /** The base, when the library still matches it and the file `json` descends from it. */
  function baseFor(json: string, modifiedTime: string | undefined): Base | null {
    const mark = markOf(json, modifiedTime);
    const stored = load(appFolderName);
    if (!isCurrent(stored)) return null;
    const { base, sent } = stored;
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
    }): { local: L; remote: R; clashes: ReadonlySet<string> } {
      /** Rows with a field that a person changed on both sides. */
      const clashes = new Set<string>();
      const base = baseFor(opts.json, opts.modifiedTime);
      if (!base) return { local: opts.local, remote: opts.remote, clashes };
      const mark = markOf(opts.json, opts.modifiedTime);
      const trustMissing = mark.fieldCount >= fieldCount;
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
            sure: new Set(mark.sure[`${list}:${theirs.id}`]),
            trustMissing,
            deviceFields,
            newestWins: config.newestWins ?? {},
          });
          localById.set(theirs.id, settled.local);
          if (settled.clash) clashes.add(theirs.id);
          return settled.remote;
        });
        local[list] = rowsIn(local, list).map((row) => localById.get(row.id) ?? row);
      }
      return { local: local as L, remote: remote as R, clashes };
    },

    /**
     * Local now includes the file `json`. Call it before the app notes the sync. `saved` is the library after that merge, as it would save.
     * The person chose between the two copies of each row in `picked`, so those rows are sure: the
     * next save carries the choice to every other device.
     */
    pulled(json: string, modifiedTime: string | undefined, saved: unknown, picked?: ReadonlySet<string>): void {
      const { sure, ...mark } = markOf(json, modifiedTime);
      const stored = load(appFolderName);
      const { base, sent } = stored;
      const prior = (isCurrent({ ...stored, merging: undefined }) && (sent ?? base)?.rows) || {};
      const mine = [base, sent].flatMap((b) => (b ? [b.id, ...b.after] : []));
      const after = [...new Set([...mark.after, ...mine])].filter((id) => id !== mark.id);
      const local = new Map<string, Row>(
        lists.flatMap((list) => rowsIn(saved as Envelope, list).map((row) => [`${list}:${row.id}`, row] as const)),
      );
      const rows = stampRows(JSON.parse(json) as Envelope, lists, sure, (key, field, r, theirs) => {
        const row = local.get(key) as Record<string, unknown> | undefined;
        if (picked?.has(theirs.id)) return toStamp(r, true);
        const l = hashOf(row?.[field]);
        const known = prior[key]?.[field];
        // This device never held it: a build that does not know the field dropped it. Nobody cleared it.
        if (row && l === undefined && known === undefined) return undefined;
        // Still different, and nobody is known to have set ours: it must not pass for an edit.
        if (row && l !== r) {
          if (!prior[key]) return l && (isNewer(row, theirs as Row & Record<string, unknown>) ? CONTESTED : '?') + l;
          if (!isSure(known) && l === valueOf(known)) return known;
        }
        const ourSure = l === r && isSure(known) && l === valueOf(known);
        return toStamp(r, ourSure || (sure[key]?.includes(field) ?? false));
      });
      store(appFolderName, {
        base: { ...mark, after: after.slice(0, MAX_ANCESTORS), rows },
        syncedAt: syncedAt(modifiedTime),
      });
    },

    /** Call before a save. Returns the body to send, which names this save and its ancestors. */
    beforeWrite(body: string): string {
      const stored = load(appFolderName);
      const { base } = stored;
      const envelope = JSON.parse(body) as Envelope;
      const sure: SyncMark['sure'] = {};
      const rows = stampRows(envelope, lists, base?.rows ?? {}, (key, field, l) => {
        const row = base?.rows[key];
        const known = row?.[field];
        const edited = base !== undefined && (!row || l !== valueOf(known));
        if (!edited && !isSure(known)) return known ?? toStamp(l, false);
        (sure[key] ??= []).push(field);
        return toStamp(l, true);
      });
      const mark = {
        id: crypto.randomUUID().slice(0, 8),
        fieldCount,
        after: (base ? [base.id, ...base.after] : []).slice(0, MAX_ANCESTORS),
      };
      store(appFolderName, { ...stored, sent: { ...mark, rows } });
      return JSON.stringify({ ...envelope, syncMark: { ...mark, sure } satisfies SyncMark });
    },

    /** Drive accepted the save. */
    written(modifiedTime: string | undefined): void {
      const { sent } = load(appFolderName);
      if (sent) store(appFolderName, { base: sent, syncedAt: syncedAt(modifiedTime) });
    },

    /** Write a pull's merge to the library with this, then call `pulled`. */
    async whileMerging(write: () => Promise<void>): Promise<void> {
      const stored = load(appFolderName);
      store(appFolderName, { ...stored, merging: true });
      try {
        await write();
      } catch (e) {
        store(appFolderName, stored); // Nothing was written.
        throw e;
      }
    },
  };
}

export type LabsDriveRowBase = ReturnType<typeof createLabsDriveRowBase>;
