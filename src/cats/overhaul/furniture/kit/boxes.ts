import { middle, mix } from './color';
import type { Kit, Picks } from './kit';
import { ARROWS, EARS, FACE, FISH, HEART, PAW } from './marks';
import { CARD, INSIDE, LABEL } from './palette';
import { boxOf, oval, place, rect, type Outline, type Shape } from './shapes';

/** `DESIGN.md`, Perspective: every visible top is one fifth as tall as it is wide. */
export const TILT = 0.2;

/** World units. On anything narrower the cat looks like a ball on a stick. */
const CAT_FITS = 58;
const STRONG = ['butter', 'brick', 'sky', 'hot pink', 'dusk'];
/** Marks in the middle of the face, where tape would run through them. */
const CENTRED = ['handle', 'cat hole', 'cat face'];
const SMALL_MARKS = ['none', 'heart', 'label'];

const PRINTED: Record<string, Outline[]> = {
  fish: FISH,
  heart: HEART,
  paw: PAW,
  arrows: ARROWS,
  label: [rect(-12, -8, 24, 16, 1.5)],
};

/** Big, few and whole: nothing is cut off by the edge of the box. */
function patternOn(name: string, w: number, h: number): Outline[] {
  /** An odd number of columns or rows, so both edges match. */
  const odd = (length: number, step: number) => Math.max(3, Math.round(length / step / 2 - 0.5) * 2 + 1);
  const alternate = (count: number) => Array.from({ length: (count - 1) / 2 }, (_, i) => i * 2 + 1);
  if (name === 'stripes') {
    // One stripe alone looks like tape.
    const columns = Math.max(5, odd(w, 13));
    return alternate(columns).map((i) => rect((w * i) / columns, 0, w / columns, h));
  }
  if (name === 'spots') {
    const [columns, rows] = [Math.max(3, Math.round(w / 21)), Math.max(3, Math.round(h / 19))];
    return Array.from({ length: rows }, (_, row) => {
      // Every other row sits between the spots of the one below.
      const count = row % 2 ? columns - 1 : columns;
      return Array.from({ length: count }, (__, i) =>
        oval((w * (i + (row % 2 ? 1 : 0.5))) / columns, (h * (row + 0.5)) / rows, 4.6, 4.6)
      );
    }).flat();
  }
  if (name === 'zigzag') {
    const teeth = Math.max(3, Math.round(w / 20));
    const top = Array.from({ length: teeth * 2 + 1 }, (_, i) => [(w * i) / (teeth * 2), h * 0.4 + (i % 2 ? 11 : 0)]);
    return [[[0, 0], ...top, [w, 0]]];
  }
  if (name === 'checks') {
    const [columns, rows] = [odd(w, 15), odd(h, 15)];
    return Array.from({ length: columns * rows }, (_, i) => i)
      .filter((i) => i % 2 === 1)
      .map((i) => rect((w * (i % columns)) / columns, (h * Math.floor(i / columns)) / rows, w / columns, h / rows));
  }
  return [];
}

type Partly = Partial<Picks>;
const has = (option: string | undefined) => option !== undefined && option !== 'none';

