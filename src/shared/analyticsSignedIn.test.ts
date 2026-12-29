import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { ENCORE_GOOGLE_IDENTITY_STORAGE_KEY } from './google/encoreGoogleTokenStorage';

const SOURCE = readFileSync(resolve(process.cwd(), 'public/scripts/analytics.js'), 'utf8');

/** Runs the served script against a stand-in page and returns everything it queued for Google. */
function queuedFor(getItem: (key: string) => string | null): unknown[][] {
  const window: Record<string, unknown> = {
    location: { pathname: '/count/' },
    localStorage: { getItem },
  };
  const document = {
    readyState: 'complete',
    referrer: '',
    createElement: () => ({}),
    head: { appendChild: () => undefined },
  };
  runInNewContext(SOURCE, { window, document, console, setTimeout: (run: () => void) => run() });
  return (window.dataLayer as ArrayLike<unknown>[]).map((entry) => Array.from(entry));
}

function signedIn(queued: unknown[][]): unknown {
  const config = queued.find(([command]) => command === 'config');
  return (config?.[2] as { user_properties?: { signed_in?: unknown } })?.user_properties?.signed_in;
}

const stored = (value: string) => (key: string) =>
  key === ENCORE_GOOGLE_IDENTITY_STORAGE_KEY ? value : null;

describe('analytics signed_in marker', () => {
  it('says yes for a signed-in browser, and sends neither the email nor the name', () => {
    const queued = queuedFor(
      stored(JSON.stringify({ email: 'person@example.com', displayName: 'Example Person', rememberedAtMs: 1 }))
    );
    expect(signedIn(queued)).toBe('yes');
    // The visit event is queued too, so this covers events as well as the config.
    expect(queued.some(([command]) => command === 'event')).toBe(true);
    expect(JSON.stringify(queued)).not.toMatch(/person@|Example Person/);
  });

  it('says no when nobody has signed in', () => {
    expect(signedIn(queuedFor(() => null))).toBe('no');
    expect(signedIn(queuedFor(stored(JSON.stringify({ email: ' ' }))))).toBe('no');
  });

  it('says unknown, not no, when storage cannot be read', () => {
    const blocked = () => {
      throw new Error('storage is blocked');
    };
    expect(signedIn(queuedFor(blocked))).toBe('unknown');
    expect(signedIn(queuedFor(stored('{not json')))).toBe('unknown');
  });
});
