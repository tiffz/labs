import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EncoreLyricsInOwnWordsExerciseRun, EncoreSong } from '../types';
import { buildPracticeExercisePdfBytes } from './encorePracticeExerciseExport';

/** A real font with Cyrillic, from a package we already install, in place of the Noto Sans download. */
const CYRILLIC_TTF = createRequire(import.meta.url).resolve(
  'pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf',
);

async function readPdfText(bytes: Uint8Array): Promise<string> {
  // pdf.js takes over the buffer it is given, so hand it a copy.
  const task = getDocument({ data: bytes.slice() });
  const pdf = await task.promise;
  const page = await pdf.getPage(1);
  const { items } = await page.getTextContent();
  await task.destroy();
  return items.map((item) => ('str' in item ? item.str : '')).join(' ');
}

describe('buildPracticeExercisePdfBytes (Unicode)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('embeds Cyrillic lyrics (uses Noto Sans, not WinAnsi Helvetica)', async () => {
    const font = await readFile(CYRILLIC_TTF);
    const fetchFont = vi.fn<typeof fetch>(async () => new Response(new Uint8Array(font)));
    vi.stubGlobal('fetch', fetchFont);
    const song: EncoreSong = {
      id: 's1',
      title: 'T',
      artist: 'A',
      journalMarkdown: '',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-02T00:00:00Z',
    };
    const run: EncoreLyricsInOwnWordsExerciseRun = {
      id: 'r1',
      kind: 'lyricsInOwnWords',
      status: 'draft',
      startedAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-02T00:00:00Z',
      sections: [
        { title: 'Verse', lines: [{ original: 'привет', rewrite: 'hello' }] },
      ],
    };
    const bytes = await buildPracticeExercisePdfBytes(song, run);
    expect(bytes.length).toBeGreaterThan(2000);
    expect(String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!)).toBe('%PDF');
    expect(fetchFont.mock.calls.map(([url]) => String(url).split('/').pop()).sort()).toEqual([
      'NotoSans-Bold.ttf',
      'NotoSans-Regular.ttf',
    ]);
    expect(await readPdfText(bytes)).toContain('привет');
  }, 30_000);
});
