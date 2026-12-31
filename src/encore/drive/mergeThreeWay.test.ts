import { describe, expect, it } from 'vitest';
import { sameJson } from '../utils/sameJson';
import { mergeThreeWay, pathIn, replaceAt, valueAt } from './mergeThreeWay';

/** The merge as the sync uses it. Drive's side stands unless a test says otherwise. */
const merge = (base: unknown, mine: unknown, theirs: unknown, stands: 'mine' | 'theirs' = 'theirs') =>
  mergeThreeWay(base, mine, theirs, { stands });

const nine = (answers: Record<number, string> = {}) => Array.from({ length: 9 }, (_, i) => answers[i + 1] ?? '');

describe('one value', () => {
  it('takes the side that changed it', () => {
    expect(merge('a', 'b', 'a')).toEqual({ merged: 'b', clashes: [] });
    expect(merge('a', 'a', 'c')).toEqual({ merged: 'c', clashes: [] });
    expect(merge('a', 'b', 'b')).toEqual({ merged: 'b', clashes: [] });
  });

  it('is a clash when both sides changed it, and the side that stands is the one asked for', () => {
    const clashes = [{ path: [], mine: 'b', theirs: 'c' }];
    expect(merge('a', 'b', 'c', 'mine')).toEqual({ merged: 'b', clashes });
    expect(merge('a', 'b', 'c', 'theirs')).toEqual({ merged: 'c', clashes });
  });

  it('lets the filled one win when the other side emptied it, without a clash', () => {
    for (const empty of [undefined, null, '', '  ', '<p></p>', '<p>&nbsp;<br></p>', [], {}]) {
      expect(merge('a', empty, 'c', 'mine')).toEqual({ merged: 'c', clashes: [] });
      expect(merge('a', 'c', empty, 'theirs')).toEqual({ merged: 'c', clashes: [] });
    }
  });

  it('clears a value that one side emptied and the other left alone', () => {
    expect(merge('a', '', 'a').merged).toBe('');
    expect(merge({ key: 'C' }, {}, { key: 'C' }).merged).toEqual({});
    expect(merge({ key: 'C', title: 'a' }, { title: 'a' }, { key: 'C', title: 'b' }).merged).toStrictEqual({ title: 'b' });
  });

  it('counts false and 0 as filled', () => {
    expect(merge(true, false, undefined).merged).toBe(false);
    expect(merge(5, undefined, 0).merged).toBe(0);
  });

  it('treats an emptied value as a change like any other when undo asks for that', () => {
    const undo = { stands: 'theirs', emptyCounts: true } as const;
    expect(mergeThreeWay('typed', 'before', '', undo)).toEqual({
      merged: '',
      clashes: [{ path: [], mine: 'before', theirs: '' }],
    });
    expect(mergeThreeWay('typed', '', 'typed again', undo).merged).toBe('typed again');
  });

  it('never clashes about two ways to store nothing', () => {
    expect(merge('typed', '', '<p></p>', 'mine')).toEqual({ merged: '', clashes: [] });
    expect(mergeThreeWay('typed', '', '<p></p>', { stands: 'theirs', emptyCounts: true })).toEqual({
      merged: '<p></p>',
      clashes: [],
    });
  });
});

describe('a row', () => {
  it('merges field by field, and names the field that clashes', () => {
    const base = { title: 'a', key: 'C', notes: '' };
    expect(merge(base, { title: 'b', key: 'C', notes: 'mine' }, { title: 'c', key: 'D', notes: '' })).toEqual({
      merged: { title: 'c', key: 'D', notes: 'mine' },
      clashes: [{ path: ['title'], mine: 'b', theirs: 'c' }],
    });
  });

  it('can let another side stand for each field, and still names every clash', () => {
    const merged = mergeThreeWay({ title: 'a', clock: 1 }, { title: 'b', clock: 2 }, { title: 'c', clock: 3 }, {
      stands: ([field]) => (field === 'title' ? 'mine' : 'theirs'),
    });
    expect(merged.merged).toEqual({ title: 'b', clock: 3 });
    expect(merged.clashes.map(({ path }) => path)).toEqual([['title'], ['clock']]);
  });

  it('keeps an entry of a map that one side removed and the other changed', () => {
    const base = { done: { m1: { state: 'todo' }, m2: { state: 'todo' } } };
    const removedBoth = { done: {} };
    const changedOne = { done: { m1: { state: 'done' }, m2: { state: 'todo' } } };
    expect(merge(base, removedBoth, changedOne).merged).toEqual({ done: { m1: { state: 'done' } } });
  });

  it('counts a missing map as an empty one, so the first milestone stays taken back, in undo too', () => {
    const done = { state: 'done' };
    const [first, none, both] = [{ milestones: { m1: done } }, {}, { milestones: { m1: done, m2: done } }];
    for (const rules of [{ stands: 'mine' }, { stands: 'theirs', emptyCounts: true }] as const) {
      expect(mergeThreeWay(first, none, both, rules)).toEqual({ merged: { milestones: { m2: done } }, clashes: [] });
      expect(mergeThreeWay(first, both, none, rules)).toEqual({ merged: { milestones: { m2: done } }, clashes: [] });
    }
  });
});

