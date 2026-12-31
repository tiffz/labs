// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import {
  conflictPickAutoSyncFake,
  conflictPickLayoutFake,
  conflictPickToken,
} from '../../shared/drive/test/conflictPickFakes';
import { conflictPickKit, type ConflictPickApp } from '../../shared/drive/test/conflictPickSuite';
import { LabsUndoProvider } from '../../shared/undo/LabsUndoContext';
import StanzaAccountMenu from '../components/StanzaAccountMenu';
import { stanzaDb, type StanzaSong } from '../db/stanzaDb';

vi.mock('../../shared/drive/labsDrivePortfolioLayout', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/drive/labsDrivePortfolioLayout')>()),
  ...conflictPickLayoutFake,
}));
vi.mock('../../shared/drive/useLabsDrivePortfolioAutoSync', () => conflictPickAutoSyncFake);
vi.mock('../../shared/google/labsGoogleDriveAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/google/labsGoogleDriveAccess')>()),
  ensureLabsGoogleAccessTokenForDrive: conflictPickToken,
  ensureLabsGoogleAccessTokenForDriveImport: conflictPickToken,
}));
vi.mock('./stanzaDriveMainMediaSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./stanzaDriveMainMediaSync')>()),
  syncStanzaLibraryMainMediaToDrive: async () => {},
  hydrateStanzaLibraryMainMediaFromDrive: async () => 0,
}));
vi.mock('./stanzaDriveStemSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./stanzaDriveStemSync')>()),
  syncStanzaLibraryStemsToDrive: async () => {},
  hydrateStanzaLibraryStemsFromDrive: async () => 0,
}));
vi.mock('./stanzaPracticeOverlaySync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./stanzaPracticeOverlaySync')>()),
  resolveEncoreAppFolderId: async () => null,
}));

const app: ConflictPickApp<StanzaSong[]> = {
  ui: () => (
    <LabsUndoProvider>
      <StanzaAccountMenu />
    </LabsUndoProvider>
  ),
  load: async (rows) => {
    await stanzaDb.songs.clear();
    await stanzaDb.songs.bulkPut(rows);
  },
  save: () => stanzaDb.songs.toArray(),
  base: () => [
    { id: 'song-1', ytId: 'yt-1', title: 'Base', markers: [], stats: {}, updatedAt: Date.UTC(2026, 10, 1) },
  ],
  // Skipped sections: the newer copy's list replaces the older one, and Stanza asks when it is shorter.
  edit: (rows, by, newest) =>
    rows.map((r) => ({
      ...r,
      skippedBySegmentId: newest ? { [`${by}-1`]: true } : { [`${by}-1`]: true, [`${by}-2`]: true },
      updatedAt: Date.now(),
    })),
  value: (rows) => Object.keys(rows[0]!.skippedBySegmentId ?? {})[0] ?? '',
  expected: { A: 'A-1', B: 'B-1', late: 'late-1' },
};

/**
 * Not the shared suite yet: Stanza merges with its own code, which does not carry a pick to the other
 * device. This holds what works: on the device where the person picks, the pick stands.
 */
describe('Stanza: a pick in the review dialog', () => {
  const { on, conflicted, useSuiteClock } = conflictPickKit(app);
  useSuiteClock();

  for (const newer of ['A', 'B'] as const) {
    it.each([
      ['local', 'A'],
      ['remote', 'B'],
    ] as const)(`takes the picked copy when ${newer} is newer (%s)`, async (side, winner) => {
      const { a } = await conflicted(newer);
      await on(a, async (s) => {
        await s.pull();
        expect(s.asks()).toBe(true);
        await s.pick(side);
        expect(s.asks()).toBe(false);
      });
      expect(app.value(a.data)).toBe(app.expected[winner]);
    });
  }
});
