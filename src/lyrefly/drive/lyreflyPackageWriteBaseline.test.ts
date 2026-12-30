// @vitest-environment jsdom
/**
 * A device writes a Lyrefly package file only over the Drive version it already merged
 * (red-team #26). Before this, every push rebuilt the whole package from the local database and
 * wrote it with no precondition, so a device that had not pulled replaced pages, layout and script
 * another device had saved in the meantime.
 *
 * Runs against an in-memory Drive that moves `modifiedTime` and the etag on every save and
 * enforces If-Match, so "the other device saved" is a real version change, not a mock's say-so.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DriveHttpError } from '../../shared/drive/driveFetchErrors';
import { LabsDriveRemoteChangedError, runLabsDriveWriteWithReconcile } from '../../shared/drive/labsDriveWriteBaseline';
import { lyreflyDb } from '../db/lyreflyDb';
import { createPageNode, deletePageNode, saveLyreflyProject } from '../db/lyreflyProjectMutations';
import { createBlankComicProject, createBlankScriptDocument, type ComicProject, type VisualDevAsset } from '../types';

import {
  createInMemoryDriveFake,
  DRIVE_FOLDER_MIME,
  type InMemoryDriveFile,
} from '../../shared/drive/test/inMemoryDriveFake';

const FOLDER = DRIVE_FOLDER_MIME;

const fake = vi.hoisted(() => ({
  drive: null as unknown,
}));

function drive(): ReturnType<typeof createInMemoryDriveFake> {
  if (!fake.drive) fake.drive = createInMemoryDriveFake({ idPrefix: 'f' });
  return fake.drive as ReturnType<typeof createInMemoryDriveFake>;
}

function files(): Map<string, InMemoryDriveFile> {
  return drive().files;
}

function tick(): string {
  return drive().tick();
}

function addFile(
  name: string,
  parentId: string,
  mimeType: string,
  content = '',
  size = content.length,
): InMemoryDriveFile {
  return drive().addFile(name, parentId, mimeType, content, size);
}

function saveContent(file: InMemoryDriveFile, content: string): void {
  drive().saveContent(file, content);
}

vi.mock('../../shared/drive/driveFetch', () => ({
  driveListFiles: vi.fn(async (_t: string, q: string) => ({
    files: drive()
      .list(q)
      .map((f) => ({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        parents: f.parents,
        modifiedTime: f.modifiedTime,
      })),
  })),
  driveCreateFolder: vi.fn(async (_t: string, name: string, parentId: string) => ({
    id: addFile(name, parentId, FOLDER).id,
  })),
  driveCreateJsonFile: vi.fn(async (_t: string, body: string, name: string, parents: string[]) => {
    const file = addFile(name, parents[0]!, 'application/json', body);
    return { id: file.id, modifiedTime: file.modifiedTime, etag: drive().etagOf(file) };
  }),
  drivePatchJsonMedia: vi.fn(
    async (_t: string, id: string, body: string, ifMatch: string | undefined) =>
      drive().patchContent(id, body, ifMatch),
  ),
  driveGetFileMetadata: vi.fn(async (_t: string, id: string) => drive().getMetadata(id)),
  driveGetMedia: vi.fn(async (_t: string, id: string) => drive().getById(id).content),
  driveGetMediaArrayBuffer: vi.fn(async () => new ArrayBuffer(4)),
  driveUploadFileResumable: vi.fn(async (_t: string, file: File, parents: string[], name: string) => ({
    id: addFile(name, parents[0]!, file.type, '', file.size).id,
  })),
}));

import { drivePatchJsonMedia } from '../../shared/drive/driveFetch';
import { readLyreflyLocalPayload } from './lyreflyLocalData';
import {
  readLyreflyPackageFileBaseline,
  resetLyreflyPackageFileBaselinesForTests,
} from './lyreflyPackageFileBaselines';
import {
  isLyreflyPackagePullPending,
  markLyreflyPackagePullPending,
  resetLyreflyPendingPackagePullsForTests,
} from './lyreflyPendingPackagePulls';
import { downloadMissingLyreflyProjectSidecars, uploadLyreflyProjectSidecars } from './lyreflyProjectPackageDriveSync';
import { projectPackageFromFiles, projectPackageToFiles, type LyreflyProjectPackageFiles } from './projectPackage';

const patchMock = drivePatchJsonMedia as unknown as ReturnType<typeof vi.fn>;
const APP_FOLDER = 'app-folder';
const noop = () => undefined;

function childNamed(parentId: string, name: string): InMemoryDriveFile | undefined {
  return [...files().values()].find((f) => f.parents.includes(parentId) && f.name === name);
}

function projectFolder(projectId: string): InMemoryDriveFile {
  const projects = childNamed(APP_FOLDER, 'projects');
  const folder = projects && childNamed(projects.id, projectId);
  if (!folder) throw new Error(`project ${projectId} has no folder on the fake Drive`);
  return folder;
}

/** Every text file of the package on Drive, by package-relative path. */
function remotePackageFiles(projectId: string): Map<string, InMemoryDriveFile> {
  const out = new Map<string, InMemoryDriveFile>();
  const walk = (folderId: string, prefix: string) => {
    for (const f of files().values()) {
      if (!f.parents.includes(folderId)) continue;
      if (f.mimeType === FOLDER) walk(f.id, `${prefix}${f.name}/`);
      else if (f.mimeType === 'application/json') out.set(`${prefix}${f.name}`, f);
    }
  };
  walk(projectFolder(projectId).id, '');
  return out;
}

