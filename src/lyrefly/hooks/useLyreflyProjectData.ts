import { useLiveQuery } from 'dexie-react-hooks';

import { resolveDexieLiveQuery } from '../../shared/dexie/resolveDexieLiveQuery';
import { lyreflyDb } from '../db/lyreflyDb';
import type { ComicArchiveBinder, ComicProject, PageNode, PageRevision, ScriptDocument, SketchbookSeed, VisualDevAsset } from '../types';

export function useLyreflyProject(projectId: string | null): {
  project: ComicProject | null;
  projectHydrated: boolean;
} {
  const raw = useLiveQuery(
    async () => (projectId ? ((await lyreflyDb.projects.get(projectId)) ?? null) : null),
    [projectId],
  );
  const { value, hydrated } = resolveDexieLiveQuery<ComicProject | null>(raw, null);
  return { project: value, projectHydrated: hydrated };
}

export function useLyreflyScriptDocument(documentId: string | null): {
  script: ScriptDocument | null;
  scriptHydrated: boolean;
} {
  const raw = useLiveQuery(
    async () => (documentId ? ((await lyreflyDb.scriptDocuments.get(documentId)) ?? null) : null),
    [documentId],
  );
  const { value, hydrated } = resolveDexieLiveQuery<ScriptDocument | null>(raw, null);
  return { script: value, scriptHydrated: hydrated };
}

export function useLyreflyVisualDevAssets(projectId: string | null): {
  assets: VisualDevAsset[];
  assetsHydrated: boolean;
} {
  const raw = useLiveQuery(
    async () => {
      if (!projectId) return [] as VisualDevAsset[];
      return lyreflyDb.visualDevAssets.where('projectId').equals(projectId).toArray();
    },
    [projectId],
  );
  const { value, hydrated } = resolveDexieLiveQuery(raw, []);
  return { assets: value, assetsHydrated: hydrated };
}

export function useLyreflyPageNodes(projectId: string | null): {
  pageNodes: PageNode[];
  pageNodesHydrated: boolean;
} {
  const raw = useLiveQuery(
    async () => {
      if (!projectId) return [] as PageNode[];
      return lyreflyDb.pageNodes.where('projectId').equals(projectId).toArray();
    },
    [projectId],
  );
  const { value, hydrated } = resolveDexieLiveQuery(raw, []);
  return { pageNodes: value, pageNodesHydrated: hydrated };
}

export function useLyreflyPageRevisions(pageNodeIds: readonly string[]): {
  revisions: PageRevision[];
  revisionsHydrated: boolean;
} {
  const key = pageNodeIds.join('\0');
  const raw = useLiveQuery(async () => {
    if (pageNodeIds.length === 0) return [] as PageRevision[];
    const rows = await lyreflyDb.pageRevisions.where('pageNodeId').anyOf([...pageNodeIds]).toArray();
    return rows;
  }, [key]);
  const { value, hydrated } = resolveDexieLiveQuery(raw, []);
  return { revisions: value, revisionsHydrated: hydrated };
}

export function useLyreflyArchive(archiveId: string | null | undefined): {
  archive: ComicArchiveBinder | null;
  archiveHydrated: boolean;
} {
  const raw = useLiveQuery(
    async () => (archiveId ? ((await lyreflyDb.archives.get(archiveId)) ?? null) : null),
    [archiveId],
  );
  const { value, hydrated } = resolveDexieLiveQuery<ComicArchiveBinder | null>(raw, null);
  return { archive: value, archiveHydrated: hydrated };
}

export function useSketchbookSeeds(): {
  seeds: SketchbookSeed[];
  seedsHydrated: boolean;
} {
  const raw = useLiveQuery(async () => {
    const rows = await lyreflyDb.sketchbookSeeds.toArray();
    return rows
      .filter((s) => s.status === 'active')
      .sort((a, b) => a.sortOrder - b.sortOrder || b.updatedAt.localeCompare(a.updatedAt));
  }, []);
  const { value, hydrated } = resolveDexieLiveQuery(raw, []);
  return { seeds: value, seedsHydrated: hydrated };
}
