import type { Tune, TuneNote } from '../types';

const SYLLABLES: Record<string, number> = { d: 0, r: 2, m: 4, f: 5, s: 7, l: 9, t: 11 };
const BEATS: Record<string, number> = { '1': 4, '2': 2, '4': 1, '8': 0.5 };
const TOKEN = /^([drmfslt])([',]?)([1248])(\.?)$|^z([1248])(\.?)$/;

/**
 * Reads a tune written as syllables and note values, with `|` between bars: `d4 r4 m2 | r2 d2`.
 *
 * The letter is the syllable (d r m f s l t), `'` raises it an octave and `,` lowers it. The number
 * is the note value (1 whole, 2 half, 4 quarter, 8 eighth), `.` dots it, and `z` is a rest.
 * It throws on a bar of the wrong length, so a typing slip fails the tests and never reaches a singer.
 */
export function parseTune(id: string, text: string, options: { beatsPerBar?: number; bpm?: number } = {}): Tune {
  const beatsPerBar = options.beatsPerBar ?? 4;
  const notes: TuneNote[] = [];
  let beat = 0;
  text.split('|').forEach((bar, barIndex) => {
    const barStart = beat;
    for (const token of bar.trim().split(/\s+/)) {
      const match = TOKEN.exec(token);
      if (!match) throw new Error(`${id}: cannot read "${token}"`);
      const [, syllable, octave, value, dot, restValue, restDot] = match;
      const beats = BEATS[(value ?? restValue)!]! * ((dot ?? restDot) === '.' ? 1.5 : 1);
      const fromDo = syllable
        ? SYLLABLES[syllable]! + (octave === "'" ? 12 : octave === ',' ? -12 : 0)
        : null;
      notes.push({ fromDo, startBeat: beat, beats });
      beat += beats;
    }
    if (beat - barStart !== beatsPerBar) {
      throw new Error(`${id}: bar ${barIndex + 1} has ${beat - barStart} beats, not ${beatsPerBar}`);
    }
  });
  return { id, beatsPerBar, bpm: options.bpm ?? 66, notes, totalBeats: beat };
}
