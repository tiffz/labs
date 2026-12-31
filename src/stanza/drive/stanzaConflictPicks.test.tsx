// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import {
  conflictPickAutoSyncFake,
  conflictPickDrive,
  conflictPickLayoutFake,
  conflictPickToken,
} from '../../shared/drive/test/conflictPickFakes';
import { advanceMinutes, conflictPickKit, type ConflictPickApp } from '../../shared/drive/test/conflictPickSuite';
import { LabsUndoProvider } from '../../shared/undo/LabsUndoContext';
import StanzaAccountMenu from '../components/StanzaAccountMenu';
import { stanzaDb, type StanzaSong } from '../db/stanzaDb';
import { recordStanzaSongRemoved, restoreStanzaSong } from './stanzaDriveTombstones';

/** The copy of practice settings that Stanza leaves in Encore's folder, when there is one. */
const practiceOverlay = vi.hoisted(() => ({ folder: null as string | null, saved: null as unknown }));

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
  resolveEncoreAppFolderId: async () => practiceOverlay.folder,
  readStanzaPracticeOverlayFromDrive: async () => structuredClone(practiceOverlay.saved),
  writeStanzaPracticeOverlayToDrive: async (_token: string, _folder: string, overlay: unknown) => {
    practiceOverlay.saved = overlay;
  },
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
 * Not the shared suite yet: Stanza has its own hook, which does not ask again when a song changed while
 * the dialog was open. This holds what works: the pick stands on both devices.
 */
describe('Stanza: a pick in the review dialog', () => {
  const { on, conflicted, useSuiteClock } = conflictPickKit(app);
  useSuiteClock();

  for (const newer of ['A', 'B'] as const) {
    it.each([
      ['local', 'A'],
      ['remote', 'B'],
    ] as const)(`takes the picked copy when ${newer} is newer (%s)`, async (side, winner) => {
      const { a, b } = await conflicted(newer);
      await on(a, async (s) => {
        await s.pull();
        expect(s.asks()).toBe(true);
        await s.pick(side);
        expect(s.asks()).toBe(false);
      });
      for (const device of [b, a]) {
        advanceMinutes(5);
        await on(device, async (s) => {
          await s.pull();
          expect(s.asks()).toBe(false);
          await s.push();
        });
        expect(app.value(device.data)).toBe(app.expected[winner]);
      }
    });
  }
});

describe('Stanza: two devices, one Drive', () => {
  const { on, useSuiteClock } = conflictPickKit(app);
  useSuiteClock();
  const base = app.base('A')[0]!;
  const sync = (device: Parameters<typeof on>[0]) => {
    advanceMinutes(5);
    return on(device, async (s) => {
      await s.pull();
      await s.push();
    });
  };

  it.each<[string, Partial<StanzaSong>]>([
    ['a video', {}],
    ['a Drive recording', { ytId: null, driveSourceFileId: 'file' }],
    ['an upload', { ytId: null, localMediaFingerprint: '1:1', markers: [{ id: 'm', time: 3, label: 'Verse' }] }],
  ])('rests after one of them removes %s that the other keeps', async (_kind, patch) => {
    const row: StanzaSong = { ...base, ...patch };
    const rows = [row, { ...base, id: 'other', ytId: 'other' }];
    const [a, b] = [0, 1].map(() => ({ data: rows, storage: {} as Record<string, string> })) as [
      { data: StanzaSong[]; storage: Record<string, string> },
      { data: StanzaSong[]; storage: Record<string, string> },
    ];
    for (const device of [a, b, a, b]) await sync(device);
    await on(a, async (s) => {
      await s.pull();
      await stanzaDb.songs.delete(row.id);
      recordStanzaSongRemoved(row);
      await s.push();
    });
    await sync(b);
    const { version } = conflictPickDrive;
    for (const device of [a, b, a, b, a, b, a]) await sync(device);
    expect(conflictPickDrive.version).toBe(version);
    expect([a.data.length, b.data.length]).toEqual([1, 2]);

    // The device that kept it still sends its own edits.
    b.data = b.data.map((r) => (r.id === 'other' ? { ...r, title: 'Renamed', updatedAt: Date.now() } : r));
    await sync(b);
    await sync(a);
    expect(a.data.map((r) => r.title)).toEqual(['Renamed']);
  });

  it('sends a song back when its removal here is undone after another device removed it too', async () => {
    const [a, b] = [{}, {}].map((storage) => ({ data: [base], storage: storage as Record<string, string> })) as [
      Parameters<typeof on>[0],
      Parameters<typeof on>[0],
    ];
    for (const device of [a, b, a, b]) await sync(device);
    await on(b, async () => recordStanzaSongRemoved(base));
    advanceMinutes(1);
    await on(a, async (s) => {
      await s.pull();
      await stanzaDb.songs.delete(base.id);
      recordStanzaSongRemoved(base);
      await s.push();
    });
    advanceMinutes(1);
    await on(b, async () => void restoreStanzaSong(base));
    for (const device of [b, a]) await sync(device);
    expect([a.data.length, b.data.length]).toEqual([1, 1]);
  });

  it('keeps a volume set here when the other device renames the song, with an Encore folder on Drive', async () => {
    const a = { data: [{ ...base, primaryGain: 0.5 }], storage: {} as Record<string, string> };
    const b = structuredClone(a);
    practiceOverlay.folder = 'encore';
    try {
      for (const device of [a, b, a, b]) await sync(device);
      b.data = b.data.map((r) => ({ ...r, primaryGain: 0.8, updatedAt: Date.now() }));
      advanceMinutes(1);
      a.data = a.data.map((r) => ({ ...r, title: 'Renamed', updatedAt: Date.now() }));
      for (const device of [a, b, a]) await sync(device);
    } finally {
      Object.assign(practiceOverlay, { folder: null, saved: null });
    }
    for (const device of [a, b]) expect(device.data[0]).toMatchObject({ title: 'Renamed', primaryGain: 0.8 });
  });

  it('keeps a mute set back on one device when an old tab on the other pulled the mute first', async () => {
    const a = { data: [{ ...base, primaryMuted: false }], storage: {} as Record<string, string> };
    const b = structuredClone(a);
    const mute = (primaryMuted: boolean) => {
      advanceMinutes(1);
      a.data = a.data.map((r) => ({ ...r, primaryMuted, updatedAt: Date.now() }));
      return sync(a);
    };
    for (const device of [a, b, a, b]) await sync(device);
    await mute(true);
    const baseBefore = b.storage.labs_drive_row_base_v1_Stanza!;
    advanceMinutes(1);
    await on(b, (s) => s.pull());
    b.storage.labs_drive_row_base_v1_Stanza = baseBefore; // An old build does not know it.
    await mute(false);
    for (const device of [b, a, b]) await sync(device);
    expect([a, b].map((d) => d.data[0]!.primaryMuted)).toEqual([false, false]);
  });
});
