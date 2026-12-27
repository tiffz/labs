import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import * as bundleSize from '../../scripts/bundle-size-report.mjs';

const { findProblem, firstPaintFiles } = bundleSize;

describe('bundle size gate', () => {
  it('counts the scripts and styles a page names, once each, and nothing from other sites', () => {
    const html = `
      <link rel="stylesheet" href="https://fonts.example.com/css/icons.css">
      <link rel="modulepreload" crossorigin href="/js/vendor-abc.js">
      <link rel="stylesheet" crossorigin href="/css/zines-abc.css">
      <link rel="icon" href="/icons/favicon.svg">
      <script type="module" crossorigin src="/js/zines-abc.js"></script>
      <script type="module" crossorigin src="/js/vendor-abc.js"></script>`;
    expect(firstPaintFiles(html)).toEqual(['js/vendor-abc.js', 'css/zines-abc.css', 'js/zines-abc.js']);
  });

  it.each([
    ['/zines/', 240, 175, 'the PDF library'],
    ['/stanza/', 434, 58, 'the MP3 encoder'],
    ['/lyrefly/', 360, 105, 'the table'],
    ['/drums/universal_tom/', 247, 182, 'the sheet music library'],
  ])('fails %s (%i KB) if %i KB comes back: %s', (route, kb, extra) => {
    expect(findProblem(route, kb + extra, kb)).toContain(`${route} needs ${kb + extra} KB before it can draw`);
    expect(findProblem(route, kb, kb)).toBeNull();
  });

  it('lets a tiny page move by less than 20 KB', () => {
    expect(findProblem('/', 20, 4)).toBeNull();
  });

  it('fails an app nobody recorded', () => {
    expect(findProblem('/new-app/', 230, undefined)).toContain('has no baseline');
  });
});