describe('a list of things with an id', () => {
  const link = (id: string, label = '') => ({ id, label });

  it('merges id by id: added here, removed there, changed on either side', () => {
    const base = { links: [link('a'), link('b'), link('c')] };
    const mine = { links: [link('a', 'renamed'), link('b'), link('c'), link('mine')] };
    const theirs = { links: [link('a'), link('c'), link('theirs')] };
    expect(merge(base, mine, theirs).merged).toEqual({
      links: [link('a', 'renamed'), link('c'), link('mine'), link('theirs')],
    });
  });

  it('keeps an item that one side removed and the other changed, where it was', () => {
    const base = [link('a'), link('b'), link('c')];
    const removed = [link('a'), link('c')];
    const changed = [link('a'), link('b', 'renamed'), link('c')];
    for (const stands of ['mine', 'theirs'] as const) {
      expect(merge(base, removed, changed, stands).merged).toEqual(changed);
      expect(merge(base, changed, removed, stands).merged).toEqual(changed);
    }
  });

  it('lets an item go that one side removed, when the caller says that the change to it does not count', () => {
    const [was, renamed] = [[link('a'), link('b')], [link('a'), link('b', 'by the app')]];
    const rules = { stands: 'mine', counts: (_path: string[], _was: unknown, is: unknown) => (is as { label: string }).label !== 'by the app' } as const;
    expect(mergeThreeWay(was, [link('a')], renamed, rules).merged).toEqual([link('a')]);
    expect(mergeThreeWay(was, renamed, [link('a')], rules).merged).toEqual([link('a')]);
    expect(mergeThreeWay(was, [link('a')], [link('a'), link('b', 'by a person')], rules).merged).toEqual([link('a'), link('b', 'by a person')]);
  });

  it('counts a missing list as an empty one, so a removed last video stays removed', () => {
    const base = { videos: [link('wrong')] };
    expect(merge(base, {}, { videos: [link('wrong'), link('right')] }).merged).toEqual({ videos: [link('right')] });
  });

  it('knows an item by its Drive file or its address when it has no id', () => {
    const file = (driveFileId: string, label: string) => ({ driveFileId, label });
    expect(merge([file('f1', 'a'), file('f2', 'b')], [file('f1', 'mine'), file('f2', 'b')], [file('f1', 'a')]).merged).toEqual([
      file('f1', 'mine'),
    ]);
    expect(merge([{ url: 'x', n: 1 }], [{ url: 'x', n: 2 }], [{ url: 'x', n: 1 }, { url: 'y' }]).merged).toEqual([
      { url: 'x', n: 2 },
      { url: 'y' },
    ]);
  });

  it('keeps two items with the same id apart: one file can be a chart and a recording', () => {
    const base = [{ driveFileId: 'f', kind: 'chart' }, { driveFileId: 'f', kind: 'recording' }];
    const mine = [{ ...base[0], label: 'Chart' }, base[1]];
    const theirs = [base[0], { ...base[1], label: 'Take' }];
    expect(merge(base, mine, theirs).merged).toEqual([mine[0], theirs[1]]);
  });

  it('takes the order of the side that moved things, and puts a new item after the one it followed', () => {
    const [a, b, c, d] = [link('a'), link('b'), link('c'), link('d')];
    expect(merge([a, b, c], [c, a, b], [a, b, c, d]).merged).toEqual([c, d, a, b]);
    expect(merge([a, b, c], [a, b, c, d], [c, a, b]).merged).toEqual([c, d, a, b]);
  });
});

