// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const root = document.documentElement;

/** Fresh module each time: the runtime starts once per page. */
async function start(load: (() => Promise<unknown[]>) | null) {
  vi.resetModules();
  Object.defineProperty(document, 'fonts', {
    value: load ? { load } : undefined,
    configurable: true,
  });
  const { initMaterialIconRuntime } = await import('./materialIconsBootstrap');
  initMaterialIconRuntime();
}

describe('initMaterialIconRuntime', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    root.className = '';
    document.body.innerHTML = '';
    Reflect.deleteProperty(document, 'fonts');
  });

  it('hides icons until the font arrives, then shows them', async () => {
    let arrive: (faces: unknown[]) => void = () => {};
    await start(() => new Promise((resolve) => (arrive = resolve)));
    expect(root.className).toBe('icons-pending');
    arrive([{}]);
    await vi.advanceTimersByTimeAsync(0);
    expect(root.className).toBe('icons-ready');
  });

  it('shows every icon even when the font lacks one on the page', async () => {
    document.body.innerHTML =
      '<span class="material-symbols-outlined">no_such_icon</span>';
    await start(async () => [{}]);
    await vi.advanceTimersByTimeAsync(0);
    expect(root.className).toBe('icons-ready');
  });

  it('asks again while the stylesheet has not declared the font', async () => {
    const load = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([{}]);
    await start(load);
    await vi.advanceTimersByTimeAsync(50);
    expect(root.className).toBe('icons-pending');
    await vi.advanceTimersByTimeAsync(100);
    expect(root.className).toBe('icons-ready');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps icon names hidden when the font fails to load', async () => {
    await start(() => Promise.reject(new Error('offline')));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(root.className).toBe('icons-pending');
  });

  it('shows icons at once in a browser without the font loading API', async () => {
    await start(null);
    expect(root.className).toBe('icons-ready');
  });
});
