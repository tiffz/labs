/** The latest of some clocks. A row from the first releases has none. */
export const latest = (...clocks: (string | undefined)[]): string => clocks.map((clock) => clock ?? '').sort().at(-1) ?? '';

/**
 * A clock for a write that replaces a copy stamped `replaced`. Sync keeps the newest copy, so this is
 * now, or a moment after `replaced` when this device's clock runs behind the one that stamped it.
 */
export function clockAfter(replaced: string): string {
  const now = new Date().toISOString();
  const ms = Date.parse(replaced);
  return now > replaced || Number.isNaN(ms) ? now : new Date(ms + 1).toISOString();
}