describe('a list of names', () => {
  it('drops what either side removed and adds what either side added', () => {
    expect(merge({ tags: ['Pop', 'Duet'] }, { tags: ['Pop', 'Slow'] }, { tags: ['Pop', 'Duet', 'Loud'] }).merged).toEqual({
      tags: ['Pop', 'Slow', 'Loud'],
    });
  });
});

describe('the order of a table', () => {
  it('is one value: two ways to sort never become a third', () => {
    const by = (id: string) => ({ sorting: [{ id, desc: false }] });
    expect(merge(by('title'), by('artist'), by('title')).merged).toEqual(by('artist'));
    expect(merge(by('title'), by('artist'), by('date')).merged).toEqual(by('date'));
  });
});

describe('answers and lyrics, which have no ids', () => {
  it('merges the nine answers place by place', () => {
    const base = { answers: nine() };
    const { merged, clashes } = merge(base, { answers: nine({ 5: 'five' }) }, { answers: nine({ 6: 'six' }) });
    expect(merged).toEqual({ answers: nine({ 5: 'five', 6: 'six' }) });
    expect(clashes).toEqual([]);
  });

  it('clashes on the one answer that both sides reworded', () => {
    const { merged, clashes } = merge(
      { answers: nine({ 1: 'a', 2: 'b' }) },
      { answers: nine({ 1: 'mine', 2: 'b' }) },
      { answers: nine({ 1: 'theirs', 2: 'better' }) },
    );
    expect(merged).toEqual({ answers: nine({ 1: 'theirs', 2: 'better' }) });
    expect(clashes).toEqual([{ path: ['answers', '#1'], mine: 'mine', theirs: 'theirs' }]);
  });

  const line = (original: string, rewrite = '') => ({ original, rewrite });

  it('keeps an answer with its line when the other side only corrected a word of the lyrics', () => {
    const base = { sections: [{ title: 'Verse', lines: [line('helo'), line('world')] }] };
    const corrected = { sections: [{ title: 'Verse 1', lines: [line('hello'), line('world')] }] };
    const answered = { sections: [{ title: 'Verse', lines: [line('helo', 'hi there'), line('world')] }] };
    expect(merge(base, corrected, answered).merged).toEqual({
      sections: [{ title: 'Verse 1', lines: [line('hello', 'hi there'), line('world')] }],
    });
  });

  it('keeps an answer with its line when the other side pasted lyrics with one more line', () => {
    const base = { lines: [line('one'), line('two'), line('three')] };
    const onePasted = { lines: [line('one'), line('new'), line('two'), line('three')] };
    const answered = { lines: [line('one'), line('two', 'my words for two'), line('three')] };
    const expected = { lines: [line('one'), line('new'), line('two', 'my words for two'), line('three')] };
    expect(merge(base, onePasted, answered).merged).toEqual(expected);
    expect(merge(base, answered, onePasted).merged).toEqual(expected);
  });

  it.each([
    ['swaps two lines', ['one', 'two', 'three'], ['two', 'one', 'three'], ['two', 'one: mine', 'three']],
    ['takes it out and puts another line in', ['one', 'two', 'three'], ['two', 'three', 'four'], ['one: mine', 'two', 'three', 'four']],
    ['corrects the first of two lines that say the same', ['one', 'one', 'three'], ['won', 'one', 'three'], ['won: mine', 'one', 'three']],
  ])('keeps an answer with its line when the other side %s', (_name, before, pasted, expected) => {
    const lines = (texts: string[]) => ({ lines: texts.map((text) => line(...(text.split(': ') as [string, string?]))) });
    const answered = lines(['one: mine', ...before.slice(1)]);
    expect(merge(lines(before), lines(pasted), answered).merged).toEqual(lines(expected));
    expect(merge(lines(before), answered, lines(pasted)).merged).toEqual(lines(expected));
  });

  it('keeps a question with its line when another line goes and a new one comes', () => {
    const [before, after] = [['one', 'two', 'three'], ['two', 'three', 'four']].map((texts) => ({
      lines: texts.map((text) => line(text)),
    }));
    expect(pathIn(before, after, ['lines', 'three', 'rewrite'])).toEqual(['lines', 'three', 'rewrite']);
    expect(pathIn(before, after, ['lines', 'one', 'rewrite'])).toBeUndefined();
  });

  it('tells two choruses with the same title and words apart', () => {
    const chorus = (rewrite = '') => ({ title: 'Chorus', lines: [line('la la', rewrite)] });
    const verse = { title: 'Verse', lines: [line('so')] };
    const base = { sections: [chorus(), verse, chorus()] };
    const mine = { sections: [chorus('first'), verse, chorus()] };
    const theirs = { sections: [chorus(), verse, chorus('second'), { title: 'Outro', lines: [line('bye')] }] };
    expect(merge(base, mine, theirs).merged).toEqual({
      sections: [chorus('first'), verse, chorus('second'), { title: 'Outro', lines: [line('bye')] }],
    });
  });
});

