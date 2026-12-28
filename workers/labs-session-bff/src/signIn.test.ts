import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env, KVNamespaceLike } from './constants';
import worker from './index';

/** ADR 0014: the refresh token never reaches the browser, and tokens go only to Labs pages. */
const LABS = 'https://labs.example';
const WORKER = 'https://bff.example';
const REFRESH = 'the-long-lived-refresh-token';

function makeEnv() {
  const stored = new Map<string, string>();
  const kv = {
    get: async (k: string) => stored.get(k) ?? null,
    put: async (k: string, v: string) => void stored.set(k, v),
    delete: async (k: string) => void stored.delete(k),
  } as unknown as KVNamespaceLike;
  const env: Env = {
    SESSION_KV: kv,
    GOOGLE_CLIENT_ID: 'client',
    GOOGLE_CLIENT_SECRET: 'the-client-secret',
    SESSION_SIGNING_KEY: 'a'.repeat(64),
    REFRESH_ENCRYPTION_KEY: 'b'.repeat(64),
    ALLOWED_ORIGINS: LABS,
  };
  return { env, stored };
}

const everything = async (res: Response) =>
  `${JSON.stringify([...res.headers])}${await res.clone().text()}`;

afterEach(() => vi.unstubAllGlobals());

describe('Google sign-in', () => {
  it('signs in and refreshes without ever sending the refresh token out', async () => {
    vi.stubGlobal('fetch', async (url: string) =>
      Response.json(
        url.includes('userinfo')
          ? { sub: 'user-1', email: 'a@example.com', name: 'A' }
          : { access_token: 'short-lived', expires_in: 3600, refresh_token: REFRESH },
      ),
    );
    const { env, stored } = makeEnv();
    const call = (path: string, headers: Record<string, string> = {}) =>
      worker.fetch(new Request(`${WORKER}${path}`, { headers }), env);

    const start = await call(`/v1/oauth/google/start?return_origin=${LABS}&popup=1`, { Origin: LABS });
    const { authUrl } = (await start.clone().json()) as { authUrl: string };
    const state = new URL(authUrl).searchParams.get('state');
    const callback = await call(`/v1/oauth/google/callback?code=c&state=${state}`);
    const cookie = callback.headers.get('Set-Cookie')!;
    expect(cookie).toContain('HttpOnly');
    const token = await call('/v1/session/google/access-token', {
      Origin: LABS,
      Cookie: cookie.split(';')[0]!,
    });

    // Both replies really carry the access token, so the checks below look at a working sign-in.
    expect(await everything(callback)).toContain('short-lived');
    expect(await everything(token)).toContain('short-lived');
    for (const res of [start, callback, token]) {
      expect(await everything(res)).not.toContain(REFRESH);
      expect(await everything(res)).not.toContain('the-client-secret');
    }
    expect([...stored.values()].join()).not.toContain(REFRESH);
  });

  it.each(['https://evil.example', `${LABS}.evil.example`, 'javascript:alert(1)', ''])(
    'refuses to start a sign-in that would hand the token to %j',
    async (origin) => {
      const { env, stored } = makeEnv();
      const url = `${WORKER}/v1/oauth/google/start?popup=1&return_origin=${encodeURIComponent(origin)}`;
      expect((await worker.fetch(new Request(url), env)).status).toBe(400);
      expect(stored.size).toBe(0);
    },
  );
});