function remoteLayout(projectId: string): string[] {
  const layout = remotePackageFiles(projectId).get('layout.json');
  if (!layout) throw new Error('no layout.json on Drive');
  const files: LyreflyProjectPackageFiles = { 'project.json': remotePackageFiles(projectId).get('project.json')!.content };
  files['layout.json'] = layout.content;
  return projectPackageFromFiles(files).layoutOrder;
}

/** Another device saves: read the package off Drive, change it, write every file back. */
function anotherDeviceAddsPage(projectId: string, displayName: string): string {
  const remote = remotePackageFiles(projectId);
  const pkgFiles: LyreflyProjectPackageFiles = {};
  for (const [path, f] of remote) pkgFiles[path] = f.content;
  const pkg = projectPackageFromFiles(pkgFiles);
  const template = [...pkg.pageNodes.values()][0]!.node;
  const nodeId = crypto.randomUUID();
  pkg.pageNodes.set(nodeId, {
    node: { ...template, id: nodeId, displayName, updatedAt: tick() },
    revisions: [],
  });
  pkg.layoutOrder = [...pkg.layoutOrder, nodeId];
  pkg.project = { ...pkg.project, layoutOrder: pkg.layoutOrder, updatedAt: tick() };
  const folderId = projectFolder(projectId).id;
  for (const [path, content] of Object.entries(projectPackageToFiles(pkg))) {
    const existing = remote.get(path);
    if (existing) {
      if (existing.content !== content) saveContent(existing, content);
      continue;
    }
    const segments = path.split('/');
    const name = segments.pop()!;
    let parent = folderId;
    for (const segment of segments) parent = (childNamed(parent, segment) ?? addFile(segment, parent, FOLDER)).id;
    addFile(name, parent, 'application/json', content);
  }
  return nodeId;
}

/** A fresh device: no recorded versions, no pending pulls, no backfill yet. */
function resetDeviceState(): void {
  window.localStorage.clear();
  resetLyreflyPackageFileBaselinesForTests();
  resetLyreflyPendingPackagePullsForTests();
}

/**
 * A device that synced before versions were recorded: it holds and has merged its comics (the
 * pending-pull backfill ran long ago), but has no record of which Drive version each file was.
 */
function forgetRecordedVersions(): void {
  window.localStorage.removeItem('labs_lyrefly_package_file_baselines_v1');
  resetLyreflyPackageFileBaselinesForTests();
}

async function localPageIds(projectId: string): Promise<string[]> {
  return (await lyreflyDb.pageNodes.where('projectId').equals(projectId).toArray()).map((n) => n.id);
}

async function clearAllLyreflyTables(): Promise<void> {
  await Promise.all(lyreflyDb.tables.map((table) => table.clear()));
}

async function projectWithOnePage(): Promise<ComicProject> {
  const project = createBlankComicProject();
  await saveLyreflyProject(project);
  await createPageNode(project, 'Page 1');
  return (await lyreflyDb.projects.get(project.id))!;
}

async function pushOnce(options?: { intentionalReplace: boolean }): Promise<void> {
  await uploadLyreflyProjectSidecars('token', APP_FOLDER, { projects: [] }, noop, options);
}

