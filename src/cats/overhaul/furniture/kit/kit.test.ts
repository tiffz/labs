import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clashes, everyPair, everyPick, everySize, roll } from './kit';
import { ALL_KITS } from './kits';
import { distance, middle } from './color';
import { FLOOR, FOOD } from './palette';
import { broken, measure, measureColour, measureShape, RULES, sizeShown, type Reading, type RuleName } from './rules';
import { oval, rect, type Shape } from './shapes';

const KITS = Object.values(ALL_KITS);
const STEPS = [0, 0.25, 0.5, 0.75, 1];

/** One line per kind of fault, with an example, so a failure is readable. */
function summary(faults: Map<string, string>, readings: Reading[], who: () => string) {
  for (const reading of readings)
    if (broken(reading)) {
      const kind = `${reading.rule} (${reading.what})`;
      if (!faults.has(kind)) faults.set(kind, `${kind}: ${reading.value.toFixed(2)} on ${who()}`);
    }
}

describe.each(KITS)('every possible $name', (kit) => {
  const all = everyPick(kit);
  const [plain] = Object.keys(kit.options.colour);

  it('keeps every shape rule, across the whole range of sizes', () => {
    const faults = new Map<string, string>();
    let seen = 0;
    for (const picks of all.filter(({ colour }) => colour === plain)) {
      const { w, h } = kit.sizes[picks.size];
      for (const a of STEPS)
        for (const b of STEPS) {
          const traits = { picks, w: w[0] + (w[1] - w[0]) * a, h: h[0] + (h[1] - h[0]) * b };
          summary(faults, measureShape(kit.draw(traits), sizeShown(kit)), () => `${kit.describe(traits)}, ${traits.w}x${traits.h}`);
          seen++;
        }
    }
    // The newer kits have fewer options, so fewer drawings. The perch has one shape, at 25 sizes.
    expect(seen).toBeGreaterThanOrEqual(kit === ALL_KITS.cardboard_box || kit === ALL_KITS.ceramic_bowl ? 501 : 25);
    expect([...faults.values()]).toEqual([]);
  });

  it('keeps every colour rule', () => {
    const faults = new Map<string, string>();
    for (const picks of all) {
      const traits = { picks, ...everySize(kit, picks.size)[4] };
      summary(faults, measureColour(kit.draw(traits)), () => kit.describe(traits));
    }
    expect([...faults.values()]).toEqual([]);
  });

  it('has the same shape in every colour, so one colour is enough for the shape rules', () => {
    for (const { picks, w, h } of everyPair(kit)) {
      const outlines = (colour: string) =>
        kit.draw({ picks: { ...picks, colour }, w, h }).map(({ outline }) => outline);
      for (const colour of Object.keys(kit.options.colour)) expect(outlines(colour)).toEqual(outlines(plain));
    }
  });

  it('can roll every option, about as often as its odds say', () => {
    const count: Record<string, number> = {};
    for (let seed = 0; seed < 6000; seed++) {
      const { picks, w, h } = roll(kit, seed);
      expect(clashes(kit, picks)).toEqual([]);
      const range = kit.sizes[picks.size];
      expect(w >= range.w[0] && w <= range.w[1] && h >= range.h[0] && h <= range.h[1]).toBe(true);
      for (const [name, option] of Object.entries(picks)) count[`${name}:${option}`] = (count[`${name}:${option}`] ?? 0) + 1;
    }
    for (const [name, options] of Object.entries(kit.options))
      for (const option of Object.keys(options)) expect(count[`${name}:${option}`] / 6000, `${name}: ${option}`).toBeGreaterThan(0.005);
    const colours = kit.options.colour;
    const total = Object.values(colours).reduce((a, b) => a + b);
    for (const [colour, odds] of Object.entries(colours))
      // Clashes shift the odds a little.
      expect(Math.abs(count[`colour:${colour}`] / 6000 - odds / total), colour).toBeLessThan(0.05);
  });

  it('has colours you can tell apart', () => {
    const tones = Object.entries(kit.tones);
    for (const [i, [a, first]] of tones.entries())
      for (const [b, second] of tones.slice(i + 1))
        expect(distance(middle(first.face), middle(second.face)), `${a} and ${b}`).toBeGreaterThan(13);
  });

  it('gives the same thing for the same seed', () => {
    expect(roll(kit, 41)).toEqual(roll(kit, 41));
    expect(roll(kit, 41)).not.toEqual(roll(kit, 42));
  });

  it('shows every pair of options that can meet in its short list', () => {
    const pairs = (list: Record<string, string>[]) =>
      new Set(
        list.flatMap((picks) => {
          const each = Object.entries(picks).map(([k, v]) => `${k}:${v}`);
          return each.flatMap((a, i) => each.slice(i + 1).map((b) => `${a}+${b}`));
        })
      );
    const short = everyPair(kit);
    expect(short.length).toBeLessThan(150);
    expect(pairs(short.map(({ picks }) => picks))).toEqual(pairs(all));
  });
});

