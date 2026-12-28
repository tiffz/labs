import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const html = readFileSync(join(__dirname, 'index.html'), 'utf8');
const asked = new Set(decodeURIComponent(/Noto\+Color\+Emoji[^"]*[?&]text=([^"&]+)/.exec(html)?.[1] ?? ''));

/** Every character of every emoji in the game's code, joiners included, and which file has it. */
const drawn = readdirSync(__dirname, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|spec)\.tsx?$/.test(file))
  .flatMap((file) =>
    [...readFileSync(join(__dirname, file), 'utf8').matchAll(/\p{Emoji_Presentation}|\p{Extended_Pictographic}|\u200d|\ufe0f/gu)].map(
      ([character]) => ({ character, file }),
    ),
  );

describe('the emoji font Corp asks for', () => {
  it('finds the emoji in the code', () => {
    expect(new Set(drawn.map(({ character }) => character)).size).toBeGreaterThan(10);
  });

  it('has every emoji the game draws', () => {
    const missing = drawn.filter(({ character }) => !asked.has(character));
    expect(missing, 'add these to `text=` in src/corp/index.html').toEqual([]);
  });

  it('has the digits that count items', () => {
    expect([...'0123456789'].filter((digit) => !asked.has(digit))).toEqual([]);
  });

  it('comes after the Apple font, because Safari draws this one as blanks', () => {
    const families = readdirSync(__dirname, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.css'))
      .flatMap((file) => readFileSync(join(__dirname, file), 'utf8').match(/font-family:[^;]*Noto Color Emoji[^;]*;/g) ?? []);
    expect(families.length).toBeGreaterThan(2);
    for (const family of families) expect(family).toMatch(/Apple Color Emoji.*Noto Color Emoji/s);
  });
});
