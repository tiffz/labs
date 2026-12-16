import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '../labsTest';
import { enterEncoreApp } from '../helpers/enterEncoreApp';
import { gotoEncoreOriginalsQueue, openSeededOriginalStage } from '../helpers/encoreOriginalsQueue';
import { seedZineboxE2eGoogleSession } from '../helpers/zineboxDriveImport';
import { stubEncoreSignedInDrive, type E2eDriveFiles } from '../helpers/encoreDriveStub';
import { openNewPerformance } from '../helpers/encorePerformanceEditor';

/**
 * Download a video take as audio only: the CUJ is "I need just the sound, for a tool that only
 * takes audio files". The menu offers the original plus MP3 and WAV; picking one converts in the
 * browser, and the file that lands must decode as audio of the take's length.
 */
const MOV = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/encore-take.mov');
const VIDEO_ID = 'e2eOwnedVideoTakeForAudio0001';
const FILES: E2eDriveFiles = {
  [VIDEO_ID]: { id: VIDEO_ID, name: 'Bedroom demo.mov', mimeType: 'video/quicktime', ownedByMe: true },
};

for (const { format, label, ext, magic } of [
  { format: 'mp3', label: 'MP3 audio', ext: 'mp3', magic: /^(ID3|\xff[\xe0-\xff])/ },
  { format: 'wav', label: 'WAV audio', ext: 'wav', magic: /^RIFF....WAVE/s },
]) {
  test(`Encore Originals: a video take downloads as ${format}`, async ({ page }) => {
    test.setTimeout(60_000);
    await seedZineboxE2eGoogleSession(page);
    await stubEncoreSignedInDrive(page, FILES, { [VIDEO_ID]: readFileSync(MOV) });
    await enterEncoreApp(page);
    await gotoEncoreOriginalsQueue(page);
    await openSeededOriginalStage(page, 'E2E Queue A', 'Record takes');

    const takes = page.getByRole('region', { name: 'Demo takes' });
    await takes.getByRole('button', { name: 'Add take' }).click();
    const field = page.getByPlaceholder('Paste link');
    await field.fill(`https://drive.google.com/file/d/${VIDEO_ID}/view`);
    await field.press('Enter');
    const review = page.getByRole('region', { name: 'Takes ready to add' });
    await review.getByRole('button', { name: 'Add take' }).click();
    await expect(review).toBeHidden({ timeout: 15_000 });

    const row = takes.getByRole('listitem').filter({
      has: page.getByRole('textbox', { name: 'Take name' }).and(page.locator('[value^="Bedroom demo"]')),
    });
    await row.getByRole('button', { name: 'Download take' }).click();

    const menu = page.getByRole('menu', { name: 'Download as' });
    await expect(menu.getByRole('menuitem')).toHaveText([/Original video/, /MP3 audio/, /WAV audio/]);

    const downloadPromise = page.waitForEvent('download');
    await menu.getByRole('menuitem', { name: new RegExp(label) }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`Bedroom demo.${ext}`);
    await expect(menu).toBeHidden();

    const bytes = readFileSync(await download.path());
    expect(bytes.subarray(0, 12).toString('latin1')).toMatch(magic);

    // The file decodes as audio of the take's length (the fixture is 1 s), not as an empty shell.
    const seconds = await page.evaluate(async (b64) => {
      const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(raw.buffer);
      return decoded.duration;
    }, bytes.toString('base64'));
    expect(seconds).toBeGreaterThan(0.9);
    expect(seconds).toBeLessThan(1.2);
  });
}

test('Encore performance: a saved Drive video downloads as audio only', async ({ page }) => {
  test.setTimeout(60_000);
  const GIG = 'e2eOwnedPerformanceVideo000001';
  await seedZineboxE2eGoogleSession(page);
  await stubEncoreSignedInDrive(
    page,
    { [GIG]: { id: GIG, name: 'My gig.mov', mimeType: 'video/quicktime', ownedByMe: true } },
    { [GIG]: readFileSync(MOV) },
  );
  await enterEncoreApp(page);
  const editor = await openNewPerformance(page);
  await editor.getByPlaceholder('YouTube, Google Drive, or URL').fill(`https://drive.google.com/file/d/${GIG}/view`);
  await expect(editor.getByText('My gig.mov').first()).toBeVisible({ timeout: 10_000 });
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden({ timeout: 15_000 });

  const performances = page.getByRole('region', { name: /^Performances/ });
  await performances.getByRole('button', { name: 'Download performance video' }).click();
  const menu = page.getByRole('menu', { name: 'Download as' });
  await expect(menu.getByRole('menuitem')).toHaveText([/Original video/, /MP3 audio/, /WAV audio/]);
  const downloadPromise = page.waitForEvent('download');
  await menu.getByRole('menuitem', { name: /MP3 audio/ }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('My gig.mp3');
  expect(readFileSync(await download.path()).subarray(0, 3).toString('latin1')).toMatch(/^(ID3|\xff[\xe0-\xff])/);
});
