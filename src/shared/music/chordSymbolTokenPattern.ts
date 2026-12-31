/**
 * Shared chord-symbol token pattern for pasted charts, ChordPro inline tokens, and export.
 *
 * Built from parts (triad, extension, suspension, alterations) rather than a list of whole
 * suffixes. A list always misses one: without `m9`, `Dm9` read as `Dm` plus a stray `9`, so the
 * whole chord line was imported as lyrics.
 *
 * Longest alternatives first (maj before m, 69 before 6).
 */
const CHORD_TRIAD = '(?:m|min)(?:maj|Maj|M)(?=\\d)|maj|min|dim|aug|m|M|\\+|°|ø|Δ';
const CHORD_EXTENSION = '6\\/9|69|5|6|7|9|11|13';
const CHORD_SUSPENSION = 'sus(?:2|4|7)?';
const CHORD_ALTERATION = '(?:b|#)(?:5|9|11|13)|add(?:2|4|6|9|11|13)|no(?:3|5)';
const CHORD_SYMBOL_QUALITY = `(?:${CHORD_TRIAD})?(?:${CHORD_EXTENSION})?(?:${CHORD_SUSPENSION})?(?:${CHORD_ALTERATION})*`;

/**
 * Up to two accidentals after a root letter. `Bbb5` stays B♭ with a flat fifth, as charts write it; `Bbb` is
 * B double flat, the sixth of D♭ minor.
 */
export const CHORD_ACCIDENTAL = '(?:(?:##|bb)(?!5|9|11|13)|#|b)?';
export const CHORD_ROOT = `[A-G]${CHORD_ACCIDENTAL}`;

const CHORD_SYMBOL_BODY = `${CHORD_ROOT}${CHORD_SYMBOL_QUALITY}(?:\\([^)]+\\))?(?:\\/${CHORD_ROOT})?`;

/** Anchored — validates a single chord token. */
export const CHORD_SYMBOL_TOKEN_RE = new RegExp(`^${CHORD_SYMBOL_BODY}$`);

/** Global — finds chord tokens in a chord-only line. */
export const CHORD_SYMBOL_TOKEN_GLOBAL_RE = new RegExp(CHORD_SYMBOL_BODY, 'g');

/** Case-insensitive anchored variant (two-column export). */
export const CHORD_SYMBOL_TOKEN_RE_I = new RegExp(`^${CHORD_SYMBOL_BODY}$`, 'i');