describe('a place in a row', () => {
  const row = {
    title: 'a',
    links: [{ id: 'l1', label: 'x' }, { id: 'l2', label: 'y' }],
    runs: [{ id: 'r1', answers: nine({ 2: 'two' }) }, { id: 'r2', lines: [{ original: 'la', rewrite: 'b' }, { original: 'la', rewrite: 'c' }] }],
  };

  it('is found and replaced by the path of a clash', () => {
    for (const [path, value] of [
      [['title'], 'a'],
      [['links', 'l2', 'label'], 'y'],
      [['runs', 'r1', 'answers', '#2'], 'two'],
      [['runs', 'r2', 'lines', 'la#2', 'rewrite'], 'c'],
    ] as const) {
      expect(valueAt(row, [...path])).toBe(value);
      const replaced = replaceAt(row, [...path], 'new');
      expect(valueAt(replaced, [...path])).toBe('new');
      expect(replaceAt(replaced, [...path], value)).toEqual(row);
    }
  });

  it('leaves the row alone when the item is gone', () => {
    expect(valueAt(row, ['links', 'gone', 'label'])).toBeUndefined();
    expect(replaceAt(row, ['links', 'gone', 'label'], 'new')).toEqual(row);
    expect(replaceAt(row, ['gone', 'l1', 'label'], 'new')).toEqual(row);
  });

  it('can be a field that the row does not have, or no longer should', () => {
    expect(replaceAt(row, ['key'], 'C')).toEqual({ ...row, key: 'C' });
    expect(Object.keys(replaceAt(row, ['title'], undefined))).toEqual(['links', 'runs']);
  });
});

/** A small song, changed at random. Few different values, so that both sides often make the same change. */
function randomRow(random: () => number) {
  const pick = <T,>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
  const some = <T,>(from: readonly T[]) => from.filter(() => random() < 0.6);
  const row: Record<string, unknown> = {
    title: pick(['a', 'b', 'c', '']),
    links: some(['l1', 'l2', 'l3']).map((id) => ({ id, label: pick(['x', 'y', undefined]) })),
    tags: some(['Pop', 'Duet', 'Slow']),
    runs: some(['r1', 'r2']).map((id) => ({ id, answers: [pick(['', 'p', 'q']), pick(['', 's'])] })),
    done: Object.fromEntries(some(['m1', 'm2']).map((id) => [id, { state: pick(['todo', 'done']) }])),
  };
  if (random() < 0.4) row.key = pick(['C', 'D']);
  if (random() < 0.2) delete row.links;
  if (random() < 0.2) delete row.done;
  if (random() < 0.3) (row.links as unknown[] | undefined)?.reverse();
  return row;
}

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('for any three versions of a row', () => {
  const versions = Array.from({ length: 2000 }, (_, seed) => {
    const random = seeded(seed);
    return [randomRow(random), randomRow(random), randomRow(random)] as const;
  });

  it('a side that changed nothing never matters', () => {
    for (const [base, mine] of versions) {
      expect(merge(base, mine, base)).toEqual({ merged: mine, clashes: [] });
      expect(merge(base, base, mine)).toEqual({ merged: mine, clashes: [] });
      expect(merge(base, mine, mine)).toEqual({ merged: mine, clashes: [] });
    }
  });

  it('swapping the sides gives the same row and the same clashes', () => {
    for (const [base, mine, theirs] of versions) {
      const one = merge(base, mine, theirs, 'mine');
      const other = merge(base, theirs, mine, 'theirs');
      expect(sameJson(one.merged, other.merged)).toBe(true);
      expect(one.clashes).toEqual(other.clashes.map((clash) => ({ ...clash, mine: clash.theirs, theirs: clash.mine })));
    }
  });

  it('merging the result once more changes nothing', () => {
    for (const [base, mine, theirs] of versions) {
      const { merged } = merge(base, mine, theirs);
      expect(merge(theirs, merged, theirs).merged).toEqual(merged);
      expect(merge(merged, merged, merged).merged).toEqual(merged);
    }
  });
});
