// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';

import { lyreflyDb } from '../../db/lyreflyDb';
import {
  addPageRevisionFromFile,
  createPageNode,
  deleteLyreflyProject,
} from '../../db/lyreflyProjectMutations';
import { deleteSketchbookSeed } from '../../db/sketchbookMutations';
import { createBlankComicProject, type SketchbookSeed } from '../../types';
import { duplicatePageNodeWithCanvas, seedPageCanvasPaperColor } from './lyreflyPageCanvasCopy';
import {
  createDexieCanvasTileLoader,
  createQuickSketch,
  getOrCreatePageCanvasDoc,
  loadPageDisplayBlob,
  savePageCanvasState,
  saveSketchCanvasState,
  sendSketchToComic,
  sketchCanvasPageId,
} from './lyreflyCanvasStorage';

const SAMPLE_PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);

beforeEach(async () => {
  await Promise.all(lyreflyDb.tables.map((t) => t.clear()));
});

describe('lyreflyCanvasStorage (Dexie v8 + ADR 0033 zero-data-loss invariants)', () => {
  it('saves tiles and composite without touching legacy immutable PageRevision rows', async () => {
    const project = createBlankComicProject();
    await lyreflyDb.projects.put(project);
    const page = await createPageNode(project, 'Page 1');

    // Legacy uploaded PNG revision already exists.
    const legacyFile = new File([new Uint8Array([9, 9, 9])], 'legacy.png', { type: 'image/png' });
    const legacyRev = await addPageRevisionFromFile(page, legacyFile, 'Legacy Upload');

    // Before drawing on canvas, display blob falls back to legacy revision.
    const beforeBlob = await loadPageDisplayBlob(page.id, legacyRev.id);
    expect(beforeBlob).toBeTruthy();

    // Draw on studio canvas and save.
    const doc = await getOrCreatePageCanvasDoc(project, page);
    await savePageCanvasState(
      doc,
      [
        {
          layerId: 'layer-inks',
          tileKey: '0_0',
          version: 1,
          contentHash: 'deadbeef',
          empty: false,
          bytes: SAMPLE_PNG,
          mimeType: 'image/png',
        },
      ],
      { bytes: SAMPLE_PNG, mimeType: 'image/png' },
    );

    // Composite now wins for Shelf/Preview/Export, while legacy PageRevision stays intact.
    const afterBlob = await loadPageDisplayBlob(page.id, legacyRev.id);
    expect(afterBlob?.size).toBe(SAMPLE_PNG.byteLength);
    expect(await lyreflyDb.pageRevisions.get(legacyRev.id)).toBeDefined();
    expect(await lyreflyDb.revisionBlobs.get(legacyRev.id)).toBeDefined();

    // Dirty ledger marked page_canvas (not page_revision overwrite).
    const dirty = await lyreflyDb.dirtySync.toArray();
    expect(dirty.some((d) => d.kind === 'page_canvas' && d.rowId === page.id)).toBe(true);
  });

  it('keeps getOrCreatePageCanvasDoc lazy so opening a legacy page does not eagerly write to Dexie', async () => {
    const project = createBlankComicProject();
    await lyreflyDb.projects.put(project);
    const page = await createPageNode(project, 'Page 1');
    const legacyFile = new File([new Uint8Array([5, 6, 7, 8])], 'legacy.png', { type: 'image/png' });
    const legacyRev = await addPageRevisionFromFile(page, legacyFile, 'Legacy Upload');

    const doc = await getOrCreatePageCanvasDoc(project, page);
    expect(doc.pageNodeId).toBe(page.id);
    expect(await lyreflyDb.pageCanvasDocs.get(page.id)).toBeUndefined();
    expect(await lyreflyDb.canvasCompositeBlobs.get(page.id)).toBeUndefined();
    const display = await loadPageDisplayBlob(page.id, legacyRev.id);
    expect(display).toBeTruthy();
  });

  it('never clobbers a legacy non-image SketchbookSeed kind during sketch canvas save', async () => {
    const now = new Date().toISOString();
    const legacyIdea: SketchbookSeed = {
      id: 'legacy-idea-1',
      kind: 'idea',
      title: 'Rain rooftop scene',
      logline: 'Keep this prose note safe',
      bodyHtml: '<p>Full story beats here</p>',
      tags: [],
      status: 'active',
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    };
    await lyreflyDb.sketchbookSeeds.put(legacyIdea);

    await saveSketchCanvasState(
      legacyIdea.id,
      {
        pageNodeId: sketchCanvasPageId(legacyIdea.id),
        schemaVersion: 1,
        width: 1024,
        height: 1024,
        dpi: 300,
        isSpread: false,
        tileSize: 512,
        paperColor: '#ffffff',
        layers: [],
        updatedAt: now,
      },
      [],
      { bytes: SAMPLE_PNG, mimeType: 'image/png' },
    );

    const saved = await lyreflyDb.sketchbookSeeds.get(legacyIdea.id);
    expect(saved?.kind).toBe('idea');
    expect(saved?.bodyHtml).toBe('<p>Full story beats here</p>');
    expect(await lyreflyDb.pageCanvasDocs.get(sketchCanvasPageId(legacyIdea.id))).toBeUndefined();
  });

  it('invalidates stale cached tile bytes when expectedContentHash differs from local cache', async () => {
    const tileId = 'page-1:layer-inks:0_0';
    await lyreflyDb.canvasTileBlobs.put({
      id: tileId,
      pageNodeId: 'page-1',
      layerId: 'layer-inks',
      tileKey: '0_0',
      version: 1,
      contentHash: 'stale-hash',
      bytes: SAMPLE_PNG.buffer.slice(0),
      mimeType: 'image/png',
      dirty: 0,
      lastAccessedAt: new Date().toISOString(),
    });

    const loader = createDexieCanvasTileLoader();
    const hit = await loader.loadTile('page-1', 'layer-inks', '0_0', 'stale-hash');
    expect(hit).not.toBeNull();

    // Remote updated the tile hash; loader must NOT return stale local bytes when no Drive fetch exists.
    const miss = await loader.loadTile('page-1', 'layer-inks', '0_0', 'fresh-remote-hash');
    expect(miss).toBeNull();
  });

  it('cascade-deletes canvas docs, tiles, composites, and stroke logs when deleting a comic', async () => {
    const project = createBlankComicProject();
    await lyreflyDb.projects.put(project);
    const page = await createPageNode(project, 'Page 1');
    const doc = await getOrCreatePageCanvasDoc(project, page);
    await savePageCanvasState(
      doc,
      [
        {
          layerId: 'layer-inks',
          tileKey: '0_0',
          version: 1,
          contentHash: 'abc12345',
          empty: false,
          bytes: SAMPLE_PNG,
          mimeType: 'image/png',
        },
      ],
      { bytes: SAMPLE_PNG, mimeType: 'image/png' },
    );

    await deleteLyreflyProject(project);

    expect(await lyreflyDb.pageCanvasDocs.count()).toBe(0);
    expect(await lyreflyDb.canvasTileBlobs.count()).toBe(0);
    expect(await lyreflyDb.canvasCompositeBlobs.count()).toBe(0);
    expect(await lyreflyDb.canvasStrokeLogs.count()).toBe(0);
  });

  it('cascade-deletes sketch canvas docs, tiles, composites, and stroke logs when deleting a sketch', async () => {
    const { seed, doc } = await createQuickSketch({ title: 'Throwaway thumb' });
    await saveSketchCanvasState(
      seed.id,
      doc,
      [
        {
          layerId: 'layer-inks',
          tileKey: '0_0',
          version: 1,
          contentHash: 'feedface',
          empty: false,
          bytes: SAMPLE_PNG,
          mimeType: 'image/png',
        },
      ],
      { bytes: SAMPLE_PNG, mimeType: 'image/png' },
    );

    await deleteSketchbookSeed(seed);

    expect(await lyreflyDb.pageCanvasDocs.get(sketchCanvasPageId(seed.id))).toBeUndefined();
    expect(await lyreflyDb.canvasTileBlobs.where('pageNodeId').equals(sketchCanvasPageId(seed.id)).count()).toBe(0);
    expect(await lyreflyDb.canvasCompositeBlobs.get(sketchCanvasPageId(seed.id))).toBeUndefined();
    expect(await lyreflyDb.canvasStrokeLogs.where('pageNodeId').equals(sketchCanvasPageId(seed.id)).count()).toBe(0);
  });

  it('copies a loose sketch into a comic page while preserving the original sketch', async () => {
    const project = createBlankComicProject();
    await lyreflyDb.projects.put(project);
    const { seed, doc } = await createQuickSketch({ title: 'Rain study' });
    await savePageCanvasState(
      doc,
      [
        {
          layerId: 'layer-inks',
          tileKey: '0_0',
          version: 1,
          contentHash: '11223344',
          empty: false,
          bytes: SAMPLE_PNG,
          mimeType: 'image/png',
        },
      ],
      { bytes: SAMPLE_PNG, mimeType: 'image/png' },
    );

    const { pageNode } = await sendSketchToComic(seed.id, project, 'page');
    expect(pageNode).toBeDefined();
    // Original loose sketch still intact.
    expect(await lyreflyDb.pageCanvasDocs.get(sketchCanvasPageId(seed.id))).toBeDefined();
    // New comic page received its own cloned canvas doc + tile.
    expect(await lyreflyDb.pageCanvasDocs.get(pageNode!.id)).toBeDefined();
    const pageTiles = await lyreflyDb.canvasTileBlobs.where('pageNodeId').equals(pageNode!.id).toArray();
    expect(pageTiles).toHaveLength(1);
  });

  it('seeds a fresh page canvas with custom non-white paperColor and duplicates page art + tiles intact', async () => {
    const project = createBlankComicProject();
    await lyreflyDb.projects.put(project);
    const page1 = await createPageNode(project, 'Page 1');
    await seedPageCanvasPaperColor(project, page1, '#131d22');

    const seeded = await lyreflyDb.pageCanvasDocs.get(page1.id);
    expect(seeded?.paperColor).toBe('#131d22');

    await savePageCanvasState(
      seeded!,
      [
        {
          layerId: 'layer-inks',
          tileKey: '0_0',
          version: 1,
          contentHash: '99aabbcc',
          empty: false,
          bytes: SAMPLE_PNG,
          mimeType: 'image/png',
        },
      ],
      { bytes: SAMPLE_PNG, mimeType: 'image/png' },
    );

    const duplicated = await duplicatePageNodeWithCanvas(project, page1);
    expect(duplicated.id).not.toBe(page1.id);

    const dupDoc = await lyreflyDb.pageCanvasDocs.get(duplicated.id);
    expect(dupDoc?.paperColor).toBe('#131d22');
    const dupTiles = await lyreflyDb.canvasTileBlobs.where('pageNodeId').equals(duplicated.id).toArray();
    expect(dupTiles).toHaveLength(1);
    expect(dupTiles[0]?.contentHash).toBe('99aabbcc');

    // Original page canvas doc and tile stay intact.
    expect((await lyreflyDb.pageCanvasDocs.get(page1.id))?.paperColor).toBe('#131d22');
    expect(await lyreflyDb.canvasTileBlobs.where('pageNodeId').equals(page1.id).count()).toBe(1);

    const refreshedProject = await lyreflyDb.projects.get(project.id);
    expect(refreshedProject?.layoutOrder.indexOf(duplicated.id)).toBe(
      (refreshedProject?.layoutOrder.indexOf(page1.id) ?? -2) + 1,
    );
  });

  it('duplicates legacy revision pages independently and keeps unhydrated remote tile driveFileIds recoverable', async () => {
    const project = createBlankComicProject();
    await lyreflyDb.projects.put(project);
    const legacyPage = await createPageNode(project, 'Legacy Page');
    const legacyFile = new File([SAMPLE_PNG], 'legacy-page.png', { type: 'image/png' });
    const rev = await addPageRevisionFromFile(legacyPage, legacyFile, 'Initial upload');
    const freshLegacyPage = (await lyreflyDb.pageNodes.get(legacyPage.id))!;

    // 1. Legacy page without a pageCanvasDocs row clones its PageRevision + blob independently.
    const dupLegacy = await duplicatePageNodeWithCanvas(project, freshLegacyPage);
    expect(dupLegacy.activeRevisionId).toBeTruthy();
    expect(dupLegacy.activeRevisionId).not.toBe(rev.id);
    const dupRev = await lyreflyDb.pageRevisions.get(dupLegacy.activeRevisionId!);
    expect(dupRev?.pageNodeId).toBe(dupLegacy.id);
    expect(await lyreflyDb.revisionBlobs.get(dupLegacy.activeRevisionId!)).toBeDefined();

    // 2. Canvas doc with an unhydrated remote tile and linked-revision layer preserves driveFileId & remaps linkedRevisionId.
    const syncedPage = await createPageNode(project, 'Synced Page');
    const syncedFile = new File([SAMPLE_PNG], 'linked.png', { type: 'image/png' });
    const linkedRev = await addPageRevisionFromFile(syncedPage, syncedFile, 'Linked art');
    const doc = await getOrCreatePageCanvasDoc(project, syncedPage);
    const inks = doc.layers.find((l) => l.id === 'layer-inks')!;
    inks.tileRefs = {
      '0_0': {
        version: 1,
        contentHash: 'remote-hash',
        driveFileId: 'drive-tile-xyz',
        empty: false,
        updatedAt: doc.updatedAt,
      },
    };
    doc.layers.push({
      id: 'layer-linked',
      name: 'Imported art',
      kind: 'linked-revision',
      linkedRevisionId: linkedRev.id,
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      clippedToBelow: false,
      isReference: false,
      alphaLock: false,
      updatedAt: doc.updatedAt,
    });
    await lyreflyDb.pageCanvasDocs.put(doc);

    const dupSynced = await duplicatePageNodeWithCanvas(project, (await lyreflyDb.pageNodes.get(syncedPage.id))!);
    const dupSyncedDoc = await lyreflyDb.pageCanvasDocs.get(dupSynced.id);
    const dupInks = dupSyncedDoc?.layers.find((l) => l.id === 'layer-inks');
    expect(dupInks?.tileRefs?.['0_0']?.driveFileId).toBe('drive-tile-xyz');
    const dupLinked = dupSyncedDoc?.layers.find((l) => l.id === 'layer-linked');
    expect(dupLinked?.linkedRevisionId).toBeTruthy();
    expect(dupLinked?.linkedRevisionId).not.toBe(linkedRev.id);
    expect(await lyreflyDb.revisionBlobs.get(dupLinked!.linkedRevisionId!)).toBeDefined();
  });
});
