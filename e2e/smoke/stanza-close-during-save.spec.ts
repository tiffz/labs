import { expect, test, type Page } from '../labsTest';
import { clickStanzaLibraryCard } from '../helpers/stanzaLibrary';
import {
  STANZA_E2E_DUAL_SOURCE_SONG_TITLE,
  STANZA_E2E_SECTION_BEATS_SONG_TITLE,
  STANZA_E2E_SOAK_SONG_TITLE,
  STANZA_E2E_STEM_SONG_TITLE,
} from '../../src/stanza/e2e/stanzaE2eBootstrap';
import { STANZA_DELAYED_SAVE_MS } from '../../src/stanza/utils/stanzaDelayedSave';

type SaveLock = Window & { __savesReleased?: boolean };

/**
 * An edit survives a reload that comes before its save lands.
 *
 * Saving rewrites the song's whole recording, about 700 ms for a 500 MB video. A held write lock
 * stands in for that file, so the save is always still waiting when the page goes away.
 */

/** Block every write to the library until the page unloads or `releaseSaves`. */
async function holdSaves(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const req = indexedDB.open('stanza-practice');
    const db: IDBDatabase = await new Promise((r) => {
      req.onsuccess = () => r(req.result);
    });
    const store = db.transaction('songs', 'readwrite').objectStore('songs');
    await new Promise<void>((locked) => {
      const hold = () => {
        if ((window as SaveLock).__savesReleased) return;
        store.count().onsuccess = () => {
          locked();
          hold();
        };
      };
      hold();
    });
  });
}

async function releaseSaves(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as SaveLock).__savesReleased = true;
  });
}

/** Pitch and drum patterns wait for a pause before they save. Make that wait never end. */
async function freezeSaveDelay(page: Page): Promise<void> {
  await page.evaluate((delay) => {
    const real = window.setTimeout.bind(window);
    window.setTimeout = ((
      run: TimerHandler,
      ms?: number,
      ...args: unknown[]
    ) =>
      ms === delay ? 0 : real(run, ms, ...args)) as typeof window.setTimeout;
  }, STANZA_DELAYED_SAVE_MS);
}

type SavedSong = {
  title: string;
  localAudioBlob?: Blob;
  localTransposeSemitones?: number;
  drumPatternBySegmentId?: Record<string, string>;
  metronomeSongCalibration?: { anchorMediaTime: number };
  stems?: { label: string; muted?: boolean; localBlob: Blob }[];
};
/** Run `pick` in the page over every stored song. */
async function readSongs<T>(
  page: Page,
  pick: (rows: SavedSong[]) => T
): Promise<T> {
  const rows = await page.evaluateHandle(async () => {
    const req = indexedDB.open('stanza-practice');
    const db: IDBDatabase = await new Promise((r) => {
      req.onsuccess = () => r(req.result);
    });
    const found: SavedSong[] = await new Promise((r) => {
      const all = db.transaction('songs').objectStore('songs').getAll();
      all.onsuccess = () => r(all.result);
    });
    db.close();
    return found;
  });
  return (await rows.evaluate(pick as (rows: unknown) => unknown)) as T;
}

const savedPitch = (page: Page) =>
  readSongs(page, (rows) => rows.map((s) => s.localTransposeSemitones ?? 0));

const savedBeatOnes = (page: Page) =>
  readSongs(page, (rows) =>
    rows.map((s) => s.metronomeSongCalibration?.anchorMediaTime)
  );

/** The stored layers: name, mute, and how much audio each still has. */
const savedLayers = (page: Page) =>
  readSongs(page, (rows) =>
    rows
      .flatMap((row) => row.stems ?? [])
      .map((s) => ({
        label: s.label,
        muted: s.muted === true,
        hasAudio: s.localBlob.size > 1000,
      }))
  );

