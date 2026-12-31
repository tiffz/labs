import { DriveHttpError, isTransientDriveHttpStatus } from './driveFetchErrors';
import { computeDriveRetryWaitMs, DRIVE_MAX_RETRY_ATTEMPTS } from './driveRequestGovernor';

/** More attempts than before — each attempt waits for the tab to be visible after suspend. */
export const CHUNK_RETRY_DELAYS_MS = [0, 500, 1500, 3000, 6000, 10000, 15000, 20000] as const;

/** Abort a stalled chunk PUT so we can status-query + resume (ms per MiB, floored). */
const XHR_TIMEOUT_MS_PER_MIB = 45_000;
const XHR_TIMEOUT_MIN_MS = 60_000;
const XHR_TIMEOUT_MAX_MS = 10 * 60_000;

export type DriveUploadHttpResult = {
  status: number;
  body: string;
  getHeader: (name: string) => string | null;
};

/** Wait until the document is visible (Chrome suspends network when the tab is hidden). */
export function waitForDocumentVisible(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (document.visibilityState === 'visible') return Promise.resolve();
  return new Promise((resolve) => {
    const onChange = () => {
      if (document.visibilityState === 'visible') {
        document.removeEventListener('visibilitychange', onChange);
        resolve();
      }
    };
    document.addEventListener('visibilitychange', onChange);
  });
}

export function xhrTimeoutMsForBytes(byteCount: number): number {
  const mib = Math.max(byteCount, 1) / (1024 * 1024);
  return Math.min(XHR_TIMEOUT_MAX_MS, Math.max(XHR_TIMEOUT_MIN_MS, Math.ceil(mib * XHR_TIMEOUT_MS_PER_MIB)));
}

/**
 * PUT via XHR — required because browser `fetch()` treats HTTP 308 as a redirect.
 * Drive's resumable protocol uses 308 Resume Incomplete (often with no Location), which
 * makes `fetch` fail the request even when the chunk was accepted.
 */
export function driveUploadXhrPut(opts: {
  url: string;
  headers: Record<string, string>;
  body?: Blob | null;
  timeoutMs?: number;
  onUploadProgress?: (loaded: number, total: number) => void;
}): Promise<DriveUploadHttpResult> {
  const { url, headers, body, timeoutMs, onUploadProgress } = opts;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    if (timeoutMs != null && timeoutMs > 0) {
      xhr.timeout = timeoutMs;
    }
    for (const [key, value] of Object.entries(headers)) {
      xhr.setRequestHeader(key, value);
    }
    if (onUploadProgress && body && body.size > 0) {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) onUploadProgress(ev.loaded, ev.total);
      };
    }
    xhr.onload = () => {
      resolve({
        status: xhr.status,
        body: xhr.responseText ?? '',
        getHeader: (name) => xhr.getResponseHeader(name),
      });
    };
    xhr.onerror = () => {
      reject(new TypeError('Failed to fetch'));
    };
    xhr.ontimeout = () => {
      reject(new TypeError('Failed to fetch'));
    };
    xhr.onabort = () => {
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    };
    xhr.send(body ?? null);
  });
}

/** Parse `Range: bytes=0-N` from a 308 response; returns last received byte index, or -1 if none. */
export function parseDriveResumableRangeHeader(rangeHeader: string | null): number {
  if (!rangeHeader) return -1;
  const m = /bytes=\s*(\d+)\s*-\s*(\d+)/i.exec(rangeHeader.trim());
  if (!m) return -1;
  const end = Number.parseInt(m[2]!, 10);
  return Number.isFinite(end) ? end : -1;
}

/** Next byte offset to upload after a Range header (0 when nothing received yet). */
export function nextByteAfterDriveRange(rangeHeader: string | null): number {
  const last = parseDriveResumableRangeHeader(rangeHeader);
  return last < 0 ? 0 : last + 1;
}

export function isRetryableDriveUploadNetworkError(err: unknown): boolean {
  if (err instanceof DriveHttpError) {
    return isTransientDriveHttpStatus(err.status);
  }
  if (err instanceof TypeError) return true;
  if (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'NetworkError')) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /failed to fetch|network|load failed|aborted|io_suspended|offline|timeout/i.test(msg);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** When offline, bubble up immediately so outer `driveUploadFileWithNetworkRetry` can show waiting UI. */
export function throwIfBrowserOffline(lastError: unknown): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw lastError instanceof Error ? lastError : new TypeError('Failed to fetch');
  }
}

/** After a network failure: wait for the tab to be foreground, then a short backoff. */
export async function waitBeforeUploadRetry(delayMs: number): Promise<void> {
  await waitForDocumentVisible();
  if (delayMs > 0) await sleep(delayMs);
}

/**
 * Why the last attempt failed. A 429 or 5xx carries Drive's `Retry-After`; a dropped
 * connection carries nothing.
 */
export type UploadRetryCause = { kind: 'network' } | { kind: 'http'; retryAfter: string | null };

/**
 * Wait before retry `attempt`. The fixed table rides out network blips and tab suspends. A
 * 429 or 5xx also waits at least Drive's `Retry-After`, with jitter, like every request that
 * goes through `driveFetch`, so a throttled upload never retries early or in step with others.
 */
export function driveUploadRetryDelayMs(
  attempt: number,
  cause: UploadRetryCause,
  nowMs: number = Date.now(),
  rng: () => number = Math.random,
): number {
  const floor = CHUNK_RETRY_DELAYS_MS[Math.min(attempt, CHUNK_RETRY_DELAYS_MS.length - 1)]!;
  if (cause.kind === 'network') return floor;
  return Math.max(floor, computeDriveRetryWaitMs(cause.retryAfter, attempt, nowMs, rng));
}

/**
 * Give up once Drive has refused the same request with a 429 or 5xx more than
 * `DRIVE_MAX_RETRY_ATTEMPTS` times, as `driveFetch` does. Each of those retries waits out
 * `Retry-After` (up to two minutes), so the longer fixed table would stall an upload for many
 * minutes. Network blips keep the fixed table: they say nothing about load on Drive.
 */
export function throwIfDriveKeepsRefusing(httpRetries: number, lastError: unknown): void {
  if (httpRetries <= DRIVE_MAX_RETRY_ATTEMPTS) return;
  throw lastError instanceof Error ? lastError : new DriveHttpError('Drive kept refusing the upload.', 0);
}
