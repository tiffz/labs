// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addFirstPaintScripts, reloadWhenStale, SETTLING_CLASS } from './firstPaint';

const APP = '<html><head></head><body><div id="root"></div></body></html>';

describe('addFirstPaintScripts', () => {
  it('covers an app, and leaves the plain home page alone', () => {
    expect(addFirstPaintScripts(APP, 'v1')).toContain(SETTLING_CLASS);
    expect(
      addFirstPaintScripts('<html><head></head><body><h1>Hi</h1></body></html>', 'v1')
    ).not.toContain(SETTLING_CLASS);
  });

  it('writes scripts that run on their own', () => {
    const scripts = [...addFirstPaintScripts(APP, 'v1').matchAll(/<script>([\s\S]*?)<\/script>/g)];
    expect(scripts).toHaveLength(2);
    for (const [, code] of scripts) expect(() => new Function(code)).not.toThrow();
  });
});

describe('reloadWhenStale', () => {
  const reload = vi.fn();
  let newest: string;

  beforeEach(() => {
    sessionStorage.clear();
    reload.mockClear();
    vi.stubGlobal('location', { hostname: 'labs.test', pathname: '/zines/', reload });
    vi.stubGlobal('fetch', async () => ({ ok: true, text: async () => `${newest}\n` }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const visit = async (version: string) => {
    reloadWhenStale(version);
    await new Promise((done) => setTimeout(done, 5));
  };

  it('does not reload the newest version', async () => {
    newest = 'v1';
    await visit('v1');
    expect(reload).not.toHaveBeenCalled();
  });

  // A cache that kept serving the old page made it reload without end: 109 times in 3 seconds.
  it('reloads once when a cache keeps serving the old page', async () => {
    newest = 'v2';
    for (let load = 0; load < 5; load += 1) await visit('v1');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads again when a still newer version ships', async () => {
    newest = 'v2';
    await visit('v1');
    newest = 'v3';
    await visit('v1');
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('reloads an old app after a page that was up to date', async () => {
    newest = 'v2';
    await visit('v2');
    await visit('v1');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads each old page once', async () => {
    newest = 'v2';
    await visit('v1');
    location.pathname = '/words/';
    await visit('v1');
    await visit('v1');
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('stays put when the version cannot be read', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline');
    });
    await visit('v1');
    expect(reload).not.toHaveBeenCalled();
  });
});
