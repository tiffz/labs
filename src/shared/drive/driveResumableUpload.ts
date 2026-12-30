import { releaseWakeLock, requestWakeLock } from '../audio/wakeLock';
import {
  DriveHttpError,
  formatDriveRequestFailure,
  isTransientDriveHttpStatus,
} from './driveFetchErrors';
import { runWithDriveConcurrencyLimit } from './driveRequestGovernor';
import {
  CHUNK_RETRY_DELAYS_MS,
  driveUploadRetryDelayMs,
  driveUploadXhrPut,
  isRetryableDriveUploadNetworkError,
  nextByteAfterDriveRange,
  parseDriveResumableRangeHeader,
  throwIfBrowserOffline,
  throwIfDriveKeepsRefusing,
  waitBeforeUploadRetry,
  waitForDocumentVisible,
  xhrTimeoutMsForBytes,
  type DriveUploadHttpResult,
  type UploadRetryCause,
} from './driveResumableUploadTransport';

export {
  driveUploadRetryDelayMs,
  driveUploadXhrPut,
  isRetryableDriveUploadNetworkError,
  nextByteAfterDriveRange,
  parseDriveResumableRangeHeader,
  waitForDocumentVisible,
  xhrTimeoutMsForBytes,
  type DriveUploadHttpResult,
};

/** Drive requires non-final chunks to be multiples of 256 KiB. */
export const DRIVE_RESUMABLE_CHUNK_MULTIPLE_BYTES = 256 * 1024;

/** ~5 MiB chunks — large enough to be efficient, small enough to survive tab suspend. */
export const DRIVE_RESUMABLE_CHUNK_BYTES = 20 * DRIVE_RESUMABLE_CHUNK_MULTIPLE_BYTES;

const MAX_SESSION_RESTARTS = 3;

export type DriveUploadProgress = {
  bytesSent: number;
  bytesTotal: number;
  /** `'waiting'` while paused for a Drive 429/5xx retry (`Retry-After` / backoff). */
  phase?: 'uploading' | 'waiting';
  /** Planned wait duration in ms when `phase === 'waiting'`. */
  retryWaitMs?: number;
};

async function putChunk(opts: {
  sessionUri: string;
  chunk: Blob;
  start: number;
  endInclusive: number;
  total: number;
  mimeType: string;
  put?: typeof driveUploadXhrPut;
  onChunkByteProgress?: (loadedInChunk: number) => void;
}): Promise<DriveUploadHttpResult> {
  const {
    sessionUri,
    chunk,
    start,
    endInclusive,
    total,
    mimeType,
    put = driveUploadXhrPut,
    onChunkByteProgress,
  } = opts;
  // Each chunk takes a slot in the shared Drive governor, so a large upload counts against
  // the same in-flight cap as every other Drive request.
  return runWithDriveConcurrencyLimit(() =>
    put({
      url: sessionUri,
      headers: {
        'Content-Type': mimeType,
        'Content-Range': `bytes ${start}-${endInclusive}/${total}`,
      },
      body: chunk,
      timeoutMs: xhrTimeoutMsForBytes(chunk.size),
      onUploadProgress: onChunkByteProgress
        ? (loaded) => {
            onChunkByteProgress(loaded);
          }
        : undefined,
    }),
  );
}

