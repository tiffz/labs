/**
 * What a merge-law table is, and the reasons several tables share. `mergeLaws.test.ts` explains the laws.
 *
 * The tables are not `.test.ts` files, because the type check skips those: here a new field on a row
 * type does not compile until it has a line. They sit outside the apps because no app may import
 * another. Only the test imports them, so none of this ships.
 */
import type { ClockedField } from '../shared/drive/fieldEditClocks';

export type Law = 'same' | 'order' | 'newer' | 'delete' | 'other' | 'tie';
export type Reasons = Partial<Record<Law, string>>;

export interface Field {
  /** Two edits of the same thing. */
  a: unknown;
  b: unknown;
  /** What "cleared" looks like. Unset for a field that is never empty. */
  empty?: { value: unknown };
  /** A value that can sit next to `a` (another tag, another section). Checked for order only. */
  beside?: unknown;
  except: Reasons;
}

/** A field that can be cleared. */
export const f = (a: unknown, b: unknown, except: Reasons = {}, more: Partial<Field> = {}): Field => ({
  a,
  b,
  empty: { value: undefined },
  except,
  ...more,
});
/** A field that always has a value. */
export const req = (a: unknown, b: unknown, except: Reasons = {}, more: Partial<Field> = {}): Field =>
  f(a, b, except, { empty: undefined, ...more });

export interface DeleteCase {
  what: string;
  /** Merges a copy that still holds the thing with one that deleted it later. True when it is back. */
  comesBack: (deletedOnLocal: boolean) => boolean;
  except?: string;
}

export interface Table {
  name: string;
  /** Merge modules this table drives, under `src/`. */
  covers: string[];
  fields: Record<string, Field | string>;
  /** Set a clock on a row, or null when the row has none (then only `same` and `order` apply). */
  at: ((row: Row, clock: number) => Row) | null;
  /** Why two different edits with the same clock may differ between devices. */
  tie?: string;
  /** Why a later edit to another field may bring an old value back, for fields without a clock. */
  oneClock?: string;
  /** Fields with a clock of their own. An edit in the test stamps it, as saving does. */
  clocked?: readonly ClockedField<Row>[];
  base: Row;
  merge: (local: Row, remote: Row) => Row;
  deletes: DeleteCase[];
}
export type Row = Record<string, unknown>;

/** A string in place of a field says why the laws do not apply to it. */
export function table<T extends object>(spec: {
  name: string;
  covers: string[];
  fields: { [K in keyof T]-?: Field | string };
  at: ((row: T, clock: number) => T) | null;
  tie?: string;
  oneClock?: string;
  clocked?: readonly ClockedField<T>[];
  base: T;
  merge: (local: T, remote: T) => T;
  deletes?: DeleteCase[];
}): Table {
  return { deletes: [], ...spec } as unknown as Table;
}

export const KEPT: Reasons = { delete: 'Filled beats empty (ADR 0019): an empty copy may be a sparse device, not a choice.' };
export const UNION: Reasons = {
  newer: 'Lists union (ADR 0019), so both devices\' entries stay.',
  delete: 'GAP: lists union and nothing records a removed entry, so it comes back.',
};
/** A field where this device's copy wins whatever the clocks say. */
export const thisDevice = (why: string): Reasons => ({ order: why, newer: why, ...KEPT });
export const STAGE_DONE: Reasons = { newer: 'Done beats not done: a stage finished on either device stays finished.', ...KEPT };
export const DRIVE_ID = thisDevice('Names a file on Drive. Either copy\'s file holds the same bytes, so this device keeps its own.');
/** A field where each device keeps its own copy and nothing says which edit is later. */
export const EACH_ITS_OWN = thisDevice(
  'GAP: each device keeps its own value. The row has one clock, and an edit to anything moves it, so it cannot say which value is later.',
);
export const ONE_CLOCK =
  'GAP: the row has one clock. A later edit to another field makes the whole row newer, old values included. Give a field a clock (fieldEditClocks.ts) to end it.';
export const TIE = 'Equal clocks mean the same save, so each device keeps its own copy.';

export const iso = (clock: number) => `2026-12-0${clock}T00:00:00.000Z`;
export const stamp = <T extends { updatedAt: string }>(row: T, clock: number): T => ({ ...row, updatedAt: iso(clock) });
export const T0 = '2026-11-01T00:00:00.000Z';
export const FIXED = 'never changes';
