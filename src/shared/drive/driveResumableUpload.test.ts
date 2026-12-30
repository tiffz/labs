// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DRIVE_RESUMABLE_CHUNK_MULTIPLE_BYTES,
  isRetryableDriveUploadNetworkError,
  nextByteAfterDriveRange,
  parseDriveResumableRangeHeader,
  queryDriveResumableUploadStatus,
  resolveOffsetAfterChunk308,
  uploadDriveFileResumableChunked,
  xhrTimeoutMsForBytes,
  type DriveUploadHttpResult,
} from './driveResumableUpload';
import { DriveHttpError } from './driveFetchErrors';
import {
  __resetDriveRequestGovernorForTests,
  DRIVE_MAX_RETRY_ATTEMPTS,
  driveInFlightRequestCount,
} from './driveRequestGovernor';

vi.mock('../audio/wakeLock', () => ({
  requestWakeLock: vi.fn(async () => undefined),
  releaseWakeLock: vi.fn(async () => undefined),
}));


describe('parseDriveResumableRangeHeader', () => {
  it('parses the last received byte', () => {
    expect(parseDriveResumableRangeHeader('bytes=0-524287')).toBe(524287);
    expect(parseDriveResumableRangeHeader('bytes=0-0')).toBe(0);
  });

  it('returns -1 when missing or malformed', () => {
    expect(parseDriveResumableRangeHeader(null)).toBe(-1);
    expect(parseDriveResumableRangeHeader('')).toBe(-1);
    expect(parseDriveResumableRangeHeader('bytes=*')).toBe(-1);
  });
});

describe('nextByteAfterDriveRange', () => {
  it('advances past the last received byte', () => {
    expect(nextByteAfterDriveRange('bytes=0-99')).toBe(100);
    expect(nextByteAfterDriveRange(null)).toBe(0);
  });
});

describe('resolveOffsetAfterChunk308', () => {
  it('uses Range when Drive reports progress', () => {
    expect(
      resolveOffsetAfterChunk308({
        rangeHeader: 'bytes=0-99',
        chunkStart: 0,
        chunkEndExclusive: 256,
      }),
    ).toBe(100);
  });

  it('falls back to the chunk end when Range is hidden (CORS)', () => {
    expect(
      resolveOffsetAfterChunk308({
        rangeHeader: null,
        chunkStart: 0,
        chunkEndExclusive: 256,
      }),
    ).toBe(256);
  });
});

describe('xhrTimeoutMsForBytes', () => {
  it('scales with size and stays within bounds', () => {
    expect(xhrTimeoutMsForBytes(1024)).toBeGreaterThanOrEqual(60_000);
    expect(xhrTimeoutMsForBytes(80 * 1024 * 1024)).toBeLessThanOrEqual(10 * 60_000);
    expect(xhrTimeoutMsForBytes(5 * 1024 * 1024)).toBeGreaterThan(xhrTimeoutMsForBytes(1024));
  });
});

describe('isRetryableDriveUploadNetworkError', () => {
  it('retries TypeError / network-looking messages', () => {
    expect(isRetryableDriveUploadNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isRetryableDriveUploadNetworkError(new Error('net::ERR_NETWORK_IO_SUSPENDED'))).toBe(true);
  });

  it('does not retry auth failures', () => {
    expect(isRetryableDriveUploadNetworkError(new DriveHttpError('nope', 401))).toBe(false);
    expect(isRetryableDriveUploadNetworkError(new DriveHttpError('nope', 403))).toBe(false);
  });
});

function mockPutResult(status: number, body: string, headers: Record<string, string> = {}): DriveUploadHttpResult {
  return {
    status,
    body,
    getHeader: (name) => {
      const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
      return key ? headers[key]! : null;
    },
  };
}

