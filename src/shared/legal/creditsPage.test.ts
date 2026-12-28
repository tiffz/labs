// @vitest-environment jsdom
/**
 * Licenses for borrowed data ask for their notices wherever the data goes, and Words sends the
 * dictionary to every visitor. The notices were once only in the repo, where no visitor sees them.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LABS_CREDITS_HREF } from './labsCredits';

const root = resolve(__dirname, '../../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

const page = new DOMParser().parseFromString(
  read(`public${LABS_CREDITS_HREF}`),
  'text/html'
);
const pageText = flat(page.body.textContent ?? '');
const notices = read('THIRD_PARTY_NOTICES.md');
const cmudict = notices.slice(
  notices.indexOf('Copyright (C) 1993-2015 Carnegie Mellon University'),
  notices.indexOf('## `cmu-pronouncing-dictionary` Notice')
);

describe('the public credits page', () => {
  it.each([
    ['CMUdict', cmudict],
    [
      'cmu-pronouncing-dictionary',
      read('node_modules/cmu-pronouncing-dictionary/license'),
    ],
    ['syllable', read('node_modules/syllable/license')],
  ])('holds the whole %s notice', (_name, notice) => {
    expect(flat(notice).length).toBeGreaterThan(500);
    expect(pageText).toContain(flat(notice));
    expect(flat(notices)).toContain(flat(notice));
  });

  it.each([
    [
      'Salamander Grand Piano by Alexander Holm',
      'https://creativecommons.org/licenses/by/3.0/',
    ],
    ['Z-Anatomy', 'https://creativecommons.org/licenses/by-sa/4.0/'],
  ])('credits %s and links its license', (credit, license) => {
    expect(pageText).toContain(credit);
    expect(page.querySelector(`a[href="${license}"]`)).not.toBeNull();
  });

  it.each(['public/legal/terms.html', 'public/legal/privacy.html'])(
    'is linked from %s',
    (path) => {
      expect(read(path)).toContain(`href="${LABS_CREDITS_HREF}"`);
    }
  );
});
