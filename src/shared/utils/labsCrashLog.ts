/**
 * IndexedDB crash log — local-first crash history (export via LabsDebugDock).
 * Optional production beacon when `VITE_LABS_CRASH_BEACON_URL` is set — see docs/adr/0016-client-crash-telemetry.md
 */

import {
  formatHeapPressureMessage,
  readLabsHeapSample,
  shouldReportHeapPressure,
} from './labsHeapPressure';

export type LabsCrashLogEntry = {
  id: string;
  appId: string;
  route: string;
  message: string;
  stack?: string;
  timestamp: number;
  source: 'error-boundary' | 'window-error' | 'unhandled-rejection';
};

const DB_NAME = 'labs-crash-log';
const STORE = 'entries';
const MAX_ENTRIES = 50;

function sanitizeRouteForBeacon(route: string): string {
  try {
    const url = new URL(
      route,
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://labs.local'
    );
    url.search = '';
    url.hash = url.hash.split('?')[0] ?? url.hash;
    return `${url.pathname}${url.hash}`;
  } catch {
    return route.split('?')[0]?.split('#')[0] ?? '/';
  }
}

/** A crash loop must not turn one visitor into hundreds of reports. The worker limits per IP too. */
export const MAX_BEACONS_PER_PAGE = 20;
let beaconsSentThisPage = 0;

/**
 * The beacon body for one crash, or null when it must not be sent. Pure so tests can reach it:
 * `maybeBeaconCrash` itself never runs under Vitest, where DEV is true.
 *
 * Not sent:
 * - no beacon URL, or one that is not http(s) (a typo in the repo variable must not POST somewhere odd)
 * - past MAX_BEACONS_PER_PAGE
 * - a failure the page is reloading away (`reloading`): a stale lazy chunk after a deploy, which
 *   the reload guard below recovers. Reporting it would file an issue per deploy. When the guard
 *   declines (a reload ran moments ago and did not help), the failure is real, and it IS sent.
 */
export function crashBeaconPayload(
  entry: LabsCrashLogEntry,
  beaconUrl: string | undefined,
  sentThisPage: number,
  { reloading = false }: { reloading?: boolean } = {}
): string | null {
  const url = beaconUrl?.trim();
  if (!url || !/^https?:\/\//i.test(url)) return null;
  if (sentThisPage >= MAX_BEACONS_PER_PAGE) return null;
  if (reloading) return null;
  return JSON.stringify({
    appId: entry.appId,
    source: entry.source,
    message: entry.message.slice(0, 500),
    route: sanitizeRouteForBeacon(entry.route),
    timestamp: entry.timestamp,
  });
}

function maybeBeaconCrash(entry: LabsCrashLogEntry, reloading: boolean): void {
  if (
    import.meta.env.DEV ||
    typeof navigator === 'undefined' ||
    typeof navigator.sendBeacon !== 'function'
  )
    return;
  const beaconUrl = import.meta.env.VITE_LABS_CRASH_BEACON_URL;
  try {
    const payload = crashBeaconPayload(entry, beaconUrl, beaconsSentThisPage, {
      reloading,
    });
    if (payload === null || !beaconUrl) return;
    // A string body goes as text/plain, which needs no CORS preflight.
    if (navigator.sendBeacon(beaconUrl.trim(), payload))
      beaconsSentThisPage += 1;
  } catch {
    /* never let crash reporting throw from inside crash handling */
  }
}

/**
 * Dev-only mirror of the crash log to disk, via the `POST /__debug_crash` Vite middleware
 * (`.debug-crash-logs/crash-<appId>.json`, gitignored).
 *
 * `maybeBeaconCrash` above deliberately skips DEV and needs a beacon URL, so in local development a
 * crash was recorded to IndexedDB and then sat there — retrievable only by opening the debug dock
 * and copying a bundle by hand. In practice that meant crash evidence never arrived, and Stanza's
 * repeat crashes had to be root-caused from source instead of from the actual stack.
 *
 * `keepalive` so the POST survives the tab dying right after — which is the case that matters.
 * Carries the full entry including the stack: this is the developer's own machine, on disk, in dev.
 * The route is sanitized the same way the production beacon sanitizes it, so a token in a query
 * string cannot land in a file.
 */
function maybeWriteCrashToDevServer(entry: LabsCrashLogEntry): void {
  if (!import.meta.env.DEV || typeof fetch === 'undefined') return;
  try {
    void fetch('/__debug_crash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        ...entry,
        route: sanitizeRouteForBeacon(entry.route),
      }),
    }).catch(() => {
      /* dev pipe absent (production build, or preview server) */
    });
  } catch {
    /* never let crash reporting throw from inside crash handling */
  }
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }
  return dbPromise;
}

