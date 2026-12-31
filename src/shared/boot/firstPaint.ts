/**
 * Two small scripts that `vite.config.ts` writes into the `<head>` of every app, so that no app shows
 * itself half dressed. A browser asks for a font only once text needs it, so without them every app
 * drew its first screen in a stand-in font and swapped it a moment later, on return visits too.
 *
 * Both functions are turned into text and run in the page: they may use nothing from outside themselves.
 */

/** Set on `<html>` while the page's own background covers the app. */
export const SETTLING_CLASS = 'labs-settling';

/** How long after its first words an app may stay covered. Fonts take about 250 ms on home wifi. */
export const MAX_COVER_MS = 600;

/**
 * An app whose first words come later than this is on a slow connection, and is shown at once. There
 * the fonts take a second or more, so a cover would cost 600 ms and people would still see the swap
 * (23 apps, 2026-12-30: first words before 1.3 s on wifi, and after it on a slow phone).
 */
export const SLOW_START_MS = 1500;

declare global {
  interface Window {
    /** Settles once we know that this page is the newest version. Absent when nothing checks. */
    __labsFresh?: Promise<unknown>;
  }
}

/** Covers the app until its first screen has its fonts and icons. It only hides: focus and taps work. */
export function coverUntilSettled(settling: string, maxCoverMs: number, slowStartMs: number): void {
  const page = document.documentElement;
  if (!document.fonts || !window.MutationObserver) return;
  page.classList.add(settling);
  const show = () => page.classList.remove(settling);
  const watcher = new MutationObserver(() => {
    if (!document.getElementById('root')?.textContent?.trim()) return;
    watcher.disconnect();
    if (performance.now() > slowStartMs) {
      show();
      return;
    }
    setTimeout(show, maxCoverMs);
    // The fonts are asked for when the words are laid out, so wait for a frame before asking after them.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        Promise.all([document.fonts.ready, window.__labsFresh]).then(() => requestAnimationFrame(show));
      })
    );
  });
  watcher.observe(document, { childList: true, subtree: true, characterData: true });
}

/**
 * Reloads a page that is older than the site, once per page for each new version. A cache can go on
 * serving the old page for minutes, and a reload each time would never end.
 */
export function reloadWhenStale(version: string): void {
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') return;
  const newestKey = '__buildV';
  const reloadedKey = `__buildReloaded ${location.pathname}`;
  try {
    if (sessionStorage.getItem(newestKey) === version) return;
  } catch {
    // Without a memory we could not tell a second reload from a first.
    return;
  }
  window.__labsFresh = fetch(`/build-version.txt?_=${Date.now()}`, { cache: 'no-store' })
    .then((answer) => (answer.ok ? answer.text() : version))
    .then((text) => {
      const newest = text.trim();
      sessionStorage.setItem(newestKey, newest);
      if (newest === version || sessionStorage.getItem(reloadedKey) === newest) return undefined;
      sessionStorage.setItem(reloadedKey, newest);
      location.reload();
      // Never settles, so the old version stays covered while it goes, up to the usual limit.
      return new Promise(() => {});
    })
    .catch(() => {});
}

const inline = (run: (...args: never[]) => void, ...args: unknown[]) =>
  `<script>(${run.toString()})(${args.map((arg) => JSON.stringify(arg)).join(',')})</script>`;

/** Adds both to an app's page. The home page is plain HTML with nothing to wait for. */
export function addFirstPaintScripts(html: string, version: string): string {
  const cover = html.includes('<div id="root"></div>')
    ? `<style>.${SETTLING_CLASS}::before{content:"";position:fixed;inset:0;z-index:99998;background:inherit;pointer-events:none}</style>\n` +
      `${inline(coverUntilSettled, SETTLING_CLASS, MAX_COVER_MS, SLOW_START_MS)}\n`
    : '';
  return html.replace('</head>', () => `${inline(reloadWhenStale, version)}\n${cover}</head>`);
}
