import { describe, expect, it } from 'vitest';
import { handleRequest, readCappedText, type CrashStoreApi } from './handler';
import {
  crashSignature,
  MAX_BODY_BYTES,
  parseCrashReport,
  type CrashReport,
} from './report';
import { WindowLimiter } from './rateLimit';
import type { RecordOutcome } from './store';

const ORIGIN = 'https://labs.tiffzhang.com';
const env = { ALLOWED_ORIGINS: ORIGIN };

/** Records what reaches the store, so a test can prove a rejected request never got there. */
function fakeStore(outcome: RecordOutcome = 'new') {
  const recorded: Array<{
    signature: string;
    report: CrashReport;
    clientKey: string;
  }> = [];
  const store: CrashStoreApi = {
    async record(signature, report, clientKey) {
      recorded.push({ signature, report, clientKey });
      return outcome;
    },
    async digest() {
      return {
        version: 1,
        generatedAt: 0,
        signatures: [],
        overflow: 0,
        lastOverflowAt: null,
        maxSignatures: 300,
      };
    },
  };
  return { recorded, store: () => store };
}

const crash = {
  appId: 'encore',
  source: 'window-error',
  message: "TypeError: Cannot read properties of undefined (reading 'title')",
  route: '/encore/?share=x#/song/3f9a2c1e-1111-4222-8333-123456789abc',
  timestamp: 1,
};

/** What `navigator.sendBeacon(url, string)` sends. */
function beacon(
  body: string,
  headers: Record<string, string> = { Origin: ORIGIN }
) {
  return new Request('https://beacon.example/v1/crash', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8', ...headers },
    body,
  });
}

describe('POST /v1/crash', () => {
  it('stores a scrubbed report under its signature', async () => {
    const { recorded, store } = fakeStore();
    const res = await handleRequest(
      beacon(JSON.stringify(crash), {
        Origin: ORIGIN,
        'CF-Connecting-IP': '203.0.113.1',
      }),
      env,
      store
    );
    expect(res.status).toBe(202);
    expect(recorded).toHaveLength(1);
    expect(recorded[0].report).toEqual({
      app: 'encore',
      source: 'window-error',
      message:
        "TypeError: Cannot read properties of undefined (reading 'title')",
      route: '/encore/#/song/:id',
    });
    expect(recorded[0].signature).toBe(
      await crashSignature('encore', recorded[0].report.message)
    );
    expect(recorded[0].clientKey).toBe('203.0.113.1');
  });

  it.each([
    ['no Origin', beacon(JSON.stringify(crash), {}), 403],
    [
      'a foreign Origin',
      beacon(JSON.stringify(crash), { Origin: 'https://evil.example' }),
      403,
    ],
    ['a body over the cap', beacon('x'.repeat(MAX_BODY_BYTES + 1)), 413],
    ['a body that is not JSON', beacon('{nope'), 400],
    [
      'an unknown source',
      beacon(JSON.stringify({ ...crash, source: 'console' })),
      400,
    ],
    [
      'a malformed appId',
      beacon(JSON.stringify({ ...crash, appId: '../../x' })),
      400,
    ],
    [
      'an empty message',
      beacon(JSON.stringify({ ...crash, message: '  ' })),
      400,
    ],
    ['a JSON array', beacon('[]'), 400],
  ])(
    'refuses %s before it reaches the store',
    async (_label, request, status) => {
      const { recorded, store } = fakeStore();
      const res = await handleRequest(request, env, store);
      expect(res.status).toBe(status);
      expect(recorded).toHaveLength(0);
    }
  );

  it('answers 429 when the store says the caller is over its limit', async () => {
    const { store } = fakeStore('rate-limited');
    expect(
      (await handleRequest(beacon(JSON.stringify(crash)), env, store)).status
    ).toBe(429);
  });

  it('refuses GET', async () => {
    const { store } = fakeStore();
    expect(
      (
        await handleRequest(
          new Request('https://b.example/v1/crash'),
          env,
          store
        )
      ).status
    ).toBe(405);
  });
});

describe('GET /v1/digest and /health', () => {
  it('serves the digest uncached', async () => {
    const { store } = fakeStore();
    const res = await handleRequest(
      new Request('https://b.example/v1/digest'),
      env,
      store
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toMatchObject({ version: 1, signatures: [] });
  });

  it('answers 429 when the store refuses a digest', async () => {
    const store: CrashStoreApi = {
      record: async () => 'new',
      digest: async () => null,
    };
    expect(
      (
        await handleRequest(
          new Request('https://b.example/v1/digest'),
          env,
          () => store
        )
      ).status
    ).toBe(429);
  });

  it('reports health and 404s the rest', async () => {
    const { store } = fakeStore();
    expect(
      (await handleRequest(new Request('https://b.example/health'), env, store))
        .status
    ).toBe(200);
    expect(
      (
        await handleRequest(
          new Request('https://b.example/v1/other'),
          env,
          store
        )
      ).status
    ).toBe(404);
  });
});

describe('readCappedText', () => {
  it('stops reading a streamed body with no Content-Length once it passes the cap', async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(1024));
        if (pulled > 100) controller.close();
      },
    });
    const request = new Request('https://b.example/v1/crash', {
      method: 'POST',
      body: stream,
      duplex: 'half',
    } as RequestInit);
    expect(await readCappedText(request, 4096)).toBeNull();
    expect(pulled).toBeLessThan(10);
  });

  it('returns a small body whole', async () => {
    expect(await readCappedText(beacon('hello'), 4096)).toBe('hello');
  });
});

describe('parseCrashReport', () => {
  it('defaults a missing route to the root instead of refusing', () => {
    const result = parseCrashReport({ ...crash, route: undefined });
    expect(result.ok && result.report.route).toBe('/');
  });
});

describe('crashSignature', () => {
  it('splits by app and message, not by route or source', async () => {
    const a = await crashSignature('encore', 'x');
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(await crashSignature('encore', 'x')).toBe(a);
    expect(await crashSignature('stanza', 'x')).not.toBe(a);
    expect(await crashSignature('encore', 'y')).not.toBe(a);
  });
});

describe('WindowLimiter', () => {
  it('allows the limit per window, then refuses until the next window', () => {
    const limiter = new WindowLimiter(3, 1000);
    expect([1, 2, 3, 4].map(() => limiter.allow('ip', 5000))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(limiter.allow('other', 5000)).toBe(true);
    expect(limiter.allow('ip', 6000)).toBe(true);
  });

  it('cannot be grown without bound by a spray of keys', () => {
    const limiter = new WindowLimiter(1, 1000, 100);
    for (let i = 0; i < 1000; i += 1) limiter.allow(`ip-${i}`, 5000);
    expect(limiter.size).toBeLessThanOrEqual(100);
    // A new window frees the old keys.
    expect(limiter.allow('late', 6000)).toBe(true);
  });
});
