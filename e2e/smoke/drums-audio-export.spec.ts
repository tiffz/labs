import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '../labsTest';

/**
 * Every audio format Drums exports must decode to the rhythm the user wrote.
 *
 * WAV comes from our own encoder and is the reference. MP3 goes through lamejs, OGG and FLAC
 * through ffmpeg.wasm (`src/shared/music/audioCodecs.ts`). @ffmpeg/ffmpeg and @ffmpeg/util are on
 * 0.x, so a Dependabot patch bump may break them, and before this spec nothing exported a single
 * encoded file. Each export is decoded by the browser, the way a player would, and must match the
 * WAV in length and loudness.
 *
 * ffmpeg loads its core from unpkg at the version in package.json (vite.config.ts). No e2e request may leave
 * the machine (labsTest.ts), so this serves the core from the installed @ffmpeg/core devDependency,
 * and fails if the app asks for a different version than the one installed.
 */

const RHYTHM = 'D-T-K-S-D-T-K-S-|D---T---K---S---';

async function exportAs(page: Page, label: 'WAV' | 'MP3' | 'OGG' | 'FLAC'): Promise<Buffer> {
  await page.getByRole('button', { name: /Download rhythm/i }).click();
  const panel = page.locator('.shared-export-panel-drums');
  await expect(panel).toBeVisible({ timeout: 10_000 });
  // The radio itself is visually hidden; the user clicks its row.
  const radio = panel.getByRole('radio', { name: label, exact: true });
  await panel
    .locator('.shared-export-format-row')
    .filter({ has: page.getByRole('radio', { name: label, exact: true }) })
    .click();
  await expect(radio).toBeChecked();
  const download = page.waitForEvent('download', { timeout: 60_000 });
  await panel.getByRole('button', { name: /^Export$/ }).click();
  // A failed export keeps the panel open with its reason; report that, not a download timeout.
  const failed = panel
    .locator('.shared-export-error')
    .waitFor({ timeout: 60_000 })
    .then(
      async (): Promise<never> => {
        throw new Error(`${label} export failed: ${await panel.locator('.shared-export-error').textContent()}`);
      },
      // No error appeared: let the download decide.
      () => new Promise<never>(() => {}),
    );
  const file = await (await Promise.race([download, failed])).path();
  // A successful export closes the panel.
  await expect(panel).toBeHidden();
  return readFileSync(file);
}

/** Decode with the browser's own decoder: length in seconds and RMS loudness. */
async function decode(page: Page, bytes: Buffer): Promise<{ seconds: number; rms: number }> {
  return page.evaluate(async (base64) => {
    const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const ctx = new OfflineAudioContext(1, 1, 44100);
    const buffer = await ctx.decodeAudioData(data.buffer);
    const samples = buffer.getChannelData(0);
    let sum = 0;
    for (const s of samples) sum += s * s;
    return { seconds: buffer.duration, rms: Math.sqrt(sum / samples.length) };
  }, bytes.toString('base64'));
}

test.describe('Drums audio export', () => {
  test('MP3, OGG and FLAC decode to the same rhythm as the WAV', async ({ page }, testInfo) => {
    // Four exports, each a render plus an encode: four times the configured per-test budget.
    test.setTimeout(testInfo.timeout * 4);
    const coreDir = path.join(testInfo.config.rootDir, 'node_modules/@ffmpeg/core');
    const installed = JSON.parse(readFileSync(path.join(coreDir, 'package.json'), 'utf8')).version as string;
    const requested: string[] = [];
    await page.route(/^https:\/\/unpkg\.com\/@ffmpeg\/core@([^/]+)\/dist\/esm\/([\w.-]+)$/, async (route) => {
      const [, version, file] = route.request().url().match(/@ffmpeg\/core@([^/]+)\/dist\/esm\/([\w.-]+)$/)!;
      requested.push(version);
      await route.fulfill({
        path: path.join(coreDir, 'dist/esm', file),
        contentType: file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
      });
    });

    await page.goto('/drums/');
    const input = page.getByPlaceholder('D-T-__T-D---T---');
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(RHYTHM);
    await input.blur();
    await expect(page.locator('.vexflow-container svg')).toBeVisible({ timeout: 20_000 });

    const wav = await test.step('export and decode WAV', async () => decode(page, await exportAs(page, 'WAV')));
    expect(wav.seconds).toBeGreaterThan(1);
    expect(wav.rms).toBeGreaterThan(0.01);

    const signatures = { MP3: null, OGG: 'OggS', FLAC: 'fLaC' } as const;
    for (const label of ['MP3', 'OGG', 'FLAC'] as const) {
      const bytes = await test.step(`export ${label}`, () => exportAs(page, label));
      const magic = signatures[label];
      if (magic) expect(bytes.subarray(0, 4).toString('latin1'), `${label} signature`).toBe(magic);
      const decoded = await test.step(`decode ${label}`, () => decode(page, bytes));
      // MP3 frames pad the end by up to two frames (~52 ms at 44.1 kHz); the lossless and Vorbis
      // streams carry the exact sample count.
      expect(Math.abs(decoded.seconds - wav.seconds), `${label} length vs WAV`).toBeLessThan(label === 'MP3' ? 0.08 : 0.01);
      expect(decoded.rms / wav.rms, `${label} loudness vs WAV`).toBeGreaterThan(0.8);
      expect(decoded.rms / wav.rms, `${label} loudness vs WAV`).toBeLessThan(1.25);
    }

    expect(requested.length, 'ffmpeg core was never requested; did OGG/FLAC stop using ffmpeg?').toBeGreaterThan(0);
    expect(
      [...new Set(requested)],
      `the app loads @ffmpeg/core ${requested[0]} but ${installed} is installed; package.json must pin an exact version`,
    ).toEqual([installed]);
  });
});
