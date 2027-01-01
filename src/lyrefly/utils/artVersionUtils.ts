import type { ComicArtVersion, ComicProject, PageNode, PageRevision } from '../types';

/** ISO timestamp from a File's lastModified when available. */
export function fileLastModifiedIso(file: File, fallback = new Date().toISOString()): string {
  if (file.lastModified > 0) {
    return new Date(file.lastModified).toISOString();
  }
  return fallback;
}

export function buildPageRevisionMapFromNodes(pageNodes: readonly PageNode[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const node of pageNodes) {
    if (node.activeRevisionId) map[node.id] = node.activeRevisionId;
  }
  return map;
}

/** Latest revision timestamp across a version's page picks. */
export function inferArtVersionCompletedAt(
  pageRevisions: Record<string, string>,
  revisions: readonly PageRevision[],
): string | undefined {
  const byId = new Map(revisions.map((revision) => [revision.id, revision]));
  let latest: string | undefined;
  for (const revisionId of Object.values(pageRevisions)) {
    const revision = byId.get(revisionId);
    if (!revision) continue;
    const candidate = revision.importedAt || revision.createdAt;
    if (!latest || candidate > latest) latest = candidate;
  }
  return latest;
}

export function resolveExportRevisionMap(
  project: ComicProject,
  artVersions: readonly ComicArtVersion[],
): Record<string, string> | undefined {
  if (!project.finalArtVersionId) return undefined;
  const finalVersion = artVersions.find((version) => version.id === project.finalArtVersionId);
  if (!finalVersion || Object.keys(finalVersion.pageRevisions).length === 0) return undefined;
  return finalVersion.pageRevisions;
}

export function artVersionSourceLabel(source: ComicArtVersion['source']): string {
  if (source === 'upload') return 'Uploaded set';
  return 'Snapshot';
}