/** The portfolio write path: write; if Drive moved, pull and merge, then write once more. */
async function pushThroughWritePath(): Promise<void> {
  await runLabsDriveWriteWithReconcile({
    appFolderName: 'Lyrefly',
    writeOnce: () => pushOnce(),
    reconcile: async () => {
      await downloadMissingLyreflyProjectSidecars('token', await readLyreflyLocalPayload(), noop);
      return true;
    },
  });
}

async function addLocalPage(projectId: string, displayName: string): Promise<string> {
  const project = (await lyreflyDb.projects.get(projectId))!;
  return (await createPageNode(project, displayName)).id;
}

beforeEach(async () => {
  resetDeviceState();
  await clearAllLyreflyTables();
  drive().reset();
  vi.clearAllMocks();
});

describe('Lyrefly package writes: only over the version this device merged', () => {
  it('refuses to overwrite a package another device saved since this device merged it', async () => {
    const project = await projectWithOnePage();
    await pushOnce();
    const theirs = anotherDeviceAddsPage(project.id, 'From the other device');
    await addLocalPage(project.id, 'From this device');
    patchMock.mockClear();

    await expect(pushOnce()).rejects.toBeInstanceOf(LabsDriveRemoteChangedError);

    expect(patchMock).not.toHaveBeenCalled();
    expect(remoteLayout(project.id)).toContain(theirs);
    // The pull that follows must fetch this package even though its gallery clock looks current.
    expect(isLyreflyPackagePullPending(project.id)).toBe(true);
  });

  it('refuses a package the gallery reported changed, on a device with no recorded versions', async () => {
    const project = await projectWithOnePage();
    await pushOnce();
    forgetRecordedVersions();
    const theirs = anotherDeviceAddsPage(project.id, 'From the other device');
    // What the gallery merge records when the remote summary is newer.
    markLyreflyPackagePullPending(project.id);
    const mine = await addLocalPage(project.id, 'From this device');
    patchMock.mockClear();

    await expect(pushOnce()).rejects.toBeInstanceOf(LabsDriveRemoteChangedError);
    expect(patchMock).not.toHaveBeenCalled();

    await pushThroughWritePath();
    expect(remoteLayout(project.id)).toEqual(expect.arrayContaining([theirs, mine]));
  });

  it('refuses a comic the gallery listed that this device has not downloaded', async () => {
    // A stub: the row exists from the gallery, with no folder id until its package downloads.
    const project = await projectWithOnePage();
    await pushOnce();
    resetDeviceState();
    await lyreflyDb.projects.update(project.id, { projectFolderId: undefined });
    patchMock.mockClear();

    await expect(pushOnce()).rejects.toBeInstanceOf(LabsDriveRemoteChangedError);
    expect(patchMock).not.toHaveBeenCalled();
    expect(isLyreflyPackagePullPending(project.id)).toBe(true);
  });

  it('a device from before recorded versions keeps the page it deleted deleted', async () => {
    // Pulling to merge first would union Drive back in and restore the page.
    const project = await projectWithOnePage();
    const second = await addLocalPage(project.id, 'Page 2');
    await pushOnce();
    await downloadMissingLyreflyProjectSidecars('token', await readLyreflyLocalPayload(), noop);
    forgetRecordedVersions();
    const node = (await lyreflyDb.pageNodes.get(second))!;
    await deletePageNode((await lyreflyDb.projects.get(project.id))!, node);
    patchMock.mockClear();

    await pushThroughWritePath();

    expect(remoteLayout(project.id)).not.toContain(second);
    expect(await localPageIds(project.id)).not.toContain(second);
    expect(patchMock).toHaveBeenCalled();
    for (const call of patchMock.mock.calls) expect(call[3]).toMatch(/^"f\d+-v\d+"$/);
  });

  it('two comics saved elsewhere are both merged by one pull', async () => {
    const first = await projectWithOnePage();
    const second = await projectWithOnePage();
    await pushOnce();
    // A device that has synced before: the one-time pending-pull backfill has already run, so
    // only a refused write can mark a comic for the reconcile pull.
    await downloadMissingLyreflyProjectSidecars('token', await readLyreflyLocalPayload(), noop);
    const theirs = [anotherDeviceAddsPage(first.id, 'Theirs 1'), anotherDeviceAddsPage(second.id, 'Theirs 2')];
    const mine = [await addLocalPage(first.id, 'Mine 1'), await addLocalPage(second.id, 'Mine 2')];

    await pushThroughWritePath();

    expect(remoteLayout(first.id)).toEqual(expect.arrayContaining([theirs[0], mine[0]]));
    expect(remoteLayout(second.id)).toEqual(expect.arrayContaining([theirs[1], mine[1]]));
  });

  it('a file replaced on Drive under the same name counts as moved', async () => {
    const project = await projectWithOnePage();
    await pushOnce();
    const recorded = remotePackageFiles(project.id).get('layout.json')!;
    // Another device trashed the file and wrote a new one, at the very same instant.
    recorded.trashed = true;
    const replacement = addFile('layout.json', recorded.parents[0]!, 'application/json', recorded.content);
    replacement.modifiedTime = recorded.modifiedTime;
    await addLocalPage(project.id, 'From this device');
    patchMock.mockClear();

    await expect(pushOnce()).rejects.toBeInstanceOf(LabsDriveRemoteChangedError);
    expect(patchMock).not.toHaveBeenCalled();
  });

  it('a device whose storage is blocked can still pull, merge and write', async () => {
    const project = await projectWithOnePage();
    await pushOnce();
    const theirs = anotherDeviceAddsPage(project.id, 'From the other device');
    const mine = await addLocalPage(project.id, 'From this device');
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError');
    });
    try {
      await pushThroughWritePath();
    } finally {
      blocked.mockRestore();
    }
    expect(remoteLayout(project.id)).toEqual(expect.arrayContaining([theirs, mine]));
  });

  it('pulls, merges and then writes, so both devices keep their pages', async () => {
    const project = await projectWithOnePage();
    await pushOnce();
    const theirs = anotherDeviceAddsPage(project.id, 'From the other device');
    const mine = await addLocalPage(project.id, 'From this device');

    await pushThroughWritePath();

    const layout = remoteLayout(project.id);
    expect(layout).toContain(theirs);
    expect(layout).toContain(mine);
    expect(remotePackageFiles(project.id).get(`pages/${theirs}/node.json`)?.content).toContain('From the other device');
    expect(isLyreflyPackagePullPending(project.id)).toBe(false);
  });

  it('writes over its own last save without pulling, pinned with If-Match', async () => {
    const project = await projectWithOnePage();
    await pushOnce();
    const mine = await addLocalPage(project.id, 'Second page');
    patchMock.mockClear();

    await pushOnce();

    expect(remoteLayout(project.id)).toContain(mine);
    expect(patchMock).toHaveBeenCalled();
    for (const call of patchMock.mock.calls) expect(call[3]).toMatch(/^"f\d+-v\d+"$/);
  });

  it('a save that lands between the check and the write fails the write and marks the pull', async () => {
    const project = await projectWithOnePage();
    await pushOnce();
    await addLocalPage(project.id, 'From this device');
    const layout = remotePackageFiles(project.id).get('layout.json')!;
    let theirs = '';
    drive().beforePatch = {
      fileId: layout.id,
      run: () => {
        theirs = anotherDeviceAddsPage(project.id, 'Landed mid-push');
      },
    };

    const failure = await pushOnce().catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(DriveHttpError);
    expect((failure as DriveHttpError).status).toBe(412);
    expect(remoteLayout(project.id)).toContain(theirs);
    expect(isLyreflyPackagePullPending(project.id)).toBe(true);
  });

  it('a confirmed "replace Drive with this device" still overwrites', async () => {
    const project = await projectWithOnePage();
    await pushOnce();
    const theirs = anotherDeviceAddsPage(project.id, 'From the other device');
    const mine = await addLocalPage(project.id, 'From this device');

    await pushOnce({ intentionalReplace: true });

    expect(remoteLayout(project.id)).toContain(mine);
    expect(remoteLayout(project.id)).not.toContain(theirs);
  });
});

