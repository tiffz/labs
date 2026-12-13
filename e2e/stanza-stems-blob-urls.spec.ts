import { test, expect } from './labsTest';

import { clickStanzaLibraryCard } from './helpers/stanzaLibrary';

const STANZA_E2E_STEM_SONG_TITLE = 'E2E Stems Song';

test.describe('Stanza stems blob URLs', () => {
  test('no failed blob: loads after seed + play (local + stems)', async ({
    page,
  }) => {
    const blobFailures: string[] = [];
    page.on('requestfailed', (req) => {
      const u = req.url();
      if (u.startsWith('blob:'))
        blobFailures.push(`${u} ${req.failure()?.errorText ?? ''}`);
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('STANZA_E2E_HOOKS', '1');
      // Media elements load blob: URLs outside the network log Playwright sees, so a revoked or
      // broken one shows up here as an `error` event, not only as a failed request.
      const w = window as Window & {
        __stanzaStemsPlayed?: boolean;
        __stanzaMediaErrors?: string[];
      };
      w.__stanzaStemsPlayed = false;
      w.__stanzaMediaErrors = [];
      document.addEventListener(
        'playing',
        (e) => {
          if ((e.target as Element).matches?.('audio.stanza-local-audio'))
            w.__stanzaStemsPlayed = true;
        },
        true
      );
      document.addEventListener(
        'error',
        (e) => {
          const el = e.target as HTMLMediaElement;
          if (el instanceof HTMLMediaElement) {
            w.__stanzaMediaErrors!.push(
              `${el.className || el.tagName} code ${el.error?.code ?? '?'}`
            );
          }
        },
        true
      );
    });

    await page.goto('/stanza/');

    await expect
      .poll(
        async () =>
          await page.evaluate(
            () =>
              typeof window !== 'undefined' &&
              (window as Window & { __stanzaE2e?: unknown }).__stanzaE2e != null
          ),
        { timeout: 20_000 }
      )
      .toBe(true);

    await page.evaluate(async () => {
      const w = window as Window & {
        __stanzaE2e?: { seedSongWithStems: () => Promise<string> };
      };
      await w.__stanzaE2e!.seedSongWithStems();
    });

    await clickStanzaLibraryCard(page, STANZA_E2E_STEM_SONG_TITLE);

    const mainAudio = page.locator('audio.stanza-local-audio');
    await expect(mainAudio).toBeAttached({ timeout: 15_000 });
    await expect(mainAudio).toHaveAttribute('src', /^blob:/);

    await page.locator('button.stanza-play-btn').click();
    // Wait for the main audio's `playing` event rather than polling for "playing now": the first
    // poll can come after a short clip has already ended.
    const played = await page
      .waitForFunction(
        () =>
          (window as Window & { __stanzaStemsPlayed?: boolean })
            .__stanzaStemsPlayed === true,
        undefined,
        { timeout: 8000 }
      )
      .then(
        () => true,
        () => false
      );

    // Load failures first, whether or not it played: they are what this spec exists to catch, and
    // the likeliest reason it would not play.
    const mediaErrors = await page.evaluate(
      () =>
        (window as Window & { __stanzaMediaErrors?: string[] })
          .__stanzaMediaErrors ?? []
    );
    expect(
      blobFailures,
      `blob request failures: ${blobFailures.join('; ')}`
    ).toEqual([]);
    expect(mediaErrors, `media errors: ${mediaErrors.join('; ')}`).toEqual([]);
    expect(played, 'main audio never fired `playing`').toBe(true);
  });
});
