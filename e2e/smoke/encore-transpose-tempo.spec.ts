import { test, expect } from '../labsTest';
import { enterEncoreApp } from '../helpers/enterEncoreApp';
import {
  gotoEncoreOriginalsQueue,
  openSeededOriginalStage,
} from '../helpers/encoreOriginalsQueue';
import { heardAgainstElement, installSpeakerTap } from '../helpers/speakerTap';
import {
  createBeatWavBlob,
  STANZA_E2E_TRANSPOSED_BEAT_SEC,
} from '../../src/stanza/e2e/stanzaE2eBootstrap';

/**
 * Encore plays transposed takes through the same shared mirror as Stanza. A transposed, slowed take
 * must still sound where its element is; it used to run at 2^(semitones/12) whatever the speed.
 */
test('Encore: a transposed, slowed take keeps its tempo', async ({ page }) => {
  await installSpeakerTap(page);
  await enterEncoreApp(page);
  await gotoEncoreOriginalsQueue(page);
  await openSeededOriginalStage(page, 'E2E Queue A', 'Record takes');
  await page.locator('input[type="file"][multiple]').setInputFiles({
    name: 'beats.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(await (await createBeatWavBlob(20)).arrayBuffer()),
  });
  const review = page.getByRole('region', { name: 'Takes ready to add' });
  await review.getByRole('button', { name: 'Add take' }).click();
  const row = page.getByRole('listitem').filter({
    has: page
      .getByRole('textbox', { name: 'Take name' })
      .and(page.locator('[value^="beats"]')),
  });
  await row.getByRole('button', { name: 'Play take' }).click();

  for (let i = 0; i < 3; i++) {
    await page
      .getByRole('button', { name: 'Transpose up one semitone' })
      .click();
  }
  await page.getByRole('button', { name: /Open menu to change speed/ }).click();
  await page
    .getByRole('list', { name: 'Common playback speed presets' })
    .getByRole('button', { name: '0.75×', exact: true })
    .click();

  // Forget what sounded while the controls were still being set, then listen for 5 s of take.
  const from = await page.evaluate(() => {
    window.__energy!.forEach((blocks) => blocks.splice(0));
    return Math.max(...window.__readings!.flatMap((r) => r.map(([, m]) => m)));
  });
  await page.waitForFunction(
    (until) => window.__readings!.some((r) => (r.at(-1)?.[1] ?? 0) >= until),
    from + 5.5,
    { timeout: 20_000 }
  );
  const heard = await heardAgainstElement(
    page,
    0.75,
    STANZA_E2E_TRANSPOSED_BEAT_SEC
  );
  const list = heard.map((h) => h.aheadMs.toFixed(0)).join(', ');
  expect(heard.length, list).toBeGreaterThanOrEqual(8);
  // The first may straddle the moment listening began.
  for (const { aheadMs } of heard.slice(1))
    expect(Math.abs(aheadMs), list).toBeLessThan(40);
});
