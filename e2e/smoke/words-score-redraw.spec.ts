import { test, expect, type Page } from '../labsTest';
import { enterWordsApp } from '../helpers/enterWordsApp';

/**
 * CUJ-001 (src/words/CUJs.md): drawing a score is the costliest thing Words does, so
 * playback only repaints the highlight. A score redraws when its box changes width, and then the
 * highlight must be back before the browser paints.
 */

/** What is lit in one score. */
interface Lit {
  notes: number;
  beats: number;
  chords: number;
}

interface ScoreWatch {
  /** One entry per rebuilt score: which one, and what was lit once the page had finished. */
  redraws: { score: number; lit: Lit }[];
  /** Each note the highlight reached, as its place among all the notes on the page. */
  notes: number[];
  /** Each metronome dot the highlight reached. */
  beats: string[];
}

declare global {
  interface Window {
    __wordsScores?: ScoreWatch;
  }
}

const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };

/** Record every redraw and highlight from now on. */
async function watchScores(page: Page): Promise<void> {
  await page.evaluate(() => {
    const RED = '#ef4444';
    const watch: ScoreWatch = { redraws: [], notes: [], beats: [] };
    window.__wordsScores = watch;
    const boxes = [...document.querySelectorAll('.words-vex-score')];
    const isLit = (mark: Element) => mark.getAttribute('fill') === RED;
    const count = (box: Element, marks: string) => [...box.querySelectorAll(marks)].filter(isLit).length;
    boxes.forEach((box, score) => {
      new MutationObserver((changes) => {
        const redrawn = changes.some((c) => [...c.addedNodes].some((node) => node.nodeName === 'svg'));
        if (redrawn) {
          const lit = {
            notes: count(box, 'g.vf-stavenote'),
            beats: count(box, 'circle[data-tier]'),
            // Of the bold labels, only chord names turn red without a syllable's tooltip.
            chords: count(box, 'text:not(:has(title)):not(g *)'),
          };
          watch.redraws.push({ score, lit });
        }
        for (const { type, target } of changes) {
          if (type !== 'attributes' || !(target instanceof Element) || !isLit(target)) continue;
          if (target.matches('circle[data-tier]')) {
            const beat = `${score}: ${target.getAttribute('cx')}, ${target.getAttribute('cy')}`;
            if (watch.beats.at(-1) !== beat) watch.beats.push(beat);
          }
          if (target.matches('g.vf-stavenote')) {
            const note = [...document.querySelectorAll('.words-vex-score g.vf-stavenote')].indexOf(target);
            if (watch.notes.at(-1) !== note) watch.notes.push(note);
          }
        }
      }).observe(box, { childList: true, subtree: true, attributeFilter: ['fill'] });
    });
  });
}

const watched = (page: Page) => page.evaluate(() => window.__wordsScores!);

/** Fill, stroke and weight of every mark in every score, as the browser paints them. */
const inkOnPage = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.words-vex-score svg *')].map((mark) => {
      const { fill, stroke, strokeWidth, fontWeight } = getComputedStyle(mark);
      return `${mark.tagName} ${fill} ${stroke} ${strokeWidth} ${fontWeight}`;
    }),
  );

/** How large each score is drawn. */
const scoreSizes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<SVGElement>('.words-vex-score svg')].map(
      (svg) => `${svg.style.width} x ${svg.style.height}`,
    ),
  );

async function openDefaultSong(page: Page): Promise<void> {
  await enterWordsApp(page);
  await expect(page.locator('.words-vex-score svg')).toHaveCount(2, { timeout: 15_000 });
}

const play = (page: Page) =>
  page.getByRole('button', { name: 'Play', exact: true });
const stop = (page: Page) =>
  page.getByRole('button', { name: 'Stop', exact: true });

test.describe('Words score redraws', () => {
  test('playing moves the highlight, redraws nothing, and leaves no mark', async ({ page }) => {
    await openDefaultSong(page);
    const inkBefore = await inkOnPage(page);
    await watchScores(page);

    await play(page).click();
    // Eight beats at the default 100 BPM is 4.2 s from the first to the last.
    await expect.poll(async () => (await watched(page)).beats.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(8);
    const { redraws, notes, beats } = await watched(page);

    expect(redraws.length, 'scores rebuilt while playing').toBe(0);
    expect(new Set(beats).size, 'each beat lights its own dot').toBe(beats.length);
    // The highlight reads the score forward. A slow frame may step over a short note.
    expect(notes.length).toBeGreaterThan(4);
    expect(notes).toEqual([...new Set(notes)].sort((a, b) => a - b));

    await stop(page).click();
    await expect.poll(() => inkOnPage(page)).toEqual(inkBefore);
    expect((await watched(page)).redraws.length, 'scores rebuilt after stopping').toBe(0);
  });

  test('turning the phone draws the score as if opened that way round', async ({ page }) => {
    await page.setViewportSize(PORTRAIT);
    await openDefaultSong(page);
    const portrait = await scoreSizes(page);
    await page.setViewportSize(LANDSCAPE);
    await openDefaultSong(page);
    const landscape = await scoreSizes(page);
    expect(landscape).not.toEqual(portrait);

    await page.setViewportSize(PORTRAIT);
    await expect.poll(() => scoreSizes(page)).toEqual(portrait);
    await page.setViewportSize(LANDSCAPE);
    await expect.poll(() => scoreSizes(page)).toEqual(landscape);
  });

  test('turning the phone mid-song keeps the highlight on', async ({ page }) => {
    await page.setViewportSize(LANDSCAPE);
    await openDefaultSong(page);
    await watchScores(page);
    await play(page).click();
    await expect.poll(async () => (await watched(page)).beats.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);

    await page.setViewportSize(PORTRAIT);
    await expect
      .poll(async () => new Set((await watched(page)).redraws.map((redraw) => redraw.score)).size)
      .toBe(2);
    const { redraws, beats } = await watched(page);
    // The verse is playing. The note, its beat and its chord are lit as soon as the new score is in.
    for (const { lit } of redraws.filter((redraw) => redraw.score === 0)) {
      expect(lit).toEqual({ notes: 1, beats: 1, chords: 1 });
    }

    // And they keep moving on the new score.
    await expect.poll(async () => (await watched(page)).beats.length).toBeGreaterThan(beats.length + 1);
  });
});
