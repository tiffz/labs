// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import {
  conflictPickAutoSyncFake,
  conflictPickDrive,
  conflictPickLayoutFake,
  conflictPickToken,
} from '../../shared/drive/test/conflictPickFakes';
import {
  advanceMinutes,
  conflictPickKit,
  describeConflictPicks,
  type ConflictPickApp,
} from '../../shared/drive/test/conflictPickSuite';
import { DriveHttpError } from '../../shared/drive/driveFetchErrors';
import { DRIVE_FOLDER_MIME, createInMemoryDriveFake } from '../../shared/drive/test/inMemoryDriveFake';
import LyreflyAccountMenu from '../components/LyreflyAccountMenu';
import { LyreflyDriveBackupProvider } from '../context/LyreflyDriveBackupContext';
import { lyreflyDb } from '../db/lyreflyDb';
import { createBlankComicProject, type ComicProject, type PageNode } from '../types';
import { resetLyreflyPackageFileBaselinesForTests } from './lyreflyPackageFileBaselines';
import { resetLyreflyPendingPackagePullsForTests } from './lyreflyPendingPackagePulls';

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

/** Project packages: each comic's own files on Drive, which carry its title as well. */
const packages = createInMemoryDriveFake();
vi.mock('../../shared/drive/driveFetch', () => ({
  DriveHttpError,
  driveListFiles: async (_t: string, q: string) => ({ files: packages.list(q) }),
  driveCreateFolder: async (_t: string, name: string, parent: string) => ({
    id: packages.addFile(name, parent, DRIVE_FOLDER_MIME).id,
  }),
  driveCreateJsonFile: async (_t: string, body: string, name: string, parents: string[]) => {
    const file = packages.addFile(name, parents[0]!, 'application/json', body);
    return { id: file.id, modifiedTime: file.modifiedTime, etag: packages.etagOf(file) };
  },
  drivePatchJsonMedia: async (_t: string, id: string, body: string, ifMatch: string | undefined) =>
    packages.patchContent(id, body, ifMatch),
  driveGetFileMetadata: async (_t: string, id: string) => packages.getMetadata(id),
  driveGetMedia: async (_t: string, id: string) => packages.getById(id).content,
}));

type Tables = Record<string, unknown[]>;
const ID = 'comic-1';

function onlyProject(data: Tables): ComicProject {
  return data.projects![0] as ComicProject;
}

const app: ConflictPickApp<Tables> = {
  ui: () => (
    <LyreflyDriveBackupProvider>
      <LyreflyAccountMenu />
    </LyreflyDriveBackupProvider>
  ),
  load: async (data) => {
    resetLyreflyPendingPackagePullsForTests();
    resetLyreflyPackageFileBaselinesForTests();
    for (const table of lyreflyDb.tables) {
      await table.clear();
      await table.bulkPut(data[table.name] ?? []);
    }
  },
  save: async () => {
    const out: Tables = {};
    for (const table of lyreflyDb.tables) out[table.name] = await table.toArray();
    return out;
  },
  base: (device): Tables => {
    if (device === 'B') return {};
    packages.reset();
    const at = '2026-11-01T00:00:00.000Z';
    const page: PageNode = {
      id: 'page-1',
      projectId: ID,
      displayName: 'Page 1',
      isSpread: false,
      activeRevisionId: null,
      revisionIds: [],
      createdAt: at,
      updatedAt: at,
    };
    return {
      projects: [{ ...createBlankComicProject(at), id: ID, title: 'Base', layoutOrder: [page.id], pageCount: 1 }],
      pageNodes: [page],
    };
  },
  edit: (data, by) => {
    const now = new Date().toISOString();
    return {
      ...data,
      projects: [{ ...onlyProject(data), title: `Comic ${by}`, updatedAt: now }],
      dirtySync: [
        { id: `project:${ID}`, kind: 'project', rowId: ID, projectId: ID, action: 'upsert', updatedAt: now },
      ],
    };
  },
  value: (data) => onlyProject(data).title,
  expected: { A: 'Comic A', B: 'Comic B', late: 'Comic late' },
};

describeConflictPicks('Lyrefly', app);

describe('Lyrefly: a rename here meets an older title with a newer clock', () => {
  const { on, conflicted, useSuiteClock } = conflictPickKit(app);
  useSuiteClock();

  /** Both devices hold the same comic; then this device renames it. */
  async function renamedHere() {
    const { a, b } = await conflicted('B');
    await on(a, async (s) => {
      await s.pull();
      await s.pick('remote');
    });
    await on(b, async (s) => {
      await s.pull();
      await s.push();
    });
    advanceMinutes(5);
    a.data = app.edit(a.data, 'late', true);
    return { a, b };
  }

  it('keeps a synced rename when the other device then edits only its notes', async () => {
    const { a, b } = await renamedHere();
    await on(a, async (s) => {
      await s.pull();
      await s.push();
    });
    advanceMinutes(5);
    await on(b, (s) => s.pull());
    // Any edit but a rename: a new clock, and the title B had.
    b.data = { ...app.edit(b.data, 'B', true), projects: [{ ...onlyProject(b.data), updatedAt: new Date().toISOString() }] };
    await on(b, async (s) => {
      await s.pull();
      await s.push();
    });
    advanceMinutes(5);
    await on(a, (s) => s.pull());
    expect(app.value(a.data)).toBe('Comic late');
    expect(app.value(b.data)).toBe('Comic late');
  });

  it('asks when the other device renames too, after this one pulled another change and sent nothing', async () => {
    const { a, b } = await renamedHere();
    // A holds an unsent rename; B then sends another change, and later its own rename.
    b.data = { ...app.edit(b.data, 'B', true), projects: [{ ...onlyProject(b.data), status: 'finished' }] };
    b.data.projects = [{ ...onlyProject(b.data), updatedAt: new Date().toISOString() }];
    const sync = async (s: Parameters<Parameters<typeof on>[1]>[0]) => {
      await s.pull();
      await s.push();
    };
    await on(b, sync);
    advanceMinutes(5);
    await on(a, (s) => s.pull());
    advanceMinutes(5);
    b.data = app.edit(b.data, 'A', true);
    await on(b, sync);
    advanceMinutes(5);
    await on(a, async (s) => {
      await s.pull();
      expect(s.asks()).toBe(true);
    });
  });

  it('keeps a rename whose package landed but whose progress.json did not', async () => {
    const { a, b } = await renamedHere();
    await on(a, async (s) => {
      await s.pull();
      conflictPickDrive.duringUpload = async () => {
        throw new Error('offline');
      };
      await expect((async () => s.push())()).rejects.toThrow('offline');
    });
    expect(a.data.dirtySync).toEqual([]);
    advanceMinutes(5);
    await on(b, async (s) => {
      await s.pull();
      await s.edit('B', true);
      await s.push();
    });
    advanceMinutes(5);
    await on(a, (s) => s.pull());
    expect(app.value(a.data)).toBe('Comic late');
  });
});