async function trimEntries(db: IDBDatabase): Promise<void> {
  const all = await listCrashLogEntries(db);
  if (all.length <= MAX_ENTRIES) return;
  const toDelete = all
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(0, all.length - MAX_ENTRIES);
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    for (const entry of toDelete) tx.objectStore(STORE).delete(entry.id);
    tx.oncomplete = () => resolve();
  });
}

function listCrashLogEntries(db: IDBDatabase): Promise<LabsCrashLogEntry[]> {
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve((req.result as LabsCrashLogEntry[]) ?? []);
    req.onerror = () => resolve([]);
  });
}

// Rate-limit the crash logger so it cannot feed a death-spiral. When an error loops (e.g.
// an OOM tears down providers and every re-render re-throws ~7x/sec), each unthrottled call
// allocates an entry + stack string AND `trimEntries` reads-and-sorts every row — so the
// logger itself accelerates the OOM. Short-circuit BEFORE any allocation / DB open: drop
// repeats of the same error, and cap total writes in a rolling window. Root cause: the
// observed `useEncoreAuth outside provider` storm that filled IndexedDB until it OOM'd.
const CRASH_LOG_DEDUP_MS = 1000;
const CRASH_LOG_WINDOW_MS = 5000;
const CRASH_LOG_MAX_PER_WINDOW = 10;
const crashLogRecentWrites: number[] = [];
const crashLogLastByKey = new Map<string, number>();

export function shouldRecordCrashEntry(
  source: string,
  message: string,
  now: number = Date.now()
): boolean {
  const key = `${source}::${message}`;
  const last = crashLogLastByKey.get(key);
  if (last !== undefined && now - last < CRASH_LOG_DEDUP_MS) return false;
  while (
    crashLogRecentWrites.length &&
    now - crashLogRecentWrites[0] > CRASH_LOG_WINDOW_MS
  ) {
    crashLogRecentWrites.shift();
  }
  // Evict dedup keys past their window. A storm of *distinct-message* errors (IDs/coords in
  // the text) never collapses on dedup, so without this the map grows unbounded — a leak
  // inside the code meant to stop allocation-driven OOM. Pruning here keeps it to the last ~1s.
  for (const [k, t] of crashLogLastByKey) {
    if (now - t >= CRASH_LOG_DEDUP_MS) crashLogLastByKey.delete(k);
  }
  if (crashLogRecentWrites.length >= CRASH_LOG_MAX_PER_WINDOW) return false;
  crashLogLastByKey.set(key, now);
  crashLogRecentWrites.push(now);
  return true;
}

/** Test-only reset of the rate-limiter window. */
export function __resetCrashLogRateLimitForTest(): void {
  crashLogRecentWrites.length = 0;
  crashLogLastByKey.clear();
}

/** Test-only: current dedup-map size, to prove it stays bounded during a storm. */
export function __crashLogDedupKeyCountForTest(): number {
  return crashLogLastByKey.size;
}

export async function appendLabsCrashLogEntry(
  partial: Omit<LabsCrashLogEntry, 'id' | 'timestamp' | 'route'> & {
    route?: string;
  },
  /** `reloading`: the page is about to reload this failure away, so record it but do not report it. */
  { reloading = false }: { reloading?: boolean } = {}
): Promise<void> {
  if (!shouldRecordCrashEntry(partial.source, partial.message)) return;

  const entry: LabsCrashLogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    timestamp: Date.now(),
    route:
      partial.route ??
      (typeof window !== 'undefined' ? window.location.href : ''),
    appId: partial.appId,
    message: partial.message,
    stack: partial.stack,
    source: partial.source,
  };

  // Report before touching IndexedDB. The beacon used to wait for the local write, so a browser
  // with no IndexedDB (some private modes) or a tab dying mid-write never reported at all.
  maybeBeaconCrash(entry, reloading);
  maybeWriteCrashToDevServer(entry);

  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(entry);
    tx.oncomplete = () => resolve();
  });
  await trimEntries(db);
}