describe('uploadDriveFileResumableChunked', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('uploads a small file in one final chunk via XHR put', async () => {
    const file = new Blob(['hello-video'], { type: 'video/mp4' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('', {
          status: 200,
          headers: { Location: 'https://www.googleapis.com/upload/session/abc' },
        }),
      ),
    );
    const put = vi.fn(async () => mockPutResult(200, JSON.stringify({ id: 'file-1' })));

    const result = await uploadDriveFileResumableChunked({
      accessToken: 'tok',
      file,
      parents: ['folder'],
      fileName: 'clip.mp4',
      mimeType: 'video/mp4',
      chunkBytes: DRIVE_RESUMABLE_CHUNK_MULTIPLE_BYTES,
      put,
    });
    expect(result).toEqual({ id: 'file-1' });
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('rejects when Drive final response reports a byte size shorter than the uploaded file', async () => {
    const file = new Blob(['hello-video'], { type: 'video/mp4' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('', {
          status: 200,
          headers: { Location: 'https://www.googleapis.com/upload/session/short' },
        }),
      ),
    );
    const put = vi.fn(async () =>
      mockPutResult(200, JSON.stringify({ id: 'file-short', size: '3' })),
    );

    await expect(
      uploadDriveFileResumableChunked({
        accessToken: 'tok',
        file,
        parents: ['folder'],
        fileName: 'clip.mp4',
        mimeType: 'video/mp4',
        chunkBytes: DRIVE_RESUMABLE_CHUNK_MULTIPLE_BYTES,
        put,
      }),
    ).rejects.toThrow(/Upload verification failed|size|bytes/i);
  });

  it('reports a waiting phase with retryWaitMs while paused for a Drive 429 Retry-After (Row 54)', async () => {
    vi.useFakeTimers();
    const file = new Blob(['hello-video'], { type: 'video/mp4' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('', {
          status: 200,
          headers: { Location: 'https://www.googleapis.com/upload/session/throttled' },
        }),
      ),
    );
    let calls = 0;
    const put = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return mockPutResult(429, 'rateLimitExceeded', { 'Retry-After': '5' });
      }
      return mockPutResult(200, JSON.stringify({ id: 'file-ok', size: String(file.size) }));
    });
    const events: Array<{ bytesSent: number; bytesTotal: number; phase?: string; retryWaitMs?: number }> = [];

    const pending = uploadDriveFileResumableChunked({
      accessToken: 'tok',
      file,
      parents: ['folder'],
      fileName: 'clip.mp4',
      mimeType: 'video/mp4',
      chunkBytes: DRIVE_RESUMABLE_CHUNK_MULTIPLE_BYTES,
      put,
      onProgress: (p) => events.push({ ...p }),
    });

    await vi.runAllTimersAsync();
    await expect(pending).resolves.toEqual({ id: 'file-ok' });

    const waiting = events.find((e) => e.phase === 'waiting');
    expect(waiting).toBeDefined();
    expect(waiting!.retryWaitMs).toBeGreaterThanOrEqual(5_000);
    expect(events.at(-1)).toMatchObject({ bytesSent: file.size, bytesTotal: file.size, phase: 'uploading' });
  });

  it('advances through intermediate 308 responses even when Range is missing', async () => {
    const chunk = DRIVE_RESUMABLE_CHUNK_MULTIPLE_BYTES;
    const total = chunk + 10;
    const bytes = new Uint8Array(total);
    bytes.fill(3);
    const file = new Blob([bytes], { type: 'video/mp4' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('', {
          status: 200,
          headers: { Location: 'https://www.googleapis.com/upload/session/norange' },
        }),
      ),
    );

    const put = vi.fn(async ({ headers }: { headers: Record<string, string> }) => {
      const range = headers['Content-Range'];
      if (range === `bytes 0-${chunk - 1}/${total}`) {
        // Simulate CORS-hidden Range — the bug that stalled multi-chunk browser uploads.
        return mockPutResult(308, '');
      }
      if (range === `bytes ${chunk}-${total - 1}/${total}`) {
        return mockPutResult(200, JSON.stringify({ id: 'file-norange' }));
      }
      throw new Error(`unexpected range ${range}`);
    });

    await expect(
      uploadDriveFileResumableChunked({
        accessToken: 'tok',
        file,
        parents: ['folder'],
        fileName: 'mid.mp4',
        mimeType: 'video/mp4',
        chunkBytes: chunk,
        put,
      }),
    ).resolves.toEqual({ id: 'file-norange' });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it('resumes after a network failure by querying Range and continuing', async () => {
    vi.useFakeTimers();
    const chunk = DRIVE_RESUMABLE_CHUNK_MULTIPLE_BYTES;
    const total = chunk * 2 + 10;
    const bytes = new Uint8Array(total);
    bytes.fill(7);
    const file = new Blob([bytes], { type: 'video/mp4' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('', {
          status: 200,
          headers: { Location: 'https://www.googleapis.com/upload/session/resume' },
        }),
      ),
    );

    let dataPuts = 0;
    const put = vi.fn(async ({ headers }: { headers: Record<string, string> }) => {
      const range = headers['Content-Range'];

      if (range === `bytes */${total}`) {
        return mockPutResult(308, '', { Range: `bytes=0-${chunk - 1}` });
      }

      dataPuts += 1;
      if (dataPuts === 1) {
        return mockPutResult(308, '', { Range: `bytes=0-${chunk - 1}` });
      }
      if (dataPuts === 2) {
        throw new TypeError('Failed to fetch');
      }
      if (dataPuts === 3) {
        expect(range).toBe(`bytes ${chunk}-${chunk * 2 - 1}/${total}`);
        return mockPutResult(308, '', { Range: `bytes=0-${chunk * 2 - 1}` });
      }
      expect(range).toBe(`bytes ${chunk * 2}-${total - 1}/${total}`);
      return mockPutResult(200, JSON.stringify({ id: 'file-2' }));
    });

    const pending = uploadDriveFileResumableChunked({
      accessToken: 'tok',
      file,
      parents: ['folder'],
      fileName: 'big.mp4',
      mimeType: 'video/mp4',
      chunkBytes: chunk,
      put,
    });

    await vi.runAllTimersAsync();
    await expect(pending).resolves.toEqual({ id: 'file-2' });
    expect(dataPuts).toBeGreaterThanOrEqual(4);
  });

  it('throws immediately when offline so callers can show waiting UI', async () => {
    const file = new Blob(['offline'], { type: 'video/mp4' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('', {
          status: 200,
          headers: { Location: 'https://www.googleapis.com/upload/session/offline' },
        }),
      ),
    );
    vi.stubGlobal('navigator', { onLine: false } as Navigator);

    const put = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    await expect(
      uploadDriveFileResumableChunked({
        accessToken: 'tok',
        file,
        parents: ['folder'],
        fileName: 'clip.mp4',
        mimeType: 'video/mp4',
        chunkBytes: DRIVE_RESUMABLE_CHUNK_MULTIPLE_BYTES,
        put,
      }),
    ).rejects.toThrow('Failed to fetch');
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('restarts the session when Drive returns 404 for a stale upload URI', async () => {
    vi.useFakeTimers();
    const file = new Blob(['abc'], { type: 'video/mp4' });
    let inits = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        inits += 1;
        return new Response('', {
          status: 200,
          headers: { Location: `https://www.googleapis.com/upload/session/${inits}` },
        });
      }),
    );

    const put = vi.fn(async ({ url }: { url: string }) => {
      if (url.endsWith('/session/1')) return mockPutResult(404, 'gone');
      return mockPutResult(200, JSON.stringify({ id: 'file-3' }));
    });

    const pending = uploadDriveFileResumableChunked({
      accessToken: 'tok',
      file,
      parents: ['folder'],
      fileName: 'retry.mp4',
      mimeType: 'video/mp4',
      put,
    });
    await vi.runAllTimersAsync();
    await expect(pending).resolves.toEqual({ id: 'file-3' });
    expect(inits).toBe(2);
  });
});

