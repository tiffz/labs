/**
 * Page canvas duplication & paper-tone seeding helpers for Lyrefly Studio.
 * Kept separate from `lyreflyCanvasStorage.ts` so every module stays well under 600 lines.
 */
import { notifyLyreflyLocalChange } from '../../db/lyreflyChangeBus';
import { lyreflyDb, markLyreflyDirtyRow } from '../../db/lyreflyDb';
import { createPageNode, reorderComicPages } from '../../db/lyreflyProjectMutations';
import type { ComicProject, PageNode } from '../../types';
import { createBlankCanvasDoc } from '../types';
import { computeSafeCanvasDimensions, tileBlobRowId } from './lyreflyCanvasStorage';

/** Seeds a freshly created page node with a non-white paper color (e.g. night/cream page continuity). */
export async function seedPageCanvasPaperColor(
  project: ComicProject,
  pageNode: PageNode,
  paperColor: string,
): Promise<void> {
  const clean = paperColor.trim();
  if (!clean || clean.toLowerCase() === '#ffffff') return;
  const existing = await lyreflyDb.pageCanvasDocs.get(pageNode.id);
  if (existing) return;
  const dims = computeSafeCanvasDimensions(project, pageNode.isSpread);
  const doc = createBlankCanvasDoc({
    pageNodeId: pageNode.id,
    projectId: project.id,
    width: dims.width,
    height: dims.height,
    dpi: dims.dpi,
    isSpread: pageNode.isSpread,
    paperColor: clean,
  });
  await lyreflyDb.pageCanvasDocs.put(doc);
  await markLyreflyDirtyRow('page_canvas', doc.pageNodeId, 'upsert', project.id);
  notifyLyreflyLocalChange();
}

/**
 * Duplicates a comic page (layers, panels, bubbles, paperColor, raster tiles, composite preview)
 * into a fresh PageNode placed right after the source page.
 */
export async function duplicatePageNodeWithCanvas(
  project: ComicProject,
  sourceNode: PageNode,
): Promise<PageNode> {
  const copyLabel = sourceNode.displayName?.trim() ? `${sourceNode.displayName.trim()} copy` : undefined;
  const created = await createPageNode(project, copyLabel, { isSpread: sourceNode.isSpread });
  const now = new Date().toISOString();

  const srcDoc = await lyreflyDb.pageCanvasDocs.get(sourceNode.id);
  if (srcDoc) {
    const clonedLayers = structuredClone(srcDoc.layers).map((layer) => {
      if (!layer.tileRefs) return { ...layer, updatedAt: now };
      const freshRefs: typeof layer.tileRefs = {};
      for (const [k, ref] of Object.entries(layer.tileRefs)) {
        freshRefs[k] = { ...ref, driveFileId: undefined, updatedAt: now };
      }
      return { ...layer, tileRefs: freshRefs, updatedAt: now };
    });
    const nextDoc = {
      ...structuredClone(srcDoc),
      pageNodeId: created.id,
      projectId: project.id,
      layers: clonedLayers,
      compositeDriveFileId: undefined,
      compositeUpdatedAt: now,
      updatedAt: now,
    };
    const srcTiles = await lyreflyDb.canvasTileBlobs.where('pageNodeId').equals(sourceNode.id).toArray();
    const srcComp = await lyreflyDb.canvasCompositeBlobs.get(sourceNode.id);

    await lyreflyDb.transaction(
      'rw',
      [lyreflyDb.pageCanvasDocs, lyreflyDb.canvasTileBlobs, lyreflyDb.canvasCompositeBlobs, lyreflyDb.dirtySync],
      async () => {
        await lyreflyDb.pageCanvasDocs.put(nextDoc);
        for (const t of srcTiles) {
          await lyreflyDb.canvasTileBlobs.put({
            ...t,
            id: tileBlobRowId(created.id, t.layerId, t.tileKey),
            pageNodeId: created.id,
            dirty: 1,
            lastAccessedAt: now,
          });
        }
        if (srcComp) {
          await lyreflyDb.canvasCompositeBlobs.put({
            ...srcComp,
            pageNodeId: created.id,
            updatedAt: now,
          });
        }
        await markLyreflyDirtyRow('page_canvas', created.id, 'upsert', project.id);
      },
    );
  }

  // Place the duplicated page immediately after the source page.
  const latestProject = (await lyreflyDb.projects.get(project.id)) ?? project;
  const order = latestProject.layoutOrder.filter((id) => id !== created.id);
  const srcIdx = order.indexOf(sourceNode.id);
  if (srcIdx >= 0) {
    order.splice(srcIdx + 1, 0, created.id);
    await reorderComicPages(latestProject, order);
  }
  notifyLyreflyLocalChange();
  return created;
}
