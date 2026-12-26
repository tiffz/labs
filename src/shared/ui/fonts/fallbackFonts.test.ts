import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '../../..');

/** Stacks that never paint page text while a font loads, each with the reason. */
const EXEMPT: Record<string, string> = {
  'shared/notation/scoreDisplayHelpers.ts':
    'VexFlow writes it into exported scores, outside the page',
};

/** What an app imports to load each font. Roboto and Inter come with `appFonts` in every app. */
const LOADED_BY: Record<string, RegExp> = {
  'JetBrains Mono': /appFontsJetBrainsMono/,
  'Cormorant Garamond': /@fontsource\/cormorant-garamond/,
  Fraunces: /@fontsource\/fraunces/,
};

const standIns = [
  ...new Set(
    [
      ...readFileSync(
        path.join(__dirname, 'fallbackFonts.css'),
        'utf8'
      ).matchAll(/font-family: '(.+) Fallback'/g),
    ].map((match) => match[1])
  ),
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === 'node_modules' ? [] : sourceFiles(file);
    return /\.(css|html|tsx?)$/.test(entry.name) &&
      !/\.test\.|generated/.test(entry.name)
      ? [file]
      : [];
  });
}

/** Each place `source` names a web font first in a stack, and what comes after it. */
function stacksMissingStandIn(source: string): string[] {
  return standIns.flatMap((font) =>
    [
      ...source.matchAll(
        new RegExp(`(["'])${font}\\1\\s*,\\s*(?:(["'])(.+?)\\2|[\\w-]+)`, 'g')
      ),
    ]
      .filter((match) => match[3] !== `${font} Fallback`)
      .map((match) => match[0].replace(/\s+/g, ' '))
  );
}

describe('fallback fonts', () => {
  it('covers the fonts that apps load for text', () => {
    expect(standIns).toEqual([
      'Roboto',
      'Inter',
      'JetBrains Mono',
      'Cormorant Garamond',
      'Fraunces',
    ]);
  });

  it('spots a stack without its stand-in, in either quote style', () => {
    expect(stacksMissingStandIn(`font-family: 'Inter', sans-serif;`)).toEqual([
      `'Inter', sans-serif`,
    ]);
    expect(
      stacksMissingStandIn(`fontFamily: '"Roboto", "Helvetica"'`)
    ).toHaveLength(1);
    expect(
      stacksMissingStandIn(
        `font-family: 'Inter', 'Inter Fallback', sans-serif;`
      )
    ).toEqual([]);
  });

  it('follows every web font in every stack, so text does not move when the font lands', () => {
    const missing = sourceFiles(SRC).flatMap((file) => {
      const name = path.relative(SRC, file);
      return name in EXEMPT
        ? []
        : stacksMissingStandIn(readFileSync(file, 'utf8')).map(
            (stack) => `${name}: ${stack}`
          );
    });
    expect(missing).toEqual([]);
  });

  it('never outlives the font it stands in for: an app that names one loads the font', () => {
    const unloaded = sourceFiles(SRC).flatMap((file) => {
      const name = path.relative(SRC, file);
      const app = name.split(path.sep)[0];
      if (app === 'shared') return [];
      const source = readFileSync(file, 'utf8');
      return Object.entries(LOADED_BY)
        .filter(([font]) => source.includes(`${font} Fallback`))
        .filter(
          ([, loads]) =>
            !loads.test(readFileSync(path.join(SRC, app, 'main.tsx'), 'utf8'))
        )
        .map(([font]) => `${name}: ${font}`);
    });
    expect(unloaded).toEqual([]);
  });
});
