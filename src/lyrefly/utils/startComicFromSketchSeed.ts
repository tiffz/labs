import { lyreflyDb, markLyreflyDirtyRow } from '../db/lyreflyDb';
import { createPageNode, saveLyreflyProject } from '../db/lyreflyProjectMutations';
import { sendSketchToComic, sketchCanvasPageId } from '../studio/storage/lyreflyCanvasStorage';
import {
  createBlankComicProject,
  createBlankScriptDocument,
  type ComicProject,
  type PageNode,
  type SketchbookSeed,
} from '../types';
import { promoteSketchbookSeed } from './promoteSketchbookSeed';

/**
 * Turns any loose sketch on the Shelf into a ready-to-draw comic.
 * - Layered Quick Sketch canvases transfer their full layer stack and tiles into Page 1.
 * - Legacy sketchbook notes, links, and uploaded files reuse `promoteSketchbookSeed` and add Page 1.
 */
export async function startComicFromSketchSeed(
  seed: SketchbookSeed,
): Promise<{ project: ComicProject; firstPage: PageNode }> {
  const sketchDoc = await lyreflyDb.pageCanvasDocs.get(sketchCanvasPageId(seed.id));
  if (sketchDoc) {
    const now = new Date().toISOString();
    const project: ComicProject = {
      ...createBlankComicProject(now),
      title: seed.title?.trim() || seed.logline?.trim() || 'Untitled comic',
    };
    const script = createBlankScriptDocument(project.id, now);
    project.scriptDocumentId = script.id;
    await lyreflyDb.scriptDocuments.put(script);
    await markLyreflyDirtyRow('script', script.id, 'upsert', project.id);
    await saveLyreflyProject(project, { notifySync: false });
    const { pageNode } = await sendSketchToComic(seed.id, project, 'page');
    const firstPage = pageNode ?? (await createPageNode(project, 'Page 1'));
    return { project, firstPage };
  }

  const project = await promoteSketchbookSeed(seed);
  const existingPages = await lyreflyDb.pageNodes.where('projectId').equals(project.id).toArray();
  const firstPage = existingPages[0] ?? (await createPageNode(project, 'Page 1'));
  return { project, firstPage };
}