/** Empty PUT to learn how many bytes Drive already has for this session. */
export async function queryDriveResumableUploadStatus(
  sessionUri: string,
  totalBytes: number,
  put: typeof driveUploadXhrPut = driveUploadXhrPut,
): Promise<{ nextByte: number; completed: boolean; body?: string }> {
  const res = await runWithDriveConcurrencyLimit(() =>
    put({
      url: sessionUri,
      headers: {
        'Content-Range': `bytes */${totalBytes}`,
      },
      body: null,
      timeoutMs: 60_000,
    }),
  );
  const text = res.body;
  if (res.status === 200 || res.status === 201) {
    return { nextByte: totalBytes, completed: true, body: text };
  }
  if (res.status === 308) {
    return { nextByte: nextByteAfterDriveRange(res.getHeader('Range')), completed: false };
  }
  if (res.status === 404 || res.status === 410) {
    throw new DriveHttpError(
      formatDriveRequestFailure('PUT', 'upload/resumable (status)', res.status, text),
      res.status,
      text,
    );
  }
  throw new DriveHttpError(
    formatDriveRequestFailure('PUT', 'upload/resumable (status)', res.status, text),
    res.status,
    text,
    res.getHeader('Retry-After'),
  );
}

/**
 * After a successful chunk PUT that returned 308: prefer Drive's Range cursor.
 * If Range is missing (CORS), assume the chunk we just sent was accepted — otherwise
 * multi-chunk browser uploads stall forever on the first chunk.
 */
export function resolveOffsetAfterChunk308(opts: {
  rangeHeader: string | null;
  chunkStart: number;
  chunkEndExclusive: number;
}): number {
  const fromRange = nextByteAfterDriveRange(opts.rangeHeader);
  if (fromRange > opts.chunkStart) return fromRange;
  return opts.chunkEndExclusive;
}

async function uploadChunksFromOffset(opts: {
  sessionUri: string;
  file: Blob;
  mimeType: string;
  startByte: number;
  chunkBytes: number;
  put?: typeof driveUploadXhrPut;
  onProgress?: (progress: DriveUploadProgress) => void;
}): Promise<string> {
  const { sessionUri, file, mimeType, chunkBytes, put = driveUploadXhrPut, onProgress } = opts;
  const total = file.size;
  let offset = opts.startByte;
  const report = (bytesSent: number) => {
    onProgress?.({ bytesSent: Math.min(bytesSent, total), bytesTotal: total, phase: 'uploading' });
  };
  report(offset);

  while (offset < total) {
    const endExclusive = Math.min(offset + chunkBytes, total);
    const endInclusive = endExclusive - 1;
    const chunk = file.slice(offset, endExclusive);
    const chunkStart = offset;

    let lastError: unknown = null;
    let retryCause: UploadRetryCause = { kind: 'network' };
    let httpRetries = 0;
    let advanced = false;

    for (let attempt = 0; attempt < CHUNK_RETRY_DELAYS_MS.length; attempt += 1) {
      if (attempt > 0) {
        throwIfBrowserOffline(lastError);
        if (retryCause.kind === 'http') httpRetries += 1;
        throwIfDriveKeepsRefusing(httpRetries, lastError);
        const waitMs = driveUploadRetryDelayMs(attempt, retryCause);
        if (retryCause.kind === 'http') {
          onProgress?.({
            bytesSent: Math.min(offset, total),
            bytesTotal: total,
            phase: 'waiting',
            retryWaitMs: waitMs,
          });
        }
        await waitBeforeUploadRetry(waitMs);
      }
      try {
        const res = await putChunk({
          sessionUri,
          chunk,
          start: offset,
          endInclusive,
          total,
          mimeType,
          put,
          onChunkByteProgress: (loaded) => {
            report(chunkStart + loaded);
          },
        });
        const text = res.body;

        if (res.status === 200 || res.status === 201) {
          report(total);
          return text;
        }
        if (res.status === 308) {
          offset = resolveOffsetAfterChunk308({
            rangeHeader: res.getHeader('Range'),
            chunkStart,
            chunkEndExclusive: endExclusive,
          });
          report(offset);
          advanced = true;
          break;
        }
        if (res.status === 404 || res.status === 410) {
          throw new DriveHttpError(
            formatDriveRequestFailure('PUT', 'upload/resumable', res.status, text),
            res.status,
            text,
          );
        }
        if (isTransientDriveHttpStatus(res.status)) {
          lastError = new DriveHttpError(
            formatDriveRequestFailure('PUT', 'upload/resumable', res.status, text),
            res.status,
            text,
          );
          retryCause = { kind: 'http', retryAfter: res.getHeader('Retry-After') };
          continue;
        }
        throw new DriveHttpError(
          formatDriveRequestFailure('PUT', 'upload/resumable', res.status, text),
          res.status,
          text,
        );
      } catch (err) {
        lastError = err;
        retryCause = { kind: 'network' };
        if (err instanceof DriveHttpError && (err.status === 404 || err.status === 410)) {
          throw err;
        }
        if (!isRetryableDriveUploadNetworkError(err)) throw err;

        throwIfBrowserOffline(err);

        await waitForDocumentVisible();

        // After network blip / suspend: ask Drive how far we got, then resume.
        try {
          const status = await queryDriveResumableUploadStatus(sessionUri, total, put);
          if (status.completed && status.body != null) {
            report(total);
            return status.body;
          }
          if (status.nextByte > offset) {
            offset = status.nextByte;
            report(offset);
            advanced = true;
            break;
          }
        } catch (statusErr) {
          if (statusErr instanceof DriveHttpError && (statusErr.status === 404 || statusErr.status === 410)) {
            throw statusErr;
          }
          lastError = statusErr;
          // A throttled status query asks for the same wait as a throttled chunk.
          if (statusErr instanceof DriveHttpError && isTransientDriveHttpStatus(statusErr.status)) {
            retryCause = { kind: 'http', retryAfter: statusErr.retryAfter ?? null };
          }
        }
      }
    }

    if (!advanced) {
      throw lastError instanceof Error
        ? lastError
        : new DriveHttpError('Drive resumable upload failed after retries.', 0);
    }
  }

  const status = await queryDriveResumableUploadStatus(sessionUri, total, put);
  if (status.completed && status.body != null) {
    report(total);
    return status.body;
  }
  throw new DriveHttpError(
    'Drive resumable upload finished sending bytes but did not return a file id.',
    0,
  );
}

