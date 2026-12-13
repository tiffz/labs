import { describe, expect, it } from 'vitest';
import { looksLikeId, normalizeRoute, scrubMessage } from './scrub';

/**
 * Everything the worker stores is printed in a PUBLIC GitHub issue. These are the shapes of
 * personal data a crash message or route has carried, or plausibly could.
 */
describe('scrubMessage', () => {
  it('drops query strings and folds asset hashes, so one crash groups across deploys', () => {
    const a = scrubMessage(
      'Failed to fetch dynamically imported module: https://labs.tiffzhang.com/encore/js/PerformancesScreen-BxY12_3a.js?v=1&token=abc'
    );
    const b = scrubMessage(
      'Failed to fetch dynamically imported module: https://labs.tiffzhang.com/encore/js/PerformancesScreen-Zz9_k2Lm.js'
    );
    expect(a).toBe(
      'Failed to fetch dynamically imported module: https://labs.tiffzhang.com/encore/js/PerformancesScreen-<hash>.js'
    );
    expect(b).toBe(a);
  });

  it('removes emails, UUIDs, long ids and double-quoted text', () => {
    const out = scrubMessage(
      'Drive save failed for jane.doe@example.com: "My secret song" (file 1AbCdEfGhIjKlMnOpQrStUv123, session 3f9a2c1e-1111-4222-8333-123456789abc, blob deadbeefdeadbeef)'
    );
    expect(out).toBe(
      'Drive save failed for <email>: "<text>" (file <id>, session <uuid>, blob <id>)'
    );
  });

  it('keeps single-quoted property names, which are what makes a TypeError useful', () => {
    expect(
      scrubMessage(
        "TypeError: Cannot read properties of undefined (reading 'title')"
      )
    ).toBe("TypeError: Cannot read properties of undefined (reading 'title')");
  });

  it('folds sizes and long numbers so heap reports group, but keeps status codes', () => {
    expect(
      scrubMessage(
        'Heap pressure: 812MB of 4096MB (85%) — approaching an out-of-memory tab kill'
      )
    ).toBe(
      'Heap pressure: <n>MB of <n>MB (<n>%) — approaching an out-of-memory tab kill'
    );
    expect(
      scrubMessage('Request failed with status 404 at position 123456')
    ).toBe('Request failed with status 404 at position <n>');
  });

  it('cannot break out of a Markdown code span or fence', () => {
    expect(scrubMessage('```\n@everyone see `here`')).not.toContain('`');
  });

  it('strips control and bidi characters, collapses whitespace, and caps length', () => {
    expect(scrubMessage('a\u0000b\u202ec\n\n  d')).toBe('a b c d');
    expect(scrubMessage('x'.repeat(1000))).toHaveLength(300);
    expect(scrubMessage('   ')).toBe('Unknown error');
  });

  it('folds id segments inside URLs on other hosts too', () => {
    expect(
      scrubMessage(
        'GET https://www.googleapis.com/drive/v3/files/1AbCdEfGhIjKlMnOpQ?alt=media 403'
      )
    ).toBe('GET https://www.googleapis.com/drive/v3/files/:id 403');
  });
});

describe('normalizeRoute', () => {
  it('keeps path and hash route, drops every query, folds ids', () => {
    expect(
      normalizeRoute(
        '/encore/?share=sekrit#/song/3f9a2c1e-1111-4222-8333-123456789abc?tab=notes'
      )
    ).toBe('/encore/#/song/:id');
    expect(
      normalizeRoute('https://labs.tiffzhang.com/drums/?rhythm=D-T-#x')
    ).toBe('/drums/#x');
    expect(normalizeRoute('/stanza/song/123')).toBe('/stanza/song/:id');
  });

  it('reads an empty or hostile route as the root', () => {
    expect(normalizeRoute('')).toBe('/');
    expect(normalizeRoute('/a/<script>"x"</script>')).toBe('/a/scriptx/script');
  });
});

describe('looksLikeId', () => {
  it('separates records from screens', () => {
    expect(looksLikeId('library')).toBe(false);
    expect(looksLikeId('performances')).toBe(false);
    expect(looksLikeId('v3')).toBe(false);
    expect(looksLikeId('1AbCdEfGh')).toBe(true);
    expect(looksLikeId('42917')).toBe(true);
    expect(looksLikeId('jane%40example.com')).toBe(true);
  });
});
