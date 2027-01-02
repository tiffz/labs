// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';

import { lyreflyDb } from './lyreflyDb';
import { duplicateLyreflyProject } from './lyreflyProjectCopy';
import { createPageNode, renameLyreflyProject, saveLyreflyProject } from './lyreflyProjectMutations';
import {
  createQuickSketch,
  savePageCanvasState,
  sketchCanvasPageId,
} from '../studio/storage/lyreflyCanvasStorage';
import { createBlankCanvasDoc } from '../studio/types';
import { createBlankComicProject } from '../types';
import { startComicFromSketchSeed } from '../utils/startComicFromSketchSeed';

describe('lyrefly project mutations & sketch promotion', () => {
  beforeEach(async () => {
    await Promise.all(lyreflyDb.tables.map((t) => t.clear()));
  });

  it('renameLyreflyProject updates title atomically without clobbering concurrent layoutOrder changes', async () => {
    const project = await saveLyreflyProject({ ...createBlankComicProject(), title: 'Original' });
    const page1 = await createPageNode(project, 'Page 1');

    // Simulate another tab/component renaming using only the projectId while page1 is already saved.
    await renameLyreflyProject(project.id, 'Renamed Atomic');
    const refreshed = await lyreflyDb.projects.get(project.id);
    expect(refreshed?.title).toBe('Renamed Atomic');
    expect(refreshed?.layoutOrder).toEqual([page1.id]);
  });

  it('duplicateLyreflyProject deep-copies pages and tiled canvas docs under fresh IDs', async () => {
    const project = await saveLyreflyProject({ ...createBlankComicProject(), title: 'Rain Issue' });
    const page = await createPageNode(project, 'Page 1');
    const refreshed = (await lyreflyDb.projects.get(project.id))!;

    const doc = createBlankCanvasDoc({
      pageNodeId: page.id,
      projectId: project.id,
      width: 1200,
      height: 1600,
      dpi: 300,
      isSpread: false,
    });
    await savePageCanvasState(
      doc,
      [
        {
          layerId: 'layer-inks',
          tileKey: '0_0',
          version: 1,
          contentHash: 'abcd1234',
          empty: false,
          bytes: new Uint8Array([1, 2, 3, 4]),
          mimeType: 'image/png',
        },
      ],
      { bytes: new Uint8Array([9, 8, 7]), mimeType: 'image/png' },
    );

    const copy = await duplicateLyreflyProject(refreshed);
    expect(copy.id).not.toBe(project.id);
    expect(copy.title).toBe('Rain Issue (copy)');
    expect(copy.layoutOrder).toHaveLength(1);
    expect(copy.layoutOrder[0]).not.toBe(page.id);

    const copiedDoc = await lyreflyDb.pageCanvasDocs.get(copy.layoutOrder[0]!);
    expect(copiedDoc?.projectId).toBe(copy.id);
    const copiedTiles = await lyreflyDb.canvasTileBlobs.where('pageNodeId').equals(copy.layoutOrder[0]!).toArray();
    expect(copiedTiles).toHaveLength(1);
  });

  it('startComicFromSketchSeed transfers a layered Quick Sketch canvas into Page 1 of a new comic', async () => {
    const { seed, doc } = await createQuickSketch({ title: 'Roof silhouette' });
    await savePageCanvasState(
      doc,
      [
        {
          layerId: 'layer-inks',
          tileKey: '0_0',
          version: 1,
          contentHash: 'ef019999',
          empty: false,
          bytes: new Uint8Array([5, 6, 7, 8]),
          mimeType: 'image/png',
        },
      ],
      { bytes: new Uint8Array([1, 1, 1]), mimeType: 'image/png' },
    );

    const { project, firstPage } = await startComicFromSketchSeed(seed);
    expect(project.title).toBe('Roof silhouette');
    expect(firstPage.projectId).toBe(project.id);

    const pageDoc = await lyreflyDb.pageCanvasDocs.get(firstPage.id);
    expect(pageDoc?.width).toBe(doc.width);
    const pageTiles = await lyreflyDb.canvasTileBlobs.where('pageNodeId').equals(firstPage.id).toArray();
    expect(pageTiles).toHaveLength(1);

    // Original sketch stays intact so artists never lose their sketchbook.
    expect(await lyreflyDb.pageCanvasDocs.get(sketchCanvasPageId(seed.id))).toBeTruthy();
  });
});