export type DriveResumableUploadInit = {
  accessToken: string;
  file: Blob;
  parents: string[];
  fileName: string;
  mimeType: string;
  chunkBytes?: number;
  onProgress?: (progress: DriveUploadProgress) => void;
  /** Injected for tests. */
  fetchInitSession?: (args: {
    accessToken: string;
    fileName: string;
    parents: string[];
    mimeType: string;
    size: number;
    onThrottleWait?: (waitMs: number) => void;
  }) => Promise<string>;
  /** Injected for tests — production uses XHR so 308 is readable. */
  put?: typeof driveUploadXhrPut;
};

async function defaultInitSession(args: {
  accessToken: string;
  fileName: string;
  parents: string[];
  mimeType: string;
  size: number;
  onThrottleWait?: (waitMs: number) => void;
}): Promise<string> {
  const UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
  let lastError: unknown = null;
  let retryCause: UploadRetryCause = { kind: 'network' };
  let httpRetries = 0;
  for (let attempt = 0; attempt < CHUNK_RETRY_DELAYS_MS.length; attempt += 1) {
    if (attempt > 0) {
      throwIfBrowserOffline(lastError);
      if (retryCause.kind === 'http') httpRetries += 1;
      throwIfDriveKeepsRefusing(httpRetries, lastError);
      const waitMs = driveUploadRetryDelayMs(attempt, retryCause);
      if (retryCause.kind === 'http') {
        args.onThrottleWait?.(waitMs);
      }
      await waitBeforeUploadRetry(waitMs);
    }
    try {
      const { init, initText } = await runWithDriveConcurrencyLimit(async () => {
        const res = await fetch(`${UPLOAD_BASE}/files?uploadType=resumable&fields=id,size&supportsAllDrives=true`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${args.accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': args.mimeType,
            'X-Upload-Content-Length': String(args.size),
          },
          body: JSON.stringify({ name: args.fileName, parents: args.parents }),
        });
        return { init: res, initText: await res.text() };
      });
      if (!init.ok) {
        const err = new DriveHttpError(
          formatDriveRequestFailure('POST', 'upload/resumable (init)', init.status, initText),
          init.status,
          initText,
        );
        if (isTransientDriveHttpStatus(init.status)) {
          lastError = err;
          retryCause = { kind: 'http', retryAfter: init.headers.get('Retry-After') };
          continue;
        }
        throw err;
      }
      const location = init.headers.get('Location');
      if (!location) {
        throw new DriveHttpError(
          formatDriveRequestFailure('POST', 'upload/resumable (no Location)', init.status, initText),
          init.status,
          initText,
        );
      }
      return location;
    } catch (err) {
      lastError = err;
      retryCause = { kind: 'network' };
      if (err instanceof DriveHttpError && !isTransientDriveHttpStatus(err.status)) throw err;
      if (!isRetryableDriveUploadNetworkError(err) && !(err instanceof DriveHttpError)) throw err;
      throwIfBrowserOffline(err);
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new DriveHttpError('Drive resumable upload init failed after retries.', 0);
}

/**
 * Chunked Drive resumable upload with status-query resume after network suspend / transient errors.
 * Session URI expiry (404/410) restarts the upload from byte 0 a limited number of times.
 *
 * Chunk PUTs use XHR (not fetch): browser fetch treats Drive's 308 Resume Incomplete as a redirect
 * and fails multi-chunk uploads even when Drive accepted the bytes.
 */
export async function uploadDriveFileResumableChunked(opts: DriveResumableUploadInit): Promise<{ id: string }> {
  const {
    accessToken,
    file,
    parents,
    fileName,
    mimeType,
    chunkBytes = DRIVE_RESUMABLE_CHUNK_BYTES,
    onProgress,
    fetchInitSession = defaultInitSession,
    put = driveUploadXhrPut,
  } = opts;

  if (file.size <= 0) {
    throw new DriveHttpError('Cannot upload an empty file (0 bytes).', 400);
  }

  await requestWakeLock();
  try {
    let lastError: unknown = null;
    for (let restart = 0; restart <= MAX_SESSION_RESTARTS; restart += 1) {
      try {
        await waitForDocumentVisible();
        const sessionUri = await fetchInitSession({
          accessToken,
          fileName,
          parents,
          mimeType,
          size: file.size,
          onThrottleWait: (retryWaitMs) => {
            onProgress?.({
              bytesSent: 0,
              bytesTotal: file.size,
              phase: 'waiting',
              retryWaitMs,
            });
          },
        });
        const putText = await uploadChunksFromOffset({
          sessionUri,
          file,
          mimeType,
          startByte: 0,
          chunkBytes,
          put,
          onProgress,
        });
        let parsed: { id: string; size?: string | number };
        try {
          parsed = JSON.parse(putText) as { id: string; size?: string | number };
        } catch {
          throw new DriveHttpError(
            formatDriveRequestFailure('PUT', 'upload/resumable (parse)', 200, putText),
            200,
            putText,
          );
        }
        if (parsed.size !== undefined && parsed.size !== null) {
          const reportedBytes = Number(parsed.size);
          if (!Number.isFinite(reportedBytes) || reportedBytes !== file.size) {
            throw new DriveHttpError(
              `Upload verification failed for ${fileName}: Drive has ${reportedBytes} bytes, expected ${file.size}.`,
              0,
              putText,
            );
          }
        }
        return { id: parsed.id };
      } catch (err) {
        lastError = err;
        const expired =
          err instanceof DriveHttpError && (err.status === 404 || err.status === 410);
        if (!expired || restart === MAX_SESSION_RESTARTS) throw err;
        await waitBeforeUploadRetry(1000);
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new DriveHttpError('Drive resumable upload failed.', 0);
  } finally {
    await releaseWakeLock();
  }
}
