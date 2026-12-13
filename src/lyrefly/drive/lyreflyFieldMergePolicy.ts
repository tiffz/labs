/**
 * Per-field merge policy for Lyrefly rows that sync through Drive (ADR 0019).
 *
 * A row merge used to spread the preferred side (`{ ...newer }`) and then re-apply a hand-listed set
 * of fields. A field added to the entity later took whatever the spread gave it — or, in a merge that
 * built its result from a literal, nothing at all — with no type error. That is the "new feature
 * silently drops a field" class from the Drive red-team (docs/DRIVE_SYNC_REDTEAM_2026-07.md #1–#3).
 *
 * A {@link LyreflyFieldMergePolicy} has one resolver per key of the entity, required keys and optional
 * ones alike, so adding a field is a compile error until it gets a resolver. The merge runs every
 * resolver ({@link mergeLyreflyRowByPolicy}), so the field is also routed at runtime.
 *
 * The resolvers below are the shared dispositions. A field with semantics of its own gets an inline
 * resolver in its entity's policy.
 */

/** Which side a row merge treats as the base: the newer row, or whatever the entity's rule says. */
export type LyreflyFieldMergeContext = { preferLocal: boolean };

/** Resolves one field of a same-id row pair. */
export type LyreflyFieldResolver<V> = (local: V, remote: V, ctx: LyreflyFieldMergeContext) => V;

/** One resolver per key of `T`. Optional keys need one too (`-?`). */
export type LyreflyFieldMergePolicy<T> = { [K in keyof T]-?: LyreflyFieldResolver<T[K]> };

function stripHtmlTagsIteratively(value: string): string {
  let s = value;
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(/<[^>]*>/g, '');
  }
  return s;
}

export function isBlankLyreflyText(value: string | undefined | null): boolean {
  if (!value) return true;
  return stripHtmlTagsIteratively(value).replace(/&nbsp;/gi, ' ').trim().length === 0;
}

/** Last writer wins: the preferred side's value, including a deliberate clear. */
export function lww<V>(local: V, remote: V, { preferLocal }: LyreflyFieldMergeContext): V {
  return preferLocal ? local : remote;
}

/** This device's value when it has one, else the other side's. */
export function localThenRemote<V>(local: V, remote: V): V {
  return local ?? remote;
}

/** The preferred side's value unless it is null or undefined. */
export function preferredThenOther<V>(local: V, remote: V, { preferLocal }: LyreflyFieldMergeContext): V {
  return preferLocal ? (local ?? remote) : (remote ?? local);
}

/**
 * The preferred side's value unless it was never set (`undefined`). Unlike
 * {@link preferredThenOther}, a deliberate `null` or `[]` on the preferred side wins.
 */
export function preferredUnlessUnset<V>(local: V, remote: V, { preferLocal }: LyreflyFieldMergeContext): V {
  const preferred = preferLocal ? local : remote;
  return preferred !== undefined ? preferred : preferLocal ? remote : local;
}

/** Filled text beats blank (HTML tags and `&nbsp;` count as blank); when both or neither are filled, the preferred side. */
export function filledText(
  local: string | undefined,
  remote: string | undefined,
  { preferLocal }: LyreflyFieldMergeContext,
): string | undefined {
  const localBlank = isBlankLyreflyText(local);
  const remoteBlank = isBlankLyreflyText(remote);
  if (!localBlank && remoteBlank) return local;
  if (!remoteBlank && localBlank) return remote;
  return preferLocal ? local : remote;
}

/** {@link filledText} for a required string. */
export function filledRequiredText(local: string, remote: string, ctx: LyreflyFieldMergeContext): string {
  return filledText(local, remote, ctx) ?? (ctx.preferLocal ? local : remote);
}

/** Union of two id lists, this device's order first. Never drops an id either side holds. */
export function unionIds(local: readonly string[], remote: readonly string[]): string[] {
  const seen = new Set(local);
  const merged = [...local];
  for (const id of remote) {
    if (!seen.has(id)) {
      seen.add(id);
      merged.push(id);
    }
  }
  return merged;
}

/** The earlier of two ISO timestamps. */
export function earliest(local: string, remote: string): string {
  return local <= remote ? local : remote;
}

/** The later of two ISO timestamps. */
export function latest(local: string, remote: string): string {
  return local >= remote ? local : remote;
}

/**
 * Merge two same-id rows by running every resolver in `policy`. Keys whose result is `undefined` are
 * omitted. A key the type does not declare keeps the preferred side's value: it is a field from a
 * newer build, and an older tab must not strip it before pushing the row back.
 */
export function mergeLyreflyRowByPolicy<T extends object>(
  policy: LyreflyFieldMergePolicy<T>,
  local: T,
  remote: T,
  ctx: LyreflyFieldMergeContext,
): T {
  const merged: Partial<T> = { ...(ctx.preferLocal ? local : remote) };
  for (const key of Object.keys(policy) as (keyof T)[]) {
    const resolve = policy[key] as LyreflyFieldResolver<T[keyof T]>;
    const value = resolve(local[key], remote[key], ctx);
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  return merged as T;
}
