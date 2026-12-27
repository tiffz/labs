import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import * as pageLoad from '../../scripts/page-load-report.mjs';

const { findProblems, firstDownloads, hideSystemFonts, worstBurst } = pageLoad;
const good = { kb: 500, shift: 0, moved: undefined, hiddenIcons: [] };

describe('page load report', () => {
  it('passes a page that matches its baseline', () => {
    expect(findProblems(good, 500)).toEqual([]);
  });

  it('fails a page that grew: the 4 MB icon font, on a 500 KB app', () => {
    expect(findProblems({ ...good, kb: 4_500 }, 500)).toEqual([expect.stringContaining('downloads 4500 KB')]);
  });

  it('lets a small page move by less than 30 KB', () => {
    expect(findProblems({ ...good, kb: 125 }, 100)).toEqual([]);
  });

  it('fails a page that jumps, and names what moved', () => {
    expect(findProblems({ ...good, shift: 0.187, moved: 'section.staff' }, 500)).toEqual([
      expect.stringContaining('section.staff moved most'),
    ]);
  });

  it('fails a page with an icon that never drew', () => {
    expect(findProblems({ ...good, hiddenIcons: ['play_arrow'] }, 500)).toEqual([expect.stringContaining('play_arrow')]);
  });

  it('fails an app nobody recorded', () => {
    expect(findProblems(good, undefined)).toEqual([expect.stringContaining('has no baseline')]);
  });

  it('counts the web font a Mac would skip for its own', () => {
    expect(hideSystemFonts(`font-family:-apple-system,"Segoe UI",Roboto,sans-serif`)).toBe(
      `font-family:NoSuchFont,"NoSuchFont",Roboto,sans-serif`,
    );
  });

  it('leaves web fonts, stand-ins and system-ui alone', () => {
    const css = `font-family:Inter,"Inter Fallback",system-ui;--x-Helvetica:1`;
    expect(hideSystemFonts(css)).toBe(css);
  });

  it('counts a font that arrived twice once, as a browser with a cache would', () => {
    const font = { url: '/assets/bravura.woff2', bytes: 242 };
    const page = { url: '/maqam/', bytes: 10 };
    expect(firstDownloads([page, font, font])).toBe(252);
    // A copy cut short, or answered from the cache, must not replace the full one.
    expect(firstDownloads([font, { ...font, bytes: 0 }])).toBe(242);
  });

  it('scores a burst of shifts together, and bursts a second apart on their own', () => {
    const shifts = [
      { time: 100, value: 0.02 },
      { time: 600, value: 0.03 },
      { time: 3_000, value: 0.01 },
    ];
    expect(worstBurst(shifts)).toBeCloseTo(0.05);
  });
});
