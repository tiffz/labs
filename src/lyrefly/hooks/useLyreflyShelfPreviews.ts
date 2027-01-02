import { useLiveQuery } from 'dexie-react-hooks';

import { resolveDexieLiveQuery } from '../../shared/dexie/resolveDexieLiveQuery';
import { lyreflyDb } from '../db/lyreflyDb';
import type { ComicProject, PageNode, VisualDevAsset } from '../types';
import { isLyreflyPackagePullPending } from '../drive/lyreflyPendingPackagePulls';
import { inferredWorkflowStage } from '../workflow/lyreflyWorkflowCompletion';
import { lyreflyWorkPhase, type LyreflyWorkPhase } from '../workflow/lyreflyWorkPhase';
import type { LyreflyWorkflowStage } from '../workflow/lyreflyWorkflowStages';

export type LyreflyShelfPreview = {
  /** Cover page node id (checks live canvas composite before legacy revision). */
  coverPageNodeId?: string;
  /** Active revision on the cover page, when art exists. */
  coverRevisionId?: string;
  /** Newest concept-art fallback when no cover page art. */
  conceptAssetId?: string;
  /** Number of pages in this comic. */
  pageCount: number;
  workflowStage: LyreflyWorkflowStage;
  publishLogCount: number;
  /** Where the work shows; null while its package is not on this device (ADR 0031). */
  phase: LyreflyWorkPhase | null;
};

function isConceptPreviewAsset(asset: VisualDevAsset): boolean {
  return asset.kind === 'image' || asset.kind === 'sketch';
}

function isFrontCoverNode(node: PageNode): boolean {
  const name = (node.displayName ?? '').trim().toLowerCase();
  return name === 'front cover' || name === 'front' || name === 'cover';
}

function pickCoverNode(project: ComicProject, pageNodes: PageNode[]): PageNode | undefined {
  const byId = new Map(pageNodes.map((node) => [node.id, node]));
  const ordered = project.layoutOrder
    .map((id) => byId.get(id))
    .filter((node): node is PageNode => Boolean(node));

  return ordered.find(isFrontCoverNode) ?? ordered[0];
}

export function useLyreflyShelfPreviews(projects: ComicProject[]): {
  previewByProject: Map<string, LyreflyShelfPreview>;
  previewsHydrated: boolean;
} {
  const key = projects
    .map((project) => `${project.id}:${project.updatedAt}`)
    .slice()
    .sort()
    .join(',');
  const raw = useLiveQuery(async () => {
    if (projects.length === 0) return new Map<string, LyreflyShelfPreview>();
    const idSet = new Set(projects.map((project) => project.id));

    const [pageNodes, revisions, visualAssets, scripts, archives, compositePageIdList] =
      await Promise.all([
        lyreflyDb.pageNodes.toArray(),
        lyreflyDb.pageRevisions.toArray(),
        lyreflyDb.visualDevAssets.toArray(),
        lyreflyDb.scriptDocuments.toArray(),
        lyreflyDb.archives.toArray(),
        lyreflyDb.canvasCompositeBlobs.toCollection().primaryKeys(),
      ]);

    const compositePageIds = new Set(compositePageIdList.map(String));
    const revisionsByProject = new Map<string, number>();
    for (const revision of revisions) {
      const node = pageNodes.find((entry) => entry.id === revision.pageNodeId);
      if (!node || !idSet.has(node.projectId)) continue;
      revisionsByProject.set(node.projectId, (revisionsByProject.get(node.projectId) ?? 0) + 1);
    }

    const newestConceptByProject = new Map<string, string>();
    const visualCountByProject = new Map<string, number>();
    const sortedConcepts = visualAssets
      .filter((asset) => idSet.has(asset.projectId) && isConceptPreviewAsset(asset))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const asset of sortedConcepts) {
      visualCountByProject.set(asset.projectId, (visualCountByProject.get(asset.projectId) ?? 0) + 1);
      if (!newestConceptByProject.has(asset.projectId)) {
        newestConceptByProject.set(asset.projectId, asset.id);
      }
    }

    const scriptByProject = new Map(scripts.map((doc) => [doc.projectId, doc]));
    const archiveByProject = new Map(archives.map((archive) => [archive.projectId, archive]));
    const pageNodesByProject = new Map<string, PageNode[]>();
    for (const node of pageNodes) {
      if (!idSet.has(node.projectId)) continue;
      const list = pageNodesByProject.get(node.projectId) ?? [];
      list.push(node);
      pageNodesByProject.set(node.projectId, list);
    }

    const map = new Map<string, LyreflyShelfPreview>();
    for (const project of projects) {
      const projectNodes = pageNodesByProject.get(project.id) ?? [];
      const script = scriptByProject.get(project.id);
      const archive = archiveByProject.get(project.id);
      const coverNode = pickCoverNode(project, projectNodes);
      const byId = new Map(projectNodes.map((n) => [n.id, n]));
      const orderedNodes = project.layoutOrder.map((id) => byId.get(id)).filter((n): n is PageNode => Boolean(n));
      const hasCanvasOnCover = Boolean(coverNode && compositePageIds.has(coverNode.id));
      const fallbackArtNode =
        !hasCanvasOnCover && !coverNode?.activeRevisionId && !project.coverRef
          ? orderedNodes.find((n) => compositePageIds.has(n.id) || Boolean(n.activeRevisionId))
          : undefined;
      const previewNode = fallbackArtNode ?? coverNode;
      const previewHasCanvas = Boolean(previewNode && compositePageIds.has(previewNode.id));
      const anyPageHasCanvas = orderedNodes.some((n) => compositePageIds.has(n.id));
      const workflowStage = inferredWorkflowStage(project, {
        script,
        visualDevCount: visualCountByProject.get(project.id) ?? 0,
        pageNodeCount: projectNodes.length,
        revisionCount: (revisionsByProject.get(project.id) ?? 0) + (anyPageHasCanvas ? 1 : 0),
        archive,
      });

      map.set(project.id, {
        coverPageNodeId: previewHasCanvas ? previewNode?.id : undefined,
        coverRevisionId: previewNode?.activeRevisionId ?? undefined,
        conceptAssetId: newestConceptByProject.get(project.id),
        pageCount: projectNodes.reduce((sum, n) => sum + (n.isSpread ? 2 : 1), 0) || project.pageCount || 0,
        workflowStage,
        publishLogCount: archive?.publishLog.length ?? 0,
        phase: lyreflyWorkPhase(project, {
          scriptMarkdown: script?.markdown,
          pageNodeCount: projectNodes.length,
          publishLogCount: archive?.publishLog.length ?? 0,
          // A summary stub has no folder id and no script until its package arrives.
          packageOnDevice: !isLyreflyPackagePullPending(project.id) && Boolean(project.projectFolderId || script),
        }),
      });
    }

    return map;
  }, [key]);

  const { value, hydrated } = resolveDexieLiveQuery(raw, new Map<string, LyreflyShelfPreview>());
  return { previewByProject: value, previewsHydrated: hydrated };
}
