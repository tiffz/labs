/**
 * When a person last edited a field, kept next to the row's own clock.
 *
 * A row has one `updatedAt`, and any edit moves it. So "the newer row wins" can put an old tempo back
 * because someone renamed the song later. These clocks are per field, and only an edit to that field
 * moves them. They are optional: a row without them merges as it did before they existed.
 *
 * Save with {@link stampFieldEdits}. Merge the row the old way first, then hand the result to
 * {@link mergeFieldEdits}, which corrects the fields that have a clock.
 */

/** `field`, or `field.entry` for a map, to the ISO time of its last edit. */
export type FieldClocks = Record<string, string>;
export type WithFieldClocks = { fieldEditedAt?: FieldClocks };

export interface ClockedField<T> {
  field: keyof T & string;
  /** The field is a map, and each entry has its own clock. A clock with no entry means "cleared". */
  perEntry?: boolean;
  /**
   * Correct the merge only when both copies have a clock. For a field where the old merge already takes
   * the newer row: a copy from an older build has no clock, and its edit may be the later one.
   */
  needsBoth?: boolean;
}

type Entries = Record<string, unknown>;

/** Every clocked value in a row, by clock key. Cleared values are left out. */
function valuesOf<T extends object>(row: T, fields: readonly ClockedField<T>[]): Entries {
  const values: Entries = {};
  for (const { field, perEntry } of fields) {
    if (!perEntry) values[field] = row[field];
    else for (const [entry, v] of Object.entries(row[field] ?? {})) values[`${field}.${entry}`] = v;
  }
  return values;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** `after`, with a clock on each field an edit changed. `before` is the row the edit started from. */
export function stampFieldEdits<T extends WithFieldClocks>(
  before: T,
  after: T,
  fields: readonly ClockedField<T>[],
  at: string,
): T {
  const old = valuesOf(before, fields);
  const now = valuesOf(after, fields);
  const changed = Object.keys({ ...old, ...now }).filter((key) => !same(old[key], now[key]));
  if (changed.length === 0 && same(before.fieldEditedAt, after.fieldEditedAt)) return after;
  const clocks = { ...before.fieldEditedAt, ...Object.fromEntries(changed.map((key) => [key, at])) };
  return withClocks(after, clocks);
}

/**
 * The same stamp for a row an undo or redo puts back. Undoing the first value a field ever had is not
 * a decision to clear it, so it leaves no clock, and a value set on another device survives.
 */
export function stampFieldUndo<T extends WithFieldClocks>(
  undone: T,
  restored: T,
  fields: readonly ClockedField<T>[],
  at: string,
): T {
  const stamped = stampFieldEdits(undone, restored, fields, at);
  const values = valuesOf(restored, fields);
  const kept = Object.entries(stamped.fieldEditedAt ?? {}).filter(
    ([key]) => values[key] !== undefined || restored.fieldEditedAt?.[key],
  );
  return withClocks(stamped, Object.fromEntries(kept));
}

function withClocks<T extends WithFieldClocks>(row: T, clocks: FieldClocks): T {
  const next: T = { ...row, fieldEditedAt: clocks };
  if (Object.keys(clocks).length === 0) delete next.fieldEditedAt;
  return next;
}

/** The clocks of `fields` only, for a copy of the row that carries only those. */
export function pickFieldClocks<T>(
  row: WithFieldClocks,
  fields: readonly ClockedField<T>[],
): FieldClocks | undefined {
  const kept = Object.entries(row.fieldEditedAt ?? {}).filter(([key]) =>
    fields.some(({ field }) => key === field || key.startsWith(`${field}.`)),
  );
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/** `merged` with each clocked field taken from the copy that edited it last. */
export function mergeFieldEdits<T extends WithFieldClocks>(
  merged: T,
  local: Partial<T>,
  remote: Partial<T>,
  fields: readonly ClockedField<T>[],
): T {
  const l: FieldClocks = local.fieldEditedAt ?? {};
  const r: FieldClocks = remote.fieldEditedAt ?? {};
  const out: Entries = { ...merged };
  const clocks: FieldClocks = {};
  for (const { field, perEntry, needsBoth } of fields) {
    const get = (row: object, entry: string) => {
      const value = (row as Entries)[field];
      return perEntry ? (value as Entries | undefined)?.[entry] : value;
    };
    const prefix = `${field}.`;
    const keys = perEntry
      ? Object.keys({ ...l, ...r }).filter((key) => key.startsWith(prefix))
      : [field];
    for (const key of keys) {
      if (!l[key] && !r[key]) continue;
      const entry = key.slice(prefix.length);
      const later = (l[key] ?? '') >= (r[key] ?? '') ? local : remote;
      const winner = get(later, entry);
      if (l[key] !== r[key] && !(needsBoth && !(l[key] && r[key]))) {
        if (perEntry) {
          const map = { ...(out[field] as Entries | undefined) };
          if (winner === undefined) delete map[entry];
          else map[entry] = winner;
          out[field] = Object.keys(map).length > 0 ? map : undefined;
        } else {
          out[field] = winner;
        }
      }
      // A clock describes one value. When the old merge kept another one, the clock does not travel.
      if (same(get(out, entry), winner)) clocks[key] = later.fieldEditedAt![key];
    }
  }
  return withClocks(out as T, clocks);
}
