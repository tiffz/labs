import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import * as iconFont from '../../../../scripts/icon-font.mjs';

const { findIconNames, findMissingIcons } = iconFont;

const namesIn = (source: string) => {
  const { drawn, possible } = findIconNames(source) as {
    drawn: Set<string>;
    possible: Set<string>;
  };
  return { drawn: [...drawn], possible: [...possible] };
};

describe('findIconNames', () => {
  it('is certain about text inside an icon element', () => {
    expect(
      namesIn(`<span className="material-symbols-outlined">pets</span>`).drawn
    ).toEqual(['pets']);
  });

  it.each([
    [
      'a conditional',
      `<i className="material-icons">{on ? 'mic' : 'mic_off'}</i>`,
      ['mic', 'mic_off'],
    ],
    ['a prop', `<MaterialIcon name="hotel" />`, ['hotel']],
    [
      'a data file',
      `const award = { title: 'chair', icon: 'bolt' };`,
      ['bolt'],
    ],
    ['a helper call', `icon('save')`, ['save']],
    ['a name with an underscore', `const next = 'skip_next';`, ['skip_next']],
  ])('finds names in %s', (_what, source, expected) => {
    expect(namesIn(source).possible).toEqual(expected);
  });

  it('ignores ordinary words that share an icon’s name', () => {
    expect(namesIn(`const mode = 'search'; <p>home</p>`)).toEqual({
      drawn: [],
      possible: [],
    });
  });
});

describe('findMissingIcons', () => {
  const published = new Set(['pets', 'skip_next']);

  it('reports a drawn icon the font lacks, even one with an old name', () => {
    const scan = {
      drawn: new Map([['expand_more', 'a.tsx']]),
      possible: new Map(),
    };
    expect(findMissingIcons(scan, new Set(), published)).toEqual([
      ['expand_more', 'a.tsx'],
    ]);
  });

  it('reports a possible name only when it is a real icon', () => {
    const possible = new Map([
      ['skip_next', 'a.tsx'],
      ['user_id', 'b.tsx'],
    ]);
    expect(
      findMissingIcons({ drawn: new Map(), possible }, new Set(), published)
    ).toEqual([['skip_next', 'a.tsx']]);
  });

  it('is quiet when the font holds everything', () => {
    const scan = {
      drawn: new Map([['pets', 'a.tsx']]),
      possible: new Map([['skip_next', 'a.tsx']]),
    };
    expect(findMissingIcons(scan, published, published)).toEqual([]);
  });
});
