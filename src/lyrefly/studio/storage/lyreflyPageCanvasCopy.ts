/**
 * Page canvas duplication & paper-tone seeding helpers for Lyrefly Studio.
 * Kept separate from `lyreflyCanvasStorage.ts` so every module stays well under 600 lines.
 */
import { notifyLyreflyLocalChange } from '../../db/lyreflyChangeBus';
import { lyreflyDb, markLyreflyDirtyRow } from '../../db/lyreflyDb';
import { createPageNode, reorderComicPages } from '../../db/lyreflyProjectMutations';
import type { ComicProject, PageNode, PageRevision } from '../../types';
import { createBlankCanvasDoc } from '../types';
import { computeSafeCanvasDimensions, strokeLogRowId, tileBlobRowId } from './lyreflyCanvasStorage';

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

async function cloneRevisionForPage(
  oldRevId: string,
  newPageId: string,
  projectId: string,
  now: string,
  cache: Map<string, string>,
): Promise<string | null> {
  const cached = cache.get(oldRevId);
  if (cached) return cached;
  const oldRev = await lyreflyDb.pageRevisions.get(oldRevId);
  if (!oldRev) return null;
  const oldBlob = await lyreflyDb.revisionBlobs.get(oldRevId);
  const nextRevId = crypto.randomUUID();
  const nextRev: PageRevision = {
    ...oldRev,
    id: nextRevId,
    pageNodeId: newPageId,
    driveFileId: oldBlob?.blob ? undefined : oldRev.driveFileId,
    createdAt: now,
  };
  await lyreflyDb.pageRevisions.put(nextRev);
  if (oldBlob?.blob) {
    await lyreflyDb.revisionBlobs.put({ revisionId: nextRevId, blob: oldBlob.blob });
  }
  await markLyreflyDirtyRow('page_revision', nextRevId, 'upsert', projectId);
  cache.set(oldRevId, nextRevId);
  return nextRevId;
}

/**
 * Duplicates a comic page (layers, panels, bubbles, paperColor, raster tiles, stroke logs,
 * legacy/linked revisions, composite preview) into a fresh PageNode placed right after the source page.
 */
export async function duplicatePageNodeWithCanvas(
  project: ComicProject,
  sourceNode: PageNode,
): Promise<PageNode> {
  const freshProject = (await lyreflyDb.projects.get(project.id)) ?? project;
  const copyLabel = sourceNode.displayName?.trim() ? `${sourceNode.displayName.trim()} copy` : undefined;
  let created = await createPageNode(freshProject, copyLabel, { isSpread: sourceNode.isSpread });
  const now = new Date().toISOString();
  const clonedRevIds = new Map<string, string>();
  const attachedRevIds: string[] = [];

  if (sourceNode.activeRevisionId) {
    const newActiveRevId = await cloneRevisionForPage(
      sourceNode.activeRevisionId,
      created.id,
      freshProject.id,
      now,
      clonedRevIds,
    );
    if (newActiveRevId) {
      attachedRevIds.push(newActiveRevId);
      created = {
        ...created,
        activeRevisionId: newActiveRevId,
        revisionIds: [newActiveRevId],
        updatedAt: now,
      };
    }
  }

  const srcDoc = await lyreflyDb.pageCanvasDocs.get(sourceNode.id);
  if (srcDoc) {
    const srcTiles = await lyreflyDb.canvasTileBlobs.where('pageNodeId').equals(sourceNode.id).toArray();
    const localKeys = new Set(srcTiles.map((t) => `${t.layerId}:${t.tileKey}`));
    const srcComp = await lyreflyDb.canvasCompositeBlobs.get(sourceNode.id);
    const srcLogs = await lyreflyDb.canvasStrokeLogs.where('pageNodeId').equals(sourceNode.id).toArray();

    const clonedLayers = await Promise.all(
      structuredClone(srcDoc.layers).map(async (layer) => {
        let nextLinkedRevId = layer.linkedRevisionId;
        if (layer.kind === 'linked-revision' && layer.linkedRevisionId) {
          const remapped = await cloneRevisionForPage(
            layer.linkedRevisionId,
            created.id,
            freshProject.id,
            now,
            clonedRevIds,
          );
          if (remapped) {
            nextLinkedRevId = remapped;
            if (!attachedRevIds.includes(remapped)) attachedRevIds.push(remapped);
          }
        }
        if (!layer.tileRefs) {
          return { ...layer, ...(nextLinkedRevId ? { linkedRevisionId: nextLinkedRevId } : {}), updatedAt: now };
        }
        const freshRefs: typeof layer.tileRefs = {};
        for (const [k, ref] of Object.entries(layer.tileRefs)) {
          freshRefs[k] = {
            ...ref,
            driveFileId: localKeys.has(`${layer.id}:${k}`) ? undefined : ref.driveFileId,
            updatedAt: now,
          };
        }
        return {
          ...layer,
          ...(nextLinkedRevId ? { linkedRevisionId: nextLinkedRevId } : {}),
          tileRefs: freshRefs,
          updatedAt: now,
        };
      }),
    );

    const nextDoc = {
      ...structuredClone(srcDoc),
      pageNodeId: created.id,
      projectId: freshProject.id,
      layers: clonedLayers,
      compositeDriveFileId: srcComp ? undefined : srcDoc.compositeDriveFileId,
      compositeUpdatedAt: now,
      updatedAt: now,
    };

    await lyreflyDb.transaction(
      'rw',
      [
        lyreflyDb.pageCanvasDocs,
        lyreflyDb.canvasTileBlobs,
        lyreflyDb.canvasCompositeBlobs,
        lyreflyDb.canvasStrokeLogs,
        lyreflyDb.dirtySync,
      ],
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
            driveFileId: undefined,
            updatedAt: now,
          });
        }
        for (const log of srcLogs) {
          await lyreflyDb.canvasStrokeLogs.put({
            ...log,
            id: strokeLogRowId(created.id, log.layerId),
            pageNodeId: created.id,
            projectId: freshProject.id,
            updatedAt: now,
          });
        }
        await markLyreflyDirtyRow('page_canvas', created.id, 'upsert', freshProject.id);
      },
    );
  }

  if (attachedRevIds.length > 0) {
    created = { ...created, revisionIds: attachedRevIds, updatedAt: now };
    await lyreflyDb.pageNodes.put(created);
    await markLyreflyDirtyRow('page_node', created.id, 'upsert', freshProject.id);
  }

  // Place the duplicated page immediately after the source page.
  const latestProject = (await lyreflyDb.projects.get(freshProject.id)) ?? freshProject;
  const order = latestProject.layoutOrder.filter((id) => id !== created.id);
  const srcIdx = order.indexOf(sourceNode.id);
  if (srcIdx >= 0) {
    order.splice(srcIdx + 1, 0, created.id);
    await reorderComicPages(latestProject, order);
  }
  notifyLyreflyLocalChange();
  return created;
}