describe('every rule can fail', () => {
  const rim: Shape = { part: 'opening', outline: oval(30, 30, 30, 6), fill: '#f1cda0' };
  const face: Shape = { part: 'face', outline: rect(0, 0, 60, 60), fill: ['#dcab76', '#c48d57'] };
  const mark = (outline: Shape['outline'], fill = '#7d4a2b'): Shape => ({ part: 'mark', outline, fill });
  const good = mark(rect(10, 10, 14, 14));
  const painted = (top: string, bottom: string): Shape[] => [{ ...face, fill: [top, bottom] }];
  const tape = (outline: Shape['outline'], fill = '#a86f3c'): Shape => ({ part: 'tape', outline, fill });
  const bowl = (h: number): Shape[] => [{ ...face, outline: rect(0, 0, 60, h) }, { ...rim, outline: oval(30, h, 30, 6) }];
  const slab = (x: number, y: number, w: number): Shape => ({ part: 'pad', outline: rect(x, y, w, 14), fill: '#f0b7bb' });
  const bad: Record<RuleName, Shape[]> = {
    'something on it': [face],
    'one or two ideas': [face, good, tape(rect(40, 40, 9, 20)), { part: 'contents', outline: rect(10, 60, 20, 20), fill: '#c48d57' }],
    'deeper than its opening': [{ ...face, outline: rect(0, 0, 100, 25) }, { part: 'opening', outline: rect(0, 25, 100, 20), fill: '#573119' }],
    'little darkness': [{ ...face, outline: rect(0, 0, 90, 80) }, { part: 'inside', outline: rect(5, 5, 80, 70), fill: '#573119' }],
    'patterns go deeper': [face, { part: 'pattern', outline: rect(10, 0, 12, 60), fill: '#e2b98a' }],
    'enough spots': [face, { part: 'pattern', outline: oval(20, 20, 5, 5), fill: '#bd8650' }],
    'quiet pattern': [face, { part: 'pattern', outline: rect(10, 0, 12, 60), fill: '#fff4e4' }],
    'ears close together': [face, ...[2, 88].map((x): Shape => ({ part: 'flap', outline: [[x, 58], [x + 4, 75], [x + 10, 58]], fill: '#dcab76' }))],
    'opening near the floor': [{ ...face, outline: rect(0, 0, 50, 90) }, { part: 'opening', outline: rect(0, 90, 50, 10), fill: '#573119' }],
    'low and round': bowl(50),
    'low heap': [...bowl(30), { part: 'contents', outline: rect(10, 28, 40, 16), fill: FOOD }],
    'no slivers': [face, tape(rect(0, 48, 60, 9))],
    'food is not bowl': [{ ...bowl(30)[0], fill: ['#8a5231', '#74421f'] }, bowl(30)[1], { part: 'contents', outline: rect(10, 28, 40, 6), fill: FOOD }],
    'on the floor': [{ ...face, outline: rect(0, 4, 60, 60) }],
    'one fifth tilt': [face, { part: 'opening', outline: rect(0, 60, 60, 19), fill: '#673d24' }],
    'smaller than the cat': [{ ...face, outline: rect(0, 0, 170, 60) }],
    'as wide as the first bed': [{ part: 'opening', outline: oval(30, 30, 25, 5), fill: '#a86f3c' }, { ...face, outline: rect(0, 0, 60, 30) }],
    'a cat tree\'s place': [face, slab(-150, 60, 480)],
    'a cat tree\'s top': [face, slab(0, 400, 160)],
    'wide enough for a cat': [face, slab(0, 60, 60)],
    'headroom': [face, slab(0, 60, 170), slab(0, 180, 170)],
    'not a sliver': [{ ...face, outline: rect(0, 0, 60, 12) }],
    'few parts': [face, ...Array.from({ length: 10 }, (): Shape => ({ part: 'tape', outline: rect(5, 5, 9, 9), fill: '#a86f3c' }))],
    'big enough to see': [face, mark(rect(10, 10, 14, 5))],
    'inside the front': [face, mark(rect(-3, 10, 14, 14))],
    'nothing collides': [face, good, tape(rect(20, 0, 9, 60))],
    'nothing floats': [face, { part: 'post', outline: rect(-20, 10, 10, 40), fill: '#a86f3c' }],
    'a hole, not a mouth': [{ part: 'opening', outline: oval(30, 50, 20, 4), fill: '#a86f3c' }, { ...face, outline: rect(0, 0, 60, 50) }, { part: 'rim', outline: rect(0, 50, 60, 12), fill: '#dcab76' }],
    'light trim': [face, { part: 'rim', outline: rect(0, 50, 60, 10), fill: '#7d4a2b' }],
    'clean trim': [face, { part: 'rim', outline: rect(0, 50, 60, 10), fill: '#a58a70' }],
    'wide enough to lie in': [{ ...face, outline: rect(0, 0, 60, 30) }, { part: 'post', outline: oval(5, 28, 5, 5), fill: '#a86f3c' }],
    'not the floor': [{ part: 'opening', outline: oval(30, 30, 25, 5), fill: '#a86f3c' }, { part: 'inside', outline: oval(30, 30, 24, 4), fill: FLOOR[1] }, { ...face, outline: rect(0, 0, 60, 30) }],
    'little brown': [face, { part: 'food', outline: rect(10, 10, 40, 30), fill: FOOD }],
    'stands out from the floor': painted('#ecd3b4', '#e2c29b'),
    'clear edges': [face, tape(rect(0, 40, 60, 9), '#cf9d66')],
    'print is readable': [face, mark(rect(10, 10, 14, 14), '#b98052')],
    'faint fade': painted('#f0c090', '#a06030'),
    'the cat is darkest': painted('#4a3020', '#3c2618'),
    'no purple or green': painted('#a98fd0', '#9379bd'),
    'the plant\'s own green': [face, { part: 'leaf', outline: rect(10, 55, 20, 20), fill: '#4f9b3a' }],
  };

  it('starts from a drawing that keeps them all', () => {
    expect(measure([face, good], 0.71).filter(broken)).toEqual([]);
  });

  it.each(Object.keys(RULES) as RuleName[])('%s', (rule) => {
    expect(measure(bad[rule], 0.71).filter(broken).map((r) => r.rule)).toContain(rule);
  });

  it('catches a mark that overlaps without any corner inside, and one over a curved edge', () => {
    const bowl: Shape = { ...face, outline: oval(30, 30, 30, 30) };
    expect(measure([bowl, mark(rect(2, 2, 14, 14))], 0.71).filter(broken).map((r) => r.rule)).toContain('inside the front');
  });
});

it('compares things with the floor the room really has', () => {
  const css = readFileSync(resolve(__dirname, '../../styles/cats.css'), 'utf8');
  for (const colour of FLOOR) expect(css).toContain(colour);
});