describe('queryDriveResumableUploadStatus', () => {
  it('returns next byte from 308 Range', async () => {
    const put = vi.fn(async () => mockPutResult(308, '', { Range: 'bytes=0-1023' }));
    await expect(queryDriveResumableUploadStatus('https://session', 5000, put)).resolves.toEqual({
      nextByte: 1024,
      completed: false,
    });
  });
});

describe('uploads go through the shared Drive request governor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    __resetDriveRequestGovernorForTests();
  });

  function stubSessionStart(record?: () => void) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        record?.();
        return new Response('', {
          status: 200,
          headers: { Location: 'https://www.googleapis.com/upload/session/governed' },
        });
      }),
    );
  }

  it('holds a governor slot for the session start, every chunk and every status query', async () => {
    // Each request records how many Drive requests hold a slot while it runs. Outside the
    // governor that count is 0, so a burst of uploads could exceed the in-flight cap.
    const slotsHeld: number[] = [];
    const record = () => slotsHeld.push(driveInFlightRequestCount());
    stubSessionStart(record);
    const chunk = DRIVE_RESUMABLE_CHUNK_MULTIPLE_BYTES;
    const file = new Blob([new Uint8Array(chunk + 10)], { type: 'video/mp4' });
    let puts = 0;
    const put = vi.fn(async () => {
      record();
      puts += 1;
      return puts === 1
        ? mockPutResult(308, '', { Range: `bytes=0-${chunk - 1}` })
        : mockPutResult(200, JSON.stringify({ id: 'file-governed' }));
    });

    await uploadDriveFileResumableChunked({
      accessToken: 'tok',
      file,
      parents: ['folder'],
      fileName: 'governed.mp4',
      mimeType: 'video/mp4',
      chunkBytes: chunk,
      put,
    });
    await queryDriveResumableUploadStatus('https://session', chunk + 10, put);

    // Session start, two chunks, one status query.
    expect(slotsHeld).toEqual([1, 1, 1, 1]);
  });

  it("waits out Drive's Retry-After before retrying a throttled chunk", async () => {
    vi.useFakeTimers();
    stubSessionStart();
    const file = new Blob(['throttled'], { type: 'video/mp4' });
    const put = vi
      .fn()
      .mockResolvedValueOnce(mockPutResult(503, 'busy', { 'Retry-After': '30' }))
      .mockResolvedValueOnce(mockPutResult(200, JSON.stringify({ id: 'file-throttled' })));

    const pending = uploadDriveFileResumableChunked({
      accessToken: 'tok',
      file,
      parents: ['folder'],
      fileName: 'throttled.mp4',
      mimeType: 'video/mp4',
      put,
    });

    await vi.advanceTimersByTimeAsync(29_000);
    expect(put).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toEqual({ id: 'file-throttled' });
    expect(put).toHaveBeenCalledTimes(2);
  });

  /** Track a promise without awaiting it, so a test can assert it is still pending. */
  function settle(promise: Promise<unknown>) {
    const state: { done: boolean; error?: unknown } = { done: false };
    promise.then(
      () => {
        state.done = true;
      },
      (error: unknown) => {
        state.done = true;
        state.error = error;
      },
    );
    return state;
  }

  it('gives up on a chunk Drive keeps throttling after DRIVE_MAX_RETRY_ATTEMPTS retries', async () => {
    vi.useFakeTimers();
    stubSessionStart();
    const put = vi.fn(async () => mockPutResult(429, 'slow down', { 'Retry-After': '120' }));

    const outcome = settle(
      uploadDriveFileResumableChunked({
        accessToken: 'tok',
        file: new Blob(['throttled'], { type: 'video/mp4' }),
        parents: ['folder'],
        fileName: 'throttled.mp4',
        mimeType: 'video/mp4',
        put,
      }),
    );
    // Three waits of about two minutes each. The fixed eight-step table would still be waiting.
    await vi.advanceTimersByTimeAsync(400_000);

    expect(outcome.done).toBe(true);
    expect(outcome.error).toBeInstanceOf(DriveHttpError);
    expect((outcome.error as DriveHttpError).status).toBe(429);
    expect(put).toHaveBeenCalledTimes(DRIVE_MAX_RETRY_ATTEMPTS + 1);
  });

  it('gives up on a session start Drive keeps throttling after DRIVE_MAX_RETRY_ATTEMPTS retries', async () => {
    vi.useFakeTimers();
    const sessionStart = vi.fn(
      async () => new Response('slow down', { status: 429, headers: { 'Retry-After': '120' } }),
    );
    vi.stubGlobal('fetch', sessionStart);
    const put = vi.fn(async () => mockPutResult(200, JSON.stringify({ id: 'never' })));

    const outcome = settle(
      uploadDriveFileResumableChunked({
        accessToken: 'tok',
        file: new Blob(['x'], { type: 'video/mp4' }),
        parents: ['folder'],
        fileName: 'never.mp4',
        mimeType: 'video/mp4',
        put,
      }),
    );
    await vi.advanceTimersByTimeAsync(400_000);

    expect(outcome.done).toBe(true);
    expect((outcome.error as DriveHttpError).status).toBe(429);
    expect(sessionStart).toHaveBeenCalledTimes(DRIVE_MAX_RETRY_ATTEMPTS + 1);
    expect(put).not.toHaveBeenCalled();
  });

  it("waits out Retry-After when the status query after a dropped chunk is throttled", async () => {
    vi.useFakeTimers();
    stubSessionStart();
    const put = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(mockPutResult(429, 'slow down', { 'Retry-After': '60' }))
      .mockResolvedValueOnce(mockPutResult(200, JSON.stringify({ id: 'file-after-status-429' })));

    const pending = uploadDriveFileResumableChunked({
      accessToken: 'tok',
      file: new Blob(['dropped'], { type: 'video/mp4' }),
      parents: ['folder'],
      fileName: 'dropped.mp4',
      mimeType: 'video/mp4',
      put,
    });

    // The dropped chunk, then the throttled status query. The chunk is not sent again early.
    await vi.advanceTimersByTimeAsync(59_000);
    expect(put).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toEqual({ id: 'file-after-status-429' });
    expect(put).toHaveBeenCalledTimes(3);
  });

  it("waits out Drive's Retry-After before retrying a throttled session start", async () => {
    vi.useFakeTimers();
    const sessionStart = vi
      .fn()
      .mockResolvedValueOnce(new Response('slow down', { status: 429, headers: { 'Retry-After': '20' } }))
      .mockResolvedValue(
        new Response('', {
          status: 200,
          headers: { Location: 'https://www.googleapis.com/upload/session/after-429' },
        }),
      );
    vi.stubGlobal('fetch', sessionStart);
    const put = vi.fn(async () => mockPutResult(200, JSON.stringify({ id: 'file-after-429' })));

    const pending = uploadDriveFileResumableChunked({
      accessToken: 'tok',
      file: new Blob(['x'], { type: 'video/mp4' }),
      parents: ['folder'],
      fileName: 'after-429.mp4',
      mimeType: 'video/mp4',
      put,
    });

    await vi.advanceTimersByTimeAsync(19_000);
    expect(sessionStart).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toEqual({ id: 'file-after-429' });
    expect(sessionStart).toHaveBeenCalledTimes(2);
  });
});