const SEEDS = {
  stems: ['seedSongWithStems', STANZA_E2E_STEM_SONG_TITLE],
  soak: ['seedSongWithSoakPlayback', STANZA_E2E_SOAK_SONG_TITLE],
  drums: ['seedSongWithDrumsPlayback', 'E2E Drums Song'],
  dual: ['seedSongWithDualSources', STANZA_E2E_DUAL_SOURCE_SONG_TITLE],
  sections: ['seedSongWithSectionBeats', STANZA_E2E_SECTION_BEATS_SONG_TITLE],
} as const;

async function openSong(page: Page, song: keyof typeof SEEDS): Promise<void> {
  const [seed, title] = SEEDS[song];
  await page.addInitScript(() => localStorage.setItem('STANZA_E2E_HOOKS', '1'));
  await page.goto('/stanza/');
  await page.waitForFunction(() => window.__stanzaE2e != null);
  await page.evaluate((s) => window.__stanzaE2e![s](), seed);
  await clickStanzaLibraryCard(page, title);
}

/** Type a pattern in the drum editor and close it. */
async function typeDrumPattern(page: Page, pattern: string): Promise<void> {
  await page.getByRole('button', { name: /Edit pattern\.$/ }).click();
  await page
    .getByRole('dialog', { name: 'Drum pattern editor' })
    .getByRole('textbox')
    .fill(pattern);
  await page.getByRole('button', { name: 'Done' }).click();
}

const closeSong = (page: Page) =>
  page.getByRole('button', { name: /^Back to li/ }).click();

const REMOVE_UPLOAD = /Remove upload/i;

const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';

test.describe('Stanza keeps an edit when the page closes during its save', () => {
  test('Beat 1', async ({ page }) => {
    await openSong(page, 'soak');
    const lane = page.getByRole('slider', { name: 'Beat 1 position' });
    await expect(lane).toHaveAttribute('aria-valuenow', '0');
    await lane.focus();
    await holdSaves(page);
    await page.keyboard.press('Shift+ArrowRight');
    await page.reload();

    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
    await expect(lane).toHaveAttribute('aria-valuenow', '500');
  });

  test('muting a layer, with its audio intact', async ({ page }) => {
    await openSong(page, 'stems');
    const mute = page.getByRole('button', { name: 'Mute E2E stem A' });
    await expect(mute).toBeVisible();
    await holdSaves(page);
    await mute.click();
    await page.reload();

    await expect
      .poll(() => savedLayers(page))
      .toEqual([
        { label: 'E2E stem A', muted: true, hasAudio: true },
        { label: 'E2E stem B', muted: false, hasAudio: true },
      ]);
  });

  test('an undo', async ({ page }) => {
    await openSong(page, 'stems');
    await page.getByRole('button', { name: 'Mute E2E stem A' }).click();
    await expect(
      page.getByRole('button', { name: 'Unmute E2E stem A' })
    ).toBeVisible();
    await holdSaves(page);
    await page.keyboard.press(undoKey);
    await page.reload();
    await expect
      .poll(() =>
        savedLayers(page).then((layers) => layers.map((l) => l.muted))
      )
      .toEqual([false, false]);
  });

  test('removing a layer', async ({ page }) => {
    await openSong(page, 'stems');
    const remove = page.getByRole('button', {
      name: 'Remove layer E2E stem A',
    });
    await expect(remove).toBeVisible();
    await holdSaves(page);
    await remove.click();
    await page.reload();
    await expect
      .poll(() => savedLayers(page))
      .toEqual([{ label: 'E2E stem B', muted: false, hasAudio: true }]);
  });

  test('pitch, before its save has started', async ({ page }) => {
    await openSong(page, 'stems');
    const pitch = page.getByLabel('Semitones relative to the recording');
    await expect(pitch).toBeVisible();
    await freezeSaveDelay(page);
    await pitch.press('ArrowUp');
    await expect(pitch).toHaveValue(/1$/);
    expect(await savedPitch(page)).toEqual([0]);
    await page.reload();
    await expect.poll(() => savedPitch(page)).toEqual([1]);
  });

  test('pitch, when the song is closed right after', async ({ page }) => {
    await openSong(page, 'stems');
    const pitch = page.getByLabel('Semitones relative to the recording');
    await expect(pitch).toBeVisible();
    await freezeSaveDelay(page);
    await pitch.press('ArrowUp');
    await expect(pitch).toHaveValue(/1$/);
    expect(await savedPitch(page)).toEqual([0]);
    await closeSong(page);
    // Closing the song saves it: the wait it replaced never ends here.
    await expect.poll(() => savedPitch(page)).toEqual([1]);
  });
});

