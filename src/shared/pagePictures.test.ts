import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module, no types
import * as pictures from '../../scripts/pagePictures.mjs';

const {
  appsTouched,
  changedAreas,
  COMMENT_MARK,
  commentFor,
  cropFor,
  pageId,
  SHOWN_OPEN,
  withoutMovement,
} = pictures;

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);

/** A plain grey picture, with boxes painted on it. */
function picture(
  width: number,
  height: number,
  boxes: [number, number, number, number, number][] = []
) {
  const data = new Uint8ClampedArray(width * height * 4).fill(200);
  for (const [x, y, w, h, shade] of boxes)
    for (let row = y; row < y + h; row += 1)
      for (let col = x; col < x + w; col += 1)
        data.fill(shade, (row * width + col) * 4, (row * width + col) * 4 + 3);
  return { width, height, data };
}

describe('what counts as a changed page', () => {
  it('sees nothing in two equal pictures', () => {
    expect(changedAreas(picture(400, 300), picture(400, 300))).toEqual([]);
  });

  it('sees a faint change far too small for the 1% check', () => {
    // 24 x 8 of 400 x 300 is 0.16% of the page, 12 shades apart: Universal Tom's time signature.
    const areas = changedAreas(
      picture(400, 300),
      picture(400, 300, [[320, 80, 24, 8, 212]])
    );
    expect(areas).toEqual([{ x: 320, y: 80, width: 24, height: 8 }]);
  });

  it('joins the letters of one line and keeps far changes apart', () => {
    const after = picture(400, 300, [
      [16, 16, 8, 8, 0],
      [40, 16, 8, 8, 0],
      [16, 200, 8, 8, 0],
    ]);
    expect(changedAreas(picture(400, 300), after)).toEqual([
      { x: 16, y: 16, width: 32, height: 8 },
      { x: 16, y: 200, width: 8, height: 8 },
    ]);
  });

  it('counts the part of a page that grew', () => {
    expect(changedAreas(picture(80, 80), picture(80, 120))).toEqual([
      { x: 0, y: 80, width: 80, height: 40 },
    ]);
  });

  it('leaves out what the page moves by itself, and keeps the rest', () => {
    const eye = { x: 100, y: 100, width: 8, height: 8 };
    const title = { x: 100, y: 200, width: 80, height: 16 };
    expect(withoutMovement([eye, title], [{ ...eye, x: 112 }])).toEqual([
      title,
    ]);
    expect(withoutMovement([title], [])).toEqual([title]);
  });

  it('runs in the browser as text, so it uses nothing from outside itself', () => {
    const alone = new Function(`return ${changedAreas.toString()}`)();
    expect(
      alone(picture(80, 80), picture(80, 80, [[8, 8, 8, 8, 0]]))
    ).toHaveLength(1);
  });
});

describe('the part of the page shown', () => {
  it('holds every change with some page around it', () => {
    const crop = cropFor(
      [
        { x: 0, y: 500, width: 9, height: 20 },
        { x: 0, y: 900, width: 9, height: 20 },
      ],
      2000
    );
    expect(crop).toEqual({ top: 436, height: 548, cut: false });
  });

  it('stays on the page, and says when it left changes out', () => {
    expect(cropFor([{ x: 0, y: 790, width: 9, height: 10 }], 800)).toEqual({
      top: 540,
      height: 260,
      cut: false,
    });
    expect(
      cropFor([{ x: 0, y: 0, width: 9, height: 5000 }], 5000)
    ).toMatchObject({ top: 0, height: 1400, cut: true });
  });
});

describe('the comment', () => {
  const pages = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      name: `p${i}`,
      file: `p${i}.png`,
      cut: false,
    }));
  const url = (p: { file: string }) => `https://x/${p.file}`;

  it('is not posted when nothing changed, and takes back an old one', () => {
    expect(commentFor([], url, false)).toBeNull();
    expect(commentFor([], url, true)).toContain('No page looks different');
  });

  it('shows every picture and folds away the long tail', () => {
    const body = commentFor(pages(SHOWN_OPEN + 2), url, false);
    expect(body.startsWith(COMMENT_MARK)).toBe(true);
    expect(body.match(/!\[/g)).toHaveLength(SHOWN_OPEN + 2);
    expect(body.split('<details>')[1].match(/!\[/g)).toHaveLength(2);
    expect(commentFor(pages(1), url, false)).not.toContain('<details>');
  });

  it('lets no markup through a page name', () => {
    expect(
      commentFor(
        [{ name: 'a](x)@tiff', file: 'a.png', cut: false }],
        url,
        false
      )
    ).toContain('**axtiff**');
  });
});

it('picks the apps a branch changed, and says when shared code changed', () => {
  expect(
    appsTouched([
      'src/words/a.ts',
      'src/cats/b.tsx',
      'src/cats/README.md',
      'src/scales/x.test.ts',
      'docs/x.md',
    ])
  ).toEqual({ apps: ['cats', 'words'], shared: false });
  expect(appsTouched(['src/shared/theme.css'])).toEqual({
    apps: [],
    shared: true,
  });
  expect(pageId('/words/?song=1&b=2')).toBe('words-song-1-b-2');
});

it('installs nothing in the job whose token can write', () => {
  const ci = readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  const job = ci.split(/^ {2}page-pictures:$/m)[1].split(/^ {2}[\w-]+:$/m)[0];
  expect(job).toContain('contents: write');
  expect(job).not.toMatch(/npm |npx |setup-project/);
  const imports = ['post-page-pictures', 'pagePictures'].flatMap((name) =>
    [
      ...readFileSync(path.join(ROOT, `scripts/${name}.mjs`), 'utf8').matchAll(
        /from '([^']+)'/g
      ),
    ].map((m) => m[1])
  );
  expect(imports.length).toBeGreaterThan(0);
  expect(imports.filter((from) => !/^(node:|\.\/)/.test(from))).toEqual([]);
});