describe('Lyrefly package downloads record every file a push writes', () => {
  it('a device that downloaded a full package can then write every file of it', async () => {
    // Guard: a file the push writes but the download never reads would have no recorded version
    // on any other device, so its every later push would be refused, forever.
    const project = createBlankComicProject();
    project.modules = { ...project.modules, script: true, visualDev: true, archive: true };
    project.archiveId = crypto.randomUUID();
    const scriptDoc = { ...createBlankScriptDocument(project.id), id: project.scriptDocumentId };
    await saveLyreflyProject(project);
    await lyreflyDb.scriptDocuments.put(scriptDoc);
    await lyreflyDb.archives.put({ id: project.archiveId, projectId: project.id, publishLog: [], pressEntries: [], salesLedger: [] });
    await lyreflyDb.snapshots.put({
      id: crypto.randomUUID(),
      projectId: project.id,
      label: 'Before the rewrite',
      createdAt: project.createdAt,
      frozenLayoutOrder: [],
      frozenActiveRevisions: {},
      frozenScriptMarkdown: '',
    });
    const asset: VisualDevAsset = {
      id: crypto.randomUUID(),
      projectId: project.id,
      kind: 'image',
      title: 'Hero sketch',
      tags: [],
      fileName: 'hero.png',
      mimeType: 'image/png',
      driveFileId: 'already-on-drive',
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
    await lyreflyDb.visualDevAssets.put(asset);
    await createPageNode((await lyreflyDb.projects.get(project.id))!, 'Page 1');
    await pushOnce();

    const written = [...remotePackageFiles(project.id).keys()].sort();
    // Every kind of package file is present, or this guard covers less than it claims.
    expect(written).toEqual(
      expect.arrayContaining([
        'project.json',
        'layout.json',
        'script/script.md',
        'script/script.json',
        'visual-dev/index.json',
        'archive/archive.json',
      ]),
    );
    expect(written.some((p) => p.startsWith('snapshots/'))).toBe(true);
    expect(written.some((p) => /^pages\/[^/]+\/node\.json$/.test(p))).toBe(true);
    expect(written.some((p) => /^pages\/[^/]+\/revisions\.json$/.test(p))).toBe(true);

    resetDeviceState();
    markLyreflyPackagePullPending(project.id);
    await downloadMissingLyreflyProjectSidecars('token', await readLyreflyLocalPayload(), noop);

    for (const path of written) {
      expect(readLyreflyPackageFileBaseline(project.id, path), path).toBeDefined();
    }
    await addLocalPage(project.id, 'After the download');
    await expect(pushOnce()).resolves.toBeUndefined();
  });

  it('skips orphaned deleted page folders on Drive that layout.json no longer lists (Row 57)', async () => {
    const project = await projectWithOnePage();
    const removedPageId = await addLocalPage(project.id, 'Deleted page');
    await pushOnce();

    // Delete the page on this device and push; its old folder under pages/{id}/ remains on Drive.
    const removedNode = (await lyreflyDb.pageNodes.get(removedPageId))!;
    await deletePageNode((await lyreflyDb.projects.get(project.id))!, removedNode);
    await pushOnce();
    expect(remotePackageFiles(project.id).has(`pages/${removedPageId}/node.json`)).toBe(true);

    // Another device downloads the comic from Drive: it must NOT resurrect the deleted page.
    const galleryPayload = await readLyreflyLocalPayload();
    await clearAllLyreflyTables();
    resetDeviceState();
    await downloadMissingLyreflyProjectSidecars('token', galleryPayload, noop);

    expect(await localPageIds(project.id)).not.toContain(removedPageId);
    expect((await lyreflyDb.projects.get(project.id))?.layoutOrder).not.toContain(removedPageId);
  });

  it('names the comic and offers confirmed replace when its Drive folder lacks project.json (Row 58)', async () => {
    const project = await projectWithOnePage();
    await saveLyreflyProject({ ...project, title: 'Starlight Issue 1' });
    await pushOnce();

    // Corrupt Drive folder: project.json is gone, layout.json still sits there.
    const projectJsonFile = remotePackageFiles(project.id).get('project.json')!;
    projectJsonFile.trashed = true;
    // Device forgot baselines and has a pending pull for this comic.
    resetDeviceState();
    markLyreflyPackagePullPending(project.id);
    await addLocalPage(project.id, 'Local draft');

    const failure = await pushThroughWritePath().catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(LabsDriveRemoteChangedError);
    expect((failure as Error).message).toContain('Starlight Issue 1');
    expect((failure as Error).message).toMatch(/Replace Drive with this device/i);

    // Confirmed replace recovers by rewriting project.json and the rest of the package.
    await expect(pushOnce({ intentionalReplace: true })).resolves.toBeUndefined();
    expect(remotePackageFiles(project.id).get('project.json')?.trashed).toBeFalsy();
  });
});