test.describe('Stanza edits while another save lands', () => {
  test('a typed drum pattern stays when a mix change saves first', async ({
    page,
  }) => {
    await openSong(page, 'drums');
    const edit = page.getByRole('button', { name: /Edit pattern\.$/ });
    const typed = page
      .getByRole('dialog', { name: 'Drum pattern editor' })
      .getByRole('textbox');
    const done = page.getByRole('button', { name: 'Done' });
    await expect(edit).toBeVisible();
    await freezeSaveDelay(page);
    await edit.click();
    await typed.fill('D-T-D-T-D-T-D-T-');
    await done.click();
    await page.getByRole('button', { name: 'Mute drums' }).click();
    await expect(
      page.getByRole('button', { name: 'Unmute drums' })
    ).toBeVisible();
    await edit.click();
    await expect(typed).toHaveValue('D-T-D-T-D-T-D-T-');
  });

  test('undo never reaches a song that was closed mid-save', async ({
    page,
  }) => {
    await openSong(page, 'stems');
    await page.evaluate(() => window.__stanzaE2e!.seedSongWithSoakPlayback());
    const mute = page.getByRole('button', { name: 'Mute E2E stem A' });
    await expect(mute).toBeVisible();
    await holdSaves(page);
    await mute.click();
    await closeSong(page);
    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
    const lane = page.getByRole('slider', { name: 'Beat 1 position' });
    await expect(lane).toHaveAttribute('aria-valuenow', '0');
    await releaseSaves(page);
    const stemsMuted = () =>
      savedLayers(page).then((layers) => layers.map((l) => l.muted));
    await expect.poll(stemsMuted).toEqual([true, false]);

    await page.keyboard.press(undoKey);
    // Writes land in order, so once this one is stored, a wrong undo would be too.
    await lane.press('ArrowRight');
    await expect.poll(() => savedBeatOnes(page)).toContain(0.01);
    expect(await stemsMuted()).toEqual([true, false]);
  });

  test('a pitch and drum pattern still saving show when the song is reopened', async ({
    page,
  }) => {
    await openSong(page, 'drums');
    const pitch = page.getByLabel('Semitones relative to the recording');
    await expect(pitch).toBeVisible();
    await holdSaves(page);
    await pitch.press('ArrowUp');
    await expect(pitch).toHaveValue(/1$/);
    await typeDrumPattern(page, 'D-T-D-T-D-T-D-T-');
    await closeSong(page);
    await clickStanzaLibraryCard(page, SEEDS.drums[1]);

    await expect(pitch).toHaveValue(/1$/);
    await page.getByRole('button', { name: /Edit pattern\.$/ }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'Drum pattern editor' })
        .getByRole('textbox')
    ).toHaveValue('D-T-D-T-D-T-D-T-');
  });

  test('a second section keeps the pattern the first is still saving', async ({
    page,
  }) => {
    await openSong(page, 'sections');
    const section = (name: string) =>
      page.locator(`button[aria-label^="Section ${name}"]`).first();
    await section('Verse').click();
    const perSection = page
      .getByRole('radiogroup', { name: 'Practice settings apply to' })
      .getByRole('radio')
      .last();
    await perSection.click();
    await expect(perSection).toHaveAttribute('aria-checked', 'true');
    await holdSaves(page);
    await typeDrumPattern(page, 'D-T-D-T-D-T-D-T-');
    await section('Chorus').click();
    await typeDrumPattern(page, 'T-T-T-T-T-T-T-T-');
    await releaseSaves(page);
    await expect
      .poll(() =>
        readSongs(page, (rows) => rows.map((s) => s.drumPatternBySegmentId))
      )
      .toEqual([
        {
          'stanzaSeg:e2e_verse:e2e_chorus': 'D-T-D-T-D-T-D-T-',
          'stanzaSeg:e2e_chorus:e2e_outro': 'T-T-T-T-T-T-T-T-',
        },
      ]);
  });

  test('an edit from before the song was reopened adds no undo step', async ({
    page,
  }) => {
    await openSong(page, 'stems');
    const mute = page.getByRole('button', { name: 'Mute E2E stem A' });
    await expect(mute).toBeVisible();
    await holdSaves(page);
    await mute.click();
    await closeSong(page);
    await clickStanzaLibraryCard(page, STANZA_E2E_STEM_SONG_TITLE);
    await expect(mute).toBeVisible();
    await releaseSaves(page);
    await expect(
      page.getByRole('button', { name: 'Unmute E2E stem A' })
    ).toBeVisible();

    await page.keyboard.press(undoKey);
    // Writes land in order, so once this one is stored, a wrong undo would be too.
    await page
      .getByLabel('Semitones relative to the recording')
      .press('ArrowUp');
    await expect.poll(() => savedPitch(page)).toEqual([1]);
    expect((await savedLayers(page)).map((l) => l.muted)).toEqual([
      true,
      false,
    ]);
  });

  test('undo never reaches a removed upload in a song closed mid-save', async ({
    page,
  }) => {
    await openSong(page, 'dual');
    await page.evaluate(() => window.__stanzaE2e!.seedSongWithSoakPlayback());
    const uploads = () =>
      readSongs(page, (rows) =>
        rows.filter((s) => s.localAudioBlob).map((s) => s.title)
      );
    await page.getByRole('button', { name: REMOVE_UPLOAD }).click();
    await holdSaves(page);
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await closeSong(page);
    await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
    const lane = page.getByRole('slider', { name: 'Beat 1 position' });
    await expect(lane).toHaveAttribute('aria-valuenow', '0');
    await releaseSaves(page);
    await expect.poll(uploads).toEqual([STANZA_E2E_SOAK_SONG_TITLE]);

    await page.keyboard.press(undoKey);
    // Writes land in order, so once this one is stored, a wrong undo would be too.
    await lane.press('ArrowRight');
    await expect.poll(() => savedBeatOnes(page)).toContain(0.01);
    expect(await uploads()).toEqual([STANZA_E2E_SOAK_SONG_TITLE]);
  });
});