export async function readLabsCrashLogEntries(): Promise<LabsCrashLogEntry[]> {
  const db = await openDb();
  if (!db) return [];
  const entries = await listCrashLogEntries(db);
  return entries.sort((a, b) => b.timestamp - a.timestamp);
}

export async function exportLabsCrashLogJson(): Promise<string> {
  const entries = await readLabsCrashLogEntries();
  return JSON.stringify(entries, null, 2);
}

/** sessionStorage key recording the last stale-chunk auto-reload, to break reload loops. */
const PRELOAD_RELOAD_KEY = 'labs:preload-error-reload-at';
/** Minimum gap between stale-chunk auto-reloads. A second failure inside this window is treated
 * as "the asset is genuinely missing / offline", so we stop and let the error boundary surface. */
export const PRELOAD_RELOAD_COOLDOWN_MS = 10_000;

/**
 * Decide whether to auto-reload after a failed dynamic import. The first failure (no prior reload,
 * or one long enough ago) reloads to pick up the fresh post-deploy manifest. A failure shortly
 * after a reload means reloading did not help — return false so we do not loop forever.
 */
export function shouldReloadForPreloadError(
  now: number,
  lastReloadAt: number | null,
  cooldownMs: number = PRELOAD_RELOAD_COOLDOWN_MS
): boolean {
  if (lastReloadAt == null || Number.isNaN(lastReloadAt)) return true;
  return now - lastReloadAt >= cooldownMs;
}

/**
 * Does this message mean "a lazy chunk 404'd because a deploy replaced it"?
 *
 * Vite fires `vite:preloadError` for imports routed through its preload helper, but a dynamic
 * `import()` that fails outside that path just rejects. The owner's crash log caught exactly that:
 * `Failed to fetch dynamically imported module: js/PerformancesScreen-<hash>.js` recorded with
 * `source: 'unhandled-rejection'`, not `'window-error'` — so the reload guard never ran and the
 * screen broke instead. Each engine words it differently, hence the list.
 */
export function isStaleChunkLoadMessage(
  message: string | undefined | null
): boolean {
  const m = (message ?? '').toLowerCase();
  if (!m) return false;
  return (
    m.includes('failed to fetch dynamically imported module') ||
    m.includes('error loading dynamically imported module') ||
    m.includes('importing a module script failed') || // Safari
    m.includes('unable to preload css')
  );
}

function preloadErrorMessage(event: Event): string {
  const payload = (event as Event & { payload?: unknown }).payload;
  if (payload instanceof Error) return payload.message;
  if (typeof payload === 'string') return payload;
  return 'Failed to fetch dynamically imported module';
}

/**
 * Recover from stale lazy-chunk failures after a deploy. Vite fires `vite:preloadError` when a
 * dynamically imported chunk (e.g. `SimpleVexFlowNote-<hash>.js`) 404s because a new deploy
 * replaced the content-hashed filenames referenced by the already-open page. A full reload fetches
 * the new `index.html` + chunk names and the import succeeds. Loop-guarded via sessionStorage so a
 * genuinely-missing asset or an offline device falls through to the error boundary instead of
 * reloading forever.
 */
let staleChunkReloadStartedAt: number | null = null;

/**
 * Is a reload this page asked for still on its way? Derived from when it started, not a flag: a
 * `beforeunload` prompt (LabsBlockingJobContext) lets the visitor cancel it, and the page then
 * lives on. A flag would stay set forever, muting every later stale chunk here: no reload, and no
 * report. A page still alive a cooldown after asking to reload did not reload.
 */
function staleChunkReloadUnderWay(now: number): boolean {
  if (staleChunkReloadStartedAt == null) return false;
  const elapsed = now - staleChunkReloadStartedAt;
  return elapsed >= 0 && elapsed < PRELOAD_RELOAD_COOLDOWN_MS;
}

/**
 * Will a reload recover this stale chunk? Decided BEFORE the failure is logged, so the beacon
 * reports exactly the failures no reload will fix.
 *
 * Loop-guarded via sessionStorage: a genuinely-missing asset or an offline device falls through to
 * the error boundary rather than reloading forever. While a reload is under way, every later
 * stale chunk on this page leaves with it, so those count as reloading too.
 */
function staleChunkWillReload(): boolean {
  if (staleChunkReloadUnderWay(Date.now())) return true;
  let lastReloadAt: number | null = null;
  try {
    const raw = sessionStorage.getItem(PRELOAD_RELOAD_KEY);
    lastReloadAt = raw == null ? null : Number(raw);
  } catch {
    lastReloadAt = null;
  }
  return shouldReloadForPreloadError(Date.now(), lastReloadAt);
}

