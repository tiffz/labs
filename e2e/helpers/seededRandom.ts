/**
 * The same "random" content on every run. Pass it to `page.addInitScript` before the page loads. It
 * runs in the page, so it must not use anything outside itself.
 */
export function seedRandomInBrowser(): void {
  let seed = 123456789;
  Math.random = () => {
    seed += 0x6d2b79f5;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