test('Stanza says so when a synced change replaces an edit that never saved', async ({
  page,
}) => {
  await openSong(page, 'soak');
  const lane = page.getByRole('slider', { name: 'Beat 1 position' });
  await expect(lane).toHaveAttribute('aria-valuenow', '0');
  await lane.focus();
  await holdSaves(page);
  await page.keyboard.press('Shift+ArrowRight');
  // Leave Stanza, then store another device's Beat 1 as a sync would.
  await page.goto('/ui/');
  await page.evaluate(async () => {
    const req = indexedDB.open('stanza-practice');
    const db: IDBDatabase = await new Promise((r) => {
      req.onsuccess = () => r(req.result);
    });
    const tx = db.transaction('songs', 'readwrite');
    const store = tx.objectStore('songs');
    const all = store.getAll();
    all.onsuccess = () => {
      for (const row of all.result) {
        row.metronomeSongCalibration.anchorMediaTime = 0.25;
        row.updatedAt = Date.now() + 1000;
        store.put(row);
      }
    };
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
  });
  await page.goto('/stanza/');
  const notice = page.getByRole('status').filter({
    hasText: `A newer version of ${STANZA_E2E_SOAK_SONG_TITLE} replaced your unsaved tempo or Beat 1 change`,
  });
  await expect(notice).toBeVisible();
  expect(await savedBeatOnes(page)).toEqual([0.25]);

  await page.reload();
  await clickStanzaLibraryCard(page, STANZA_E2E_SOAK_SONG_TITLE);
  await expect(lane).toHaveAttribute('aria-valuenow', '250');
  await expect(notice).toHaveCount(0);
});