/** Reload once to pick up the new chunk names. */
function reloadForStaleChunk(): void {
  const now = Date.now();
  if (staleChunkReloadUnderWay(now)) return;
  staleChunkReloadStartedAt = now;
  try {
    sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(now));
  } catch {
    /* sessionStorage unavailable (private mode) — reload anyway */
  }
  window.location.reload();
}

let inFlightHandledImports = 0;

/**
 * Run a dynamic `import()` whose caller handles download failure inline (retry UI, fallback
 * component) and must not lose unsaved work to a full-page reload.
 *
 * Vite 8.4.6+ dispatches `vite:preloadError` from `__vitePreload` before a caller's `.catch()` or
 * `.then(_, onRejected)` runs. While a handled import is in flight, the global preload guard lets
 * Vite rethrow to the caller instead of calling `event.preventDefault()` and reloading the page.
 * Unhandled dynamic imports that fail concurrently still reach `window`'s `unhandledrejection`
 * handler and reload as usual.
 */
export async function runWithHandledChunkImport<T>(load: () => Promise<T>): Promise<T> {
  inFlightHandledImports += 1;
  try {
    return await load();
  } finally {
    inFlightHandledImports = Math.max(0, inFlightHandledImports - 1);
  }
}

function installDynamicImportReloadGuard(appId: string): void {
  window.addEventListener('vite:preloadError', (event) => {
    if (inFlightHandledImports > 0) return;
    const reloading = staleChunkWillReload();
    void appendLabsCrashLogEntry(
      { appId, message: preloadErrorMessage(event), source: 'window-error' },
      { reloading }
    );
    if (reloading) {
      // Prevent Vite from rethrowing (which would also trip the error boundary) before we reload.
      event.preventDefault();
      reloadForStaleChunk();
    }
  });
}

/** Heap sampling cadence. Slow on purpose: this watches a leak, not a frame budget. */
const HEAP_SAMPLE_INTERVAL_MS = 30_000;

/**
 * Record heap pressure while a page still exists to record it.
 *
 * Everything here is best-effort and swallowed. Instrumentation that can throw would be adding a
 * crash to an app being diagnosed for crashing.
 */
function installHeapPressureWatch(appId: string): void {
  let lastReportedRatio: number | null = null;
  const sampleOnce = () => {
    try {
      const sample = readLabsHeapSample(
        typeof performance === 'undefined' ? undefined : performance
      );
      if (!shouldReportHeapPressure(sample, lastReportedRatio) || !sample)
        return;
      lastReportedRatio = sample.ratio;
      void appendLabsCrashLogEntry({
        appId,
        message: formatHeapPressureMessage(sample),
        source: 'window-error',
      });
    } catch {
      /* never let the watcher be the thing that breaks */
    }
  };
  // `performance.memory` is Chrome-only; bail before arming a timer that can never report.
  if (
    readLabsHeapSample(
      typeof performance === 'undefined' ? undefined : performance
    ) == null
  )
    return;
  window.setInterval(sampleOnce, HEAP_SAMPLE_INTERVAL_MS);
  sampleOnce();
}

export function installLabsCrashHandlers(appId: string): void {
  if (typeof window === 'undefined') return;

  installDynamicImportReloadGuard(appId);
  installHeapPressureWatch(appId);

  if (import.meta.env.DEV) {
    (
      window as Window & { __labsExportCrashLog?: () => Promise<string> }
    ).__labsExportCrashLog = exportLabsCrashLogJson;
  }

  window.addEventListener('error', (event) => {
    void appendLabsCrashLogEntry({
      appId,
      message: event.message || 'Unknown error',
      stack: event.error?.stack,
      source: 'window-error',
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const message =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled rejection';
    const stack = reason instanceof Error ? reason.stack : undefined;
    // A stale lazy chunk can arrive here instead of via `vite:preloadError`, and this handler used
    // to only write it down. Same deploy, same fix, same loop guard.
    const reloading =
      isStaleChunkLoadMessage(message) && staleChunkWillReload();
    void appendLabsCrashLogEntry(
      { appId, message, stack, source: 'unhandled-rejection' },
      { reloading }
    );
    if (reloading) {
      event.preventDefault();
      reloadForStaleChunk();
    }
  });
}
