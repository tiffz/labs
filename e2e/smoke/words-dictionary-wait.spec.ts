import { test, expect, type Page } from '../labsTest';

/**
 * CUJ-002 (src/words/CUJs.md): Words opens before its pronunciation dictionary arrives. Until then a
 * song with unknown words must show no score and save no rhythm, because either would be a guess.
 */

/** The built file is stressDictionary-<hash>.js. A dev server serves stressDictionary.txt. */
const DICTIONARY = /stressDictionary(?:-|\.txt)/;
const SCORE_CODE = /VexLyricScore/;
/** The samples. A dev server also serves the code that asks for them, as salamanderPianoSamplePool.ts. */
const PIANO = /\/salamander\/[^/]+\.mp3/;
const LYRICS = 'Tomorrow the guitar will record';
const RHYTHM = 'D---T---K---T---';

const encode = (text: string) => Buffer.from(text).toString('base64url');
const SHARED_LINK = `/words/?song=${encode(
  JSON.stringify({
    sections: [
      {
        id: 'shared-verse',
        type: 'verse',
        lyrics: LYRICS,
        chordProgressionInput: 'C-G',
        chordStyleId: 'simple',
        isLocked: false,
        templateNotation: 'D---D---D---D---',
        rhythmVariationSeed: 0,
        soundVariationSeed: 0,
        linkedToPreviousChorusLyrics: false,
        linkedToPreviousChorusTemplate: false,
      },
    ],
    songKey: 'C',
  }),
)}`;

/** Hold a download back until the returned function lets it through, or fails it. */
async function hold(page: Page, download: RegExp, end: 'arrives' | 'fails' = 'arrives') {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(download, async (route) => {
    await released;
    await (end === 'arrives' ? route.fallback() : route.abort());
  });
  return release;
}

/**
 * Mark this page load, so a reload shows. A production build reloads the page when an import is
 * rejected, which would throw away an edit.
 */
const markPageLoad = (page: Page) => page.evaluate(() => document.body.setAttribute('data-same-load', ''));
const expectSamePageLoad = (page: Page) => expect(page.locator('body[data-same-load]')).toHaveCount(1);

const score = (page: Page) => page.locator('.words-vex-score svg').first();
const play = (page: Page) =>
  page.getByRole('button', { name: 'Play', exact: true });

test.describe('Words before its dictionary arrives', () => {
  test('a shared song shows its lyrics, waits for its score, and keeps its link', async ({ page }) => {
    const release = await hold(page, DICTIONARY);
    // The rhythm in the link is not the one these lyrics give, so a rewrite of either shows.
    const link = `${SHARED_LINK}&pat64=${encode(RHYTHM)}`;
    await page.goto(link);

    await expect(page.locator('.words-section-textarea').first()).toHaveValue(LYRICS);
    await expect(page.getByText('Loading pronunciations…')).toBeVisible();
    await expect(play(page)).toBeDisabled();
    await expect(score(page)).toHaveCount(0);
    // URL writes are queued for 200 ms; give a wrong one time to land.
    await page.waitForTimeout(500);
    expect(page.url()).toContain(link);

    release();
    await expect(score(page)).toBeVisible({ timeout: 15_000 });
    await expect(play(page)).toBeEnabled();
    await expect(page.getByText('Loading pronunciations…')).toHaveCount(0);
    // Now the link carries the rhythm the song has, and still the song.
    await expect.poll(() => new URL(page.url()).searchParams.get('pat64')).not.toBe(encode(RHYTHM));
    expect(page.url()).toContain(SHARED_LINK);
  });

  test('the default song draws at once and does not redraw when the dictionary lands', async ({ page }) => {
    const release = await hold(page, DICTIONARY);
    await page.goto('/words/');
    await expect(score(page)).toBeVisible({ timeout: 15_000 });
    await expect(play(page)).toBeEnabled();
    await score(page).evaluate((svg) => svg.setAttribute('data-drawn-first', ''));

    const arrived = page.waitForResponse(DICTIONARY);
    release();
    await (await arrived).finished();
    // Nothing on screen says the dictionary landed, so give a redraw time to happen.
    await page.waitForTimeout(500);
    await expect(score(page)).toHaveAttribute('data-drawn-first', '');

    // It did land: a word only the dictionary knows gets its score.
    const verse = page.locator('.words-section-textarea').first();
    await verse.fill('Tomorrow');
    await expect(score(page).locator('title', { hasText: 'word: Tomorrow' }).first()).toBeAttached({
      timeout: 15_000,
    });
  });

  test('the score, the dictionary and the piano download in turn', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (request) => {
      if (DICTIONARY.test(request.url())) asked.push('dictionary');
      if (PIANO.test(request.url())) asked.push('piano');
    });
    const drawScore = await hold(page, SCORE_CODE);
    const releaseDictionary = await hold(page, DICTIONARY);
    await page.goto('/words/');
    await expect(page.locator('.words-section-textarea').first()).toBeVisible();
    // Give a download that does not wait its turn time to start.
    await page.waitForTimeout(500);
    expect(asked).toEqual([]);

    drawScore();
    await expect(score(page)).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => asked).toContain('dictionary');
    await page.waitForTimeout(500);
    expect(asked).not.toContain('piano');

    releaseDictionary();
    await expect.poll(() => asked).toContain('piano');
  });

  test('play asks for the piano without waiting for its turn', async ({ page }) => {
    await hold(page, DICTIONARY);
    await page.goto('/words/');
    await expect(score(page)).toBeVisible({ timeout: 15_000 });
    const piano = page.waitForRequest(PIANO);
    await play(page).click();
    await piano;
  });

  test('each score has its final height before the notation library arrives', async ({ page }) => {
    const release = await hold(page, SCORE_CODE);
    await page.goto('/words/');
    const heights = () =>
      page.locator('.words-vex-score').evaluateAll((boxes) => boxes.map((box) => box.clientHeight));
    await expect(page.locator('.words-vex-score')).toHaveCount(2);
    const held = await heights();
    expect(Math.min(...held)).toBeGreaterThan(100);

    release();
    await expect(page.locator('.words-vex-score svg')).toHaveCount(2, { timeout: 15_000 });
    expect(await heights()).toEqual(held);
  });

  test('a failed download says so, and trying again loads it', async ({ page }) => {
    const fail = await hold(page, DICTIONARY, 'fails');
    await page.goto(SHARED_LINK);
    await expect(page.getByText('Loading pronunciations…')).toBeVisible();
    await markPageLoad(page);
    fail();
    await expect(page.getByText('Could not load pronunciations.')).toBeVisible();
    await expect(page.locator('.words-section-textarea').first()).toHaveValue(LYRICS);

    await page.unroute(DICTIONARY);
    await page.getByRole('button', { name: 'try again' }).click();
    await expect(score(page)).toBeVisible({ timeout: 15_000 });
    await expectSamePageLoad(page);
  });

  test('the lyrics stay on screen when the notation library fails', async ({ page }) => {
    const fail = await hold(page, SCORE_CODE, 'fails');
    await page.goto('/words/');
    const verse = page.locator('.words-section-textarea').first();
    await expect(verse).toBeVisible();
    await markPageLoad(page);
    fail();
    await expect(page.getByText('Could not load the score.').first()).toBeVisible();
    await expect(verse).toBeVisible();
    await expectSamePageLoad(page);
  });
});