export const BOXES: Kit = {
  name: 'box',
  scale: 0.71,
  options: {
    size: { cube: 28, wide: 24, tall: 14, flat: 5, tiny: 13, huge: 13 },
    colour: { kraft: 28, cocoa: 17, peach: 13, honey: 12, rose: 11, butter: 5, sky: 5, brick: 4, 'hot pink': 3, dusk: 2 },
    lid: { shut: 52, open: 34, 'on its side': 9, 'cat ears': 14 },
    contents: { none: 82, box: 18 },
    pattern: { none: 70, stripes: 9, spots: 8, zigzag: 6, checks: 5 },
    tape: { none: 40, strip: 34, round: 17, cross: 9 },
    mark: { none: 20, label: 17, handle: 17, fish: 11, arrows: 10, heart: 10, paw: 9, 'cat hole': 6, 'cat face': 40 },
    side: { left: 1, right: 1 },
  },
  sizes: {
    cube: { w: [51, 70], h: [48, 66] },
    wide: { w: [85, 118], h: [42, 57] },
    tall: { w: [42, 56], h: [78, 108] },
    flat: { w: [88, 122], h: [21, 28] },
    tiny: { w: [29, 40], h: [27, 35] },
    huge: { w: [111, 144], h: [71, 99] },
  },
  tones: CARD,
  clashes: [
    { why: 'Strong colours shout when they are huge.', when: (p) => p.size === 'huge' && STRONG.includes(p.colour ?? '') },
    { why: 'Big boxes on their side look like televisions, and tiny ones like picture frames.', when: (p) => p.lid === 'on its side' && p.size !== 'cube' },
    { why: 'A box on its side has no front for tape.', when: (p) => p.lid === 'on its side' && has(p.tape) },
    { why: 'A box on its side has no front for a mark.', when: (p) => p.lid === 'on its side' && has(p.mark) },
    { why: 'The top of a tall box is too high to see into.', when: (p) => p.size === 'tall' && p.lid === 'open' },
    { why: 'An open flat box is more hole than box.', when: (p) => p.size === 'flat' && p.lid === 'open' },
    { why: 'Ears far apart look like a torn box.', when: (p) => p.lid === 'cat ears' && !['cube', 'tiny'].includes(p.size ?? '') },
    { why: 'A pattern that stops at the ears looks pasted on.', when: (p) => p.lid === 'cat ears' && has(p.pattern) },
    { why: 'Without ears, the face is a chick.', when: (p) => p.mark === 'cat face' && p.lid !== 'cat ears' },
    { why: 'A dark handle is lost among dark spots.', when: (p) => p.colour === 'cocoa' && has(p.pattern) && p.mark === 'handle' },
    { why: 'A dark hole is lost on cocoa.', when: (p) => p.colour === 'cocoa' && p.mark === 'cat hole' },
    { why: 'A rare colour deserves more than plain tape.', when: (p) => STRONG.includes(p.colour ?? '') && ['shut', 'open'].includes(p.lid ?? '') && p.contents === 'none' && p.pattern === 'none' && p.mark === 'none' },
    { why: 'Ears need a clean top.', when: (p) => p.lid === 'cat ears' && ['strip', 'cross'].includes(p.tape ?? '') },
    { why: 'Only an open box can hold something.', when: (p) => p.contents === 'box' && p.lid !== 'open' },
    { why: 'The box inside would be a crumb.', when: (p) => p.contents === 'box' && ['tiny', 'tall'].includes(p.size ?? '') },
    { why: 'Tape under a box inside makes a totem pole.', when: (p) => p.contents === 'box' && has(p.tape) },
    { why: 'A box taped shut cannot be open.', when: (p) => p.lid === 'open' && ['round', 'cross'].includes(p.tape ?? '') },
    { why: 'Tape all round leaves only slivers of a small box.', when: (p) => ['flat', 'tiny'].includes(p.size ?? '') && ['round', 'cross'].includes(p.tape ?? '') },
    { why: 'A flat box is too low for a mark.', when: (p) => p.size === 'flat' && has(p.mark) },
    { why: 'A tiny box only has room for a heart or a label.', when: (p) => p.size === 'tiny' && p.mark !== undefined && !SMALL_MARKS.includes(p.mark) },
    { why: 'A mark on a tiny box needs the whole front.', when: (p) => p.size === 'tiny' && has(p.tape) && has(p.mark) },
    { why: 'Tape would run into a mark in the middle.', when: (p) => has(p.tape) && CENTRED.includes(p.mark ?? '') },
    { why: 'Crossed tape only leaves room for a small mark, on a wide box.', when: (p) => p.tape === 'cross' && p.mark !== undefined && !(p.size === 'huge' || p.size === 'wide' ? SMALL_MARKS : ['none']).includes(p.mark) },
    { why: 'With no tape, mark, pattern or opening it is only a rectangle.', when: (p) => p.lid === 'shut' && p.tape === 'none' && p.pattern === 'none' && (p.mark === 'none' || p.size === 'flat') },
    { why: 'A box on its side has no front for a pattern.', when: (p) => p.lid === 'on its side' && has(p.pattern) },
    { why: 'A tiny box is too small for a pattern.', when: (p) => p.size === 'tiny' && has(p.pattern) },
    { why: 'Only stripes fit a flat box.', when: (p) => p.size === 'flat' && has(p.pattern) && p.pattern !== 'stripes' },
    { why: 'Tape across a pattern is a muddle.', when: (p) => has(p.pattern) && has(p.tape) },
    { why: 'Only spots can make room for a label or a handle.', when: (p) => has(p.pattern) && has(p.mark) && !(p.pattern === 'spots' && ['label', 'handle'].includes(p.mark!)) },
    { why: 'Three ideas on one box is a muddle.', when: (p) => [p.contents, p.pattern, p.tape, p.mark].filter(has).length > 2 },
    { why: 'A huge blank side looks unfinished.', when: (p) => p.size === 'huge' && p.lid !== 'open' && p.pattern === 'none' && p.mark === 'none' },
    { why: 'Two big dark holes compete with the cat.', when: (p) => p.size === 'huge' && p.lid === 'open' && p.mark === 'cat hole' },
    { why: 'A label or handle leaves only stray spots on a small front.', when: (p) => p.pattern === 'spots' && has(p.mark) && !['wide', 'huge'].includes(p.size ?? '') },
    { why: 'An empty, open box with a blank front has nothing to it.', when: (p) => p.lid === 'open' && [p.contents, p.pattern, p.tape, p.mark].every((option) => option === 'none') },
    { why: 'Ears on a blank box look unfinished.', when: (p) => p.lid === 'cat ears' && p.tape === 'none' && p.mark === 'none' },
    { why: 'A cream label is lost on yellow.', when: (p) => p.colour === 'butter' && p.mark === 'label' },
    { why: 'Nothing to mirror.', when: (p) => p.side === 'right' && p.mark !== undefined && ['none', ...CENTRED].includes(p.mark) },
  ] satisfies { why: string; when: (p: Partly) => boolean }[],

  draw({ picks, w, h }, tone = CARD[picks.colour as keyof typeof CARD]) {
    const shapes: Shape[] = [];
    const [light] = tone.face;
    const add = (part: Shape['part'], outline: Outline, fill: Shape['fill']) => shapes.push({ part, outline, fill });
    const both = (outline: Outline, fill: string) => {
      add('flap', outline, fill);
      add('flap', place(outline, w, 0, 1, true), fill);
    };
    const flap = Math.min(w * 0.2, 20);

    if (picks.lid === 'open') {
      const o = w * TILT;
      add('opening', [[0, h], [w, h], [w * 0.97, h + o], [w * 0.03, h + o]], INSIDE);
      if (picks.contents === 'box') {
        const [cw, ch] = [w * 0.5, w * 0.34];
        const card = picks.colour === 'kraft' ? CARD.peach : CARD.kraft;
        add('contents', rect(w * 0.22, h - 1, cw, ch, 2), card.face);
        add('contents', rect(w * 0.22 + cw * 0.41, h + ch * 0.5, cw * 0.18, ch * 0.5 - 1), card.band);
      }
      both([[0, h], [w * 0.03, h + o], [-flap, h + o * 0.5], [-flap - w * 0.02, h - o * 0.35]], light);
    }
    if (picks.lid === 'on its side')
      both([[1, h - 1], [-flap * 0.8, h * 0.88], [-flap * 0.8, h * 0.12], [1, 1]], light);
    if (picks.lid === 'cat ears') {
      const wide = Math.min(w * 0.32, 30);
      both([[0, h - 3], [w * 0.1, h + wide * 0.8], [w * 0.05 + wide, h - 3]], light);
    }

    add('face', rect(0, 0, w, h, 2), tone.face);
    if (picks.lid === 'on its side') add('inside', rect(6, 2.5, w - 12, h - 8.5, 1.5), INSIDE);

    const k = Math.max(0.62, Math.min(1.25, Math.min(w, h * 1.1) / 60));
    const high = Math.max(8, 10 * k);
    const t = Math.max(7.2, Math.min(12, Math.min(w, h * 1.6) * 0.13));
    const strip = Math.min(h * 0.34, w * 0.5);
    if (picks.tape === 'strip') add('tape', rect((w - t) / 2, h - strip, t, strip), tone.band);
    if (picks.tape === 'cross') add('tape', rect((w - t) / 2, 0, t, h), tone.band);
    if (picks.tape === 'round' || picks.tape === 'cross') add('tape', rect(0, h * 0.7 - t / 2, w, t), tone.band);

    const printed = PRINTED[picks.mark] ?? [];
    const reach = printed.length > 0 ? boxOf(printed).right * k : 0;
    // Beside crossed tape, use the middle of the free half. Otherwise stay clear of the edge.
    const across = picks.tape === 'cross' ? w * 0.75 + t / 4 : Math.min(w * 0.73, w - reach - Math.max(5, w * 0.13));
    const x = picks.side === 'left' ? w - across : across;
    const over =
      picks.mark === 'handle'
        ? { x: w / 2, y: h * 0.65, w: 14 * k, h: high / 2 }
        : { x, y: h * 0.32, w: 12 * k, h: 8 * k };
    for (const outline of patternOn(picks.pattern, w, h)) {
      const { left, right, bottom, top } = boxOf([outline]);
      const covered =
        has(picks.mark) && left < over.x + over.w + 3 && right > over.x - over.w - 3 && bottom < over.y + over.h + 3 && top > over.y - over.h - 3;
      if (!covered) add('pattern', outline, tone.deep ?? mix(middle(tone.face), tone.band, 0.45));
    }
    const alone = picks.size === 'tiny';
    for (const outline of printed)
      add('mark', place(outline, alone ? w / 2 : x, alone ? h / 2 : h * 0.32, k), picks.mark === 'label' ? LABEL : tone.ink);
    if (picks.mark === 'cat face') for (const outline of FACE) add('mark', place(outline, w / 2, h * 0.52, k * 1.15), tone.ink);
    if (picks.mark === 'handle') add('inside', rect(w / 2 - 14 * k, h * 0.65 - high / 2, 28 * k, high, high / 2), INSIDE);
    if (picks.mark === 'cat hole') for (const outline of EARS) add('inside', place(outline, w / 2, h * 0.42, k * 1.1), INSIDE);
    return shapes;
  },

  spots({ picks, w, h }) {
    const wide = w * this.scale;
    // Round and heavy, the cat sinks in and spills over the sides.
    if (picks.lid === 'open' && picks.contents === 'none' && wide >= CAT_FITS)
      return [{ use: 'in', x: w / 2, y: Math.max(2, h - 26), sleep: true }];
    if (picks.lid === 'shut' && wide >= CAT_FITS) return [{ use: 'on', x: w / 2, y: h - 2 }];
    return [{ use: 'by', x: w / 2, y: 0 }];
  },

  describe({ picks }) {
    const lid = { shut: '', open: ', open', 'on its side': ', on its side', 'cat ears': ' with cat ears' }[picks.lid];
    const tape = { none: '', strip: '', round: ', taped round', cross: ', taped both ways' }[picks.tape];
    const mark = {
      none: '', label: 'a label', handle: 'a handle', fish: 'a fish', arrows: 'arrows', heart: 'a heart', paw: 'a paw print',
      'cat hole': 'a cat-shaped hole', 'cat face': 'a cat face',
    }[picks.mark];
    const joined = mark ? ` ${picks.lid === 'cat ears' ? 'and' : 'with'} ${mark}` : '';
    const [ears, pose] = picks.lid === 'cat ears' ? [lid, ''] : ['', lid];
    const pattern = { none: '', stripes: 'striped ', spots: 'spotted ', zigzag: 'zigzag ', checks: 'checked ' }[picks.pattern];
    return `${picks.size === 'cube' ? '' : `${picks.size} `}${pattern}${picks.colour} box${ears}${joined}${pose}${tape}${picks.contents === 'box' ? ', holding a smaller box' : ''}`;
  },
};
