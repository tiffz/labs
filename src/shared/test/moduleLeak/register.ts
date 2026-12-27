/** Module state, like a registry in app code: what one test file adds, the next must not see. */
const entries: string[] = [];

export function register(name: string): string[] {
  entries.push(name);
  return entries;
}
