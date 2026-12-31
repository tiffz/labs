/**
 * What someone removed from a portfolio app, so no sync brings it back, and when they last brought
 * it back themselves, so no sync removes it again.
 *
 * A removal is never erased. Another device still holds its copy of the removal, and would only send
 * it back. Bringing the item back sets `restoredAt` next to `removedAt`, a merge keeps the newest of
 * each, and the item is gone only while `removedAt` is the later one.
 *
 * Builds from before `restoredAt` drop that field and read every entry as gone. So an entry that is
 * not gone never sits in the list they read: on Drive it goes under `broughtBack`, on this device
 * under a second storage key.
 */
export type LabsTombstone<K extends string = 'id'> = Record<K, string> & {
  removedAt: string;
  /** Last time someone brought it back. It is gone only while `removedAt` is later. */
  restoredAt?: string;
};

/** Envelope field for entries that are not gone, keyed by the name of the list they came from. */
export type LabsBroughtBack = Record<string, unknown[]>;

function later(a: string | undefined, b: string | undefined): string | undefined {
  return a !== undefined && (b === undefined || a >= b) ? a : b;
}

function isGone(t: { removedAt: string; restoredAt?: string }): boolean {
  return !t.restoredAt || t.removedAt > t.restoredAt;
}

export function createLabsTombstoneStore<K extends string = 'id'>(options: {
  /** localStorage key. Two stores may share one if their `savedAs` differ. */
  storageKey: string;
  savedAs?: string;
  /** Name of the list in the Drive envelope. */
  driveList: string;
  /** Name of the id field in each entry. */
  idKey: K;
  /** The oldest entries past this many are dropped. */
  max: number;
}) {
  const { storageKey, savedAs = 'tombstones', driveList, idKey, max } = options;
  const broughtBackKey = `${storageKey}:${savedAs}:broughtBack`;
  type Entry = LabsTombstone<K>;
  /** What the last save could not store. Until the page closes, it still counts. */
  let unsaved: Entry[] = [];

  /** One valid entry for each id. */
  function clean(entries: readonly unknown[]): Entry[] {
    const byId = new Map<string, Entry>();
    for (const raw of entries) {
      const t = raw as Partial<Record<string, unknown>> | null;
      const id = t?.[idKey];
      if (typeof id !== 'string' || !id.trim() || typeof t?.removedAt !== 'string') continue;
      const known = byId.get(id.trim());
      const removedAt = later(known?.removedAt, t.removedAt)!;
      const isDate = typeof t.restoredAt === 'string' && !Number.isNaN(Date.parse(t.restoredAt));
      const restoredAt = later(known?.restoredAt, isDate ? (t.restoredAt as string) : undefined);
      byId.set(id.trim(), { [idKey]: id.trim(), removedAt, ...(restoredAt ? { restoredAt } : {}) } as Entry);
    }
    return [...byId.values()];
  }

  function newestFirst(entries: readonly Entry[]): Entry[] {
    const lastChange = (t: Entry) => later(t.removedAt, t.restoredAt)!;
    return [...entries].sort((a, b) => (lastChange(a) > lastChange(b) ? -1 : 1)).slice(0, max);
  }

  function readSaved(key: string): Record<string, unknown> {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown> | null;
      return saved?.schemaVersion === 1 ? saved : {};
    } catch {
      return {};
    }
  }

  const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

  function list(): Entry[] {
    return newestFirst(
      clean([
        ...asList(readSaved(storageKey)[savedAs]),
        ...asList(readSaved(broughtBackKey)[savedAs]),
        ...unsaved,
      ]),
    );
  }

  function save(changed: readonly unknown[]): void {
    const entries = newestFirst(clean(changed));
    try {
      const write = (key: string, kept: Entry[]) =>
        localStorage.setItem(key, JSON.stringify({ ...readSaved(key), schemaVersion: 1, [savedAs]: kept }));
      write(broughtBackKey, entries.filter((t) => !isGone(t)));
      write(storageKey, entries.filter(isGone));
      unsaved = [];
    } catch {
      unsaved = entries; // Storage is full or blocked.
    }
  }

  const goneIds = (): Set<string> => new Set(list().filter(isGone).map((t) => t[idKey]));

  return {
    driveList,
    list,
    /** The ids that are gone now: removed, and not brought back since. */
    goneIds,

    record(ids: readonly string[], removedAt = new Date().toISOString()): void {
      if (ids.length === 0) return;
      const saved = list();
      const restored = new Map(saved.map((t) => [t[idKey] as string, t.restoredAt]));
      // Later than the restore it undoes, even when the device that restored it has a fast clock.
      const after = (at: string | undefined) =>
        at === undefined || removedAt > at ? removedAt : new Date(Date.parse(at) + 1).toISOString();
      save([...ids.map((id) => ({ [idKey]: id, removedAt: after(restored.get(id.trim())) })), ...saved]);
    },

    /**
     * Someone brought these back: an undo, an add, a link, an import or a snapshot. Every such path
     * calls this. Returns the ids that were gone.
     */
    restore(ids: readonly string[], restoredAt = new Date().toISOString()): Set<string> {
      const gone = goneIds();
      const back = new Set(ids.map((id) => id.trim()));
      // Not earlier than the removal it undoes, even when the device that removed it has a fast clock.
      save(list().map((t) => (back.has(t[idKey]) ? { ...t, restoredAt: later(t.removedAt, restoredAt) } : t)));
      return new Set([...back].filter((id) => gone.has(id)));
    },

    /** Drop entries that this device's own rows contradict. */
    forget(ids: readonly string[]): void {
      if (ids.length > 0) save(list().filter((t) => !ids.includes(t[idKey])));
    },

    /** The entries in a Drive envelope, valid ones only. */
    readEnvelope(envelope: object): Entry[] {
      const { broughtBack, ...lists } = envelope as { broughtBack?: LabsBroughtBack } & Record<string, unknown>;
      return clean([...asList(lists[driveList]), ...asList(broughtBack?.[driveList])]);
    },

    /** Join what another device saved to Drive with what this device knows. */
    mergeEnvelope(envelope: object): void {
      save([...list(), ...this.readEnvelope(envelope)]);
    },
  };
}

type AnyStore = Pick<ReturnType<typeof createLabsTombstoneStore<string>>, 'driveList' | 'list' | 'readEnvelope'>;

/** The envelope fields for these stores: from this device, or cleaned up from `envelope`. */
export function labsTombstoneFields(stores: readonly AnyStore[], envelope?: object): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  const broughtBack: LabsBroughtBack = {};
  for (const store of stores) {
    const entries = envelope ? store.readEnvelope(envelope) : store.list();
    const gone = entries.filter(isGone);
    const back = entries.filter((t) => !isGone(t));
    if (gone.length > 0) fields[store.driveList] = gone;
    if (back.length > 0) broughtBack[store.driveList] = back;
  }
  if (Object.keys(broughtBack).length > 0) fields.broughtBack = broughtBack;
  return fields;
}
