import { notifyLyreflyLocalChange } from './lyreflyChangeBus';
import { lyreflyDb, markLyreflyDirtyRow } from './lyreflyDb';
import {
  strokeLogRowId,
  tileBlobRowId,
} from '../studio/storage/lyreflyCanvasStorage';
import { createBlankScriptDocument, type ComicProject, type PageNode, type PageRevision } from '../types';

/**
 * Duplicates a comic project locally with fresh IDs for the comic, its pages, tiled canvases,
 * stroke logs, active revisions, script, and character palettes, marking all rows dirty for sync.
 */
export async function duplicateLyreflyProject(source: ComicProject): Promise<ComicProject> {
  const now = new Date().toISOString();
  const newProjectId = crypto.randomUUID();
  const sourcePages = await lyreflyDb.pageNodes.where('projectId').equals(source.id).toArray();
  const pageById = new Map(sourcePages.map((p) => [p.id, p] as const));
  const orderedSourcePages = source.layoutOrder
    .map((id) => pageById.get(id))
    .filter((p): p is PageNode => Boolean(p));
  for (const extra of sourcePages) {
    if (!orderedSourcePages.some((p) => p.id === extra.id)) orderedSourcePages.push(extra);
  }

  const newLayoutOrder: string[] = [];
  const pagePairs: Array<{ oldPage: PageNode; newPageId: string }> = [];
  for (const oldPage of orderedSourcePages) {
    const newPageId = crypto.randomUUID();
    newLayoutOrder.push(newPageId);
    pagePairs.push({ oldPage, newPageId });
  }

  const sourceScript = source.scriptDocumentId
    ? await lyreflyDb.scriptDocuments.get(source.scriptDocumentId)
    : undefined;
  const newScript = sourceScript
    ? { ...sourceScript, id: crypto.randomUUID(), projectId: newProjectId, updatedAt: now }
    : createBlankScriptDocument(newProjectId, now);

  const baseTitle = source.title.trim() || 'Untitled comic';
  const copyProject: ComicProject = {
    ...source,
    id: newProjectId,
    title: `${baseTitle} (copy)`,
    status: source.status === 'archived' ? 'wip' : source.status,
    layoutOrder: newLayoutOrder,
    pageCount: newLayoutOrder.length,
    scriptDocumentId: newScript.id,
    archiveId: undefined,
    coverRef: undefined,
    createdAt: now,
    updatedAt: now,
  };

  await lyreflyDb.scriptDocuments.put(newScript);
  await markLyreflyDirtyRow('script', newScript.id, 'upsert', newProjectId);

  const sourceChars = await lyreflyDb.comicCharacters.where('projectId').equals(source.id).toArray();
  for (const ch of sourceChars) {
    const nextCharId = crypto.randomUUID();
    await lyreflyDb.comicCharacters.put({
      ...ch,
      id: nextCharId,
      projectId: newProjectId,
      updatedAt: now,
    });
    await markLyreflyDirtyRow('comic_character', nextCharId, 'upsert', newProjectId);
  }

  for (const { oldPage, newPageId } of pagePairs) {
    let activeRevisionId: string | null = null;
    const revisionIds: string[] = [];
    if (oldPage.activeRevisionId) {
      const oldRev = await lyreflyDb.pageRevisions.get(oldPage.activeRevisionId);
      const oldBlob = await lyreflyDb.revisionBlobs.get(oldPage.activeRevisionId);
      if (oldRev) {
        const nextRevId = crypto.randomUUID();
        const nextRev: PageRevision = {
          ...oldRev,
          id: nextRevId,
          pageNodeId: newPageId,
          driveFileId: undefined,
          createdAt: now,
        };
        await lyreflyDb.pageRevisions.put(nextRev);
        if (oldBlob?.blob) {
          await lyreflyDb.revisionBlobs.put({ revisionId: nextRevId, blob: oldBlob.blob });
        }
        await markLyreflyDirtyRow('page_revision', nextRevId, 'upsert', newProjectId);
        activeRevisionId = nextRevId;
        revisionIds.push(nextRevId);
      }
    }

    const nextPage: PageNode = {
      ...oldPage,
      id: newPageId,
      projectId: newProjectId,
      activeRevisionId,
      revisionIds,
      createdAt: now,
      updatedAt: now,
    };
    await lyreflyDb.pageNodes.put(nextPage);
    await markLyreflyDirtyRow('page_node', newPageId, 'upsert', newProjectId);

    const oldCanvas = await lyreflyDb.pageCanvasDocs.get(oldPage.id);
    if (oldCanvas) {
      const tiles = await lyreflyDb.canvasTileBlobs.where('pageNodeId').equals(oldPage.id).toArray();
      const localKeys = new Set(tiles.map((t) => `${t.layerId}:${t.tileKey}`));
      await lyreflyDb.pageCanvasDocs.put({
        ...oldCanvas,
        pageNodeId: newPageId,
        projectId: newProjectId,
        compositeDriveFileId: undefined,
        layers: oldCanvas.layers.map((layer) => ({
          ...layer,
          tileRefs: layer.tileRefs
            ? Object.fromEntries(
                Object.entries(layer.tileRefs).map(([key, ref]) => [
                  key,
                  {
                    ...ref,
                    driveFileId: localKeys.has(`${layer.id}:${key}`) ? undefined : ref.driveFileId,
                    updatedAt: now,
                  },
                ]),
              )
            : undefined,
        })),
        updatedAt: now,
      });

      for (const tile of tiles) {
        await lyreflyDb.canvasTileBlobs.put({
          ...tile,
          id: tileBlobRowId(newPageId, tile.layerId, tile.tileKey),
          pageNodeId: newPageId,
          projectId: newProjectId,
          dirty: 1,
          lastAccessedAt: now,
        });
      }

      const comp = await lyreflyDb.canvasCompositeBlobs.get(oldPage.id);
      if (comp) {
        await lyreflyDb.canvasCompositeBlobs.put({
          ...comp,
          pageNodeId: newPageId,
          projectId: newProjectId,
          driveFileId: undefined,
          updatedAt: now,
        });
      }

      const logs = await lyreflyDb.canvasStrokeLogs.where('pageNodeId').equals(oldPage.id).toArray();
      for (const log of logs) {
        await lyreflyDb.canvasStrokeLogs.put({
          ...log,
          id: strokeLogRowId(newPageId, log.layerId),
          pageNodeId: newPageId,
          projectId: newProjectId,
          updatedAt: now,
        });
      }

      await markLyreflyDirtyRow('page_canvas', newPageId, 'upsert', newProjectId);
    }
  }

  await lyreflyDb.projects.put(copyProject);
  await markLyreflyDirtyRow('project', newProjectId, 'upsert', newProjectId);
  notifyLyreflyLocalChange({ immediate: true });
  return copyProject;
}
