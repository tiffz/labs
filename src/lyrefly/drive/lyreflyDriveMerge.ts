import type { ComicProjectSummary } from '../types';
import type { LyreflySyncPayload } from './lyreflyDriveEnvelope';
import { mergeLyreflyIdentities } from './lyreflyIdentitiesMerge';
import { mergeLyreflySketchbook } from './lyreflySketchbookSync';
import { mergeLyreflyCollections } from './lyreflyCollectionsSync';
import {
  filledRequiredText,
  filledText,
  latest,
  localThenRemote,
  lww,
  mergeLyreflyRowByPolicy,
  preferredThenOther,
  type LyreflyFieldMergePolicy,
} from './lyreflyFieldMergePolicy';

export type LyreflyDriveMergeReport = {
  projectsMerged: number;
  projectsFromLocalOnly: number;
  projectsFromRemoteOnly: number;
  projectsUpdatedFromRemote: number;
};

function projectChangedByMerge(
  local: ComicProjectSummary,
  merged: ComicProjectSummary,
): boolean {
  return (
    local.title !== merged.title ||
    local.status !== merged.status ||
    (local.subtitle ?? '') !== (merged.subtitle ?? '') ||
    (local.pageCount ?? 0) !== (merged.pageCount ?? 0) ||
    (local.projectFolderId ?? null) !== (merged.projectFolderId ?? null)
  );
}

/**
 * Every {@link ComicProjectSummary} field and how two devices' gallery rows combine. Text and
 * status follow the newer row, as in the project package merge (`lyreflyPackageFieldMerge.ts`), which
 * reconciles the full project.
 */
const PROJECT_SUMMARY_MERGE_POLICY = {
  id: lww,
  title: filledRequiredText,
  status: lww,
  subtitle: filledText,
  coverRef: preferredThenOther,
  pageCount: (local, remote) => Math.max(local ?? 0, remote ?? 0) || undefined,
  updatedAt: latest,
  projectFolderId: localThenRemote,
} satisfies LyreflyFieldMergePolicy<ComicProjectSummary>;

function mergeProject(local: ComicProjectSummary, remote: ComicProjectSummary): ComicProjectSummary {
  return mergeLyreflyRowByPolicy(PROJECT_SUMMARY_MERGE_POLICY, local, remote, {
    preferLocal: local.updatedAt >= remote.updatedAt,
  });
}

function textFieldLost(local: string | undefined, remote: string | undefined, merged: string | undefined): boolean {
  const lv = (local ?? '').trim();
  const rv = (remote ?? '').trim();
  if (!lv || !rv || lv === rv) return false;
  const mv = (merged ?? '').trim();
  return mv !== lv || mv !== rv;
}

/**
 * ADR 0020 dry-run content-loss gate: true when auto-merging this project would
 * drop a non-empty title or subtitle one side wrote (the newer text wins).
 */
export function lyreflyProjectMergeWouldLoseContent(
  local: ComicProjectSummary,
  remote: ComicProjectSummary,
): boolean {
  const merged = mergeProject(local, remote);
  return (
    textFieldLost(local.title, remote.title, merged.title) ||
    textFieldLost(local.subtitle, remote.subtitle, merged.subtitle)
  );
}

/**
 * Apply per-project conflict choices (ADR 0020) then run the normal union merge.
 * - `local`: drop the remote row so this device's copy is kept.
 * - `remote`: take Drive's row wholesale.
 */
export function applyLyreflyConflictChoices(
  local: LyreflySyncPayload,
  remote: LyreflySyncPayload,
  choices: ReadonlyMap<string, 'local' | 'remote'>,
  options?: { tombstoneProjectIds?: ReadonlySet<string> },
): { payload: LyreflySyncPayload; report: LyreflyDriveMergeReport } {
  const remoteFiltered: LyreflySyncPayload = {
    ...remote,
    projects: remote.projects.filter((p) => choices.get(p.id) !== 'local'),
  };
  const { payload, report } = mergeLyreflySyncPayload(local, remoteFiltered, options);
  const remoteById = new Map(remote.projects.map((p) => [p.id, p] as const));
  const projects = payload.projects.map((project) => {
    if (choices.get(project.id) !== 'remote') return project;
    return remoteById.get(project.id) ?? project;
  });
  return { payload: { ...payload, projects }, report };
}

export function mergeLyreflySyncPayload(
  local: LyreflySyncPayload,
  remote: LyreflySyncPayload,
  options?: { tombstoneProjectIds?: ReadonlySet<string> },
): { payload: LyreflySyncPayload; report: LyreflyDriveMergeReport } {
  const tombstones = options?.tombstoneProjectIds ?? new Set<string>();
  const localMap = new Map(local.projects.map((p) => [p.id, p]));
  const remoteMap = new Map(remote.projects.map((p) => [p.id, p]));
  const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);

  const mergedProjects: ComicProjectSummary[] = [];
  let projectsMerged = 0;
  let projectsFromLocalOnly = 0;
  let projectsFromRemoteOnly = 0;
  let projectsUpdatedFromRemote = 0;

  for (const id of allIds) {
    if (tombstones.has(id)) continue;
    const localProject = localMap.get(id);
    const remoteProject = remoteMap.get(id);

    if (localProject && remoteProject) {
      projectsMerged += 1;
      const merged = mergeProject(localProject, remoteProject);
      if (projectChangedByMerge(localProject, merged)) {
        projectsUpdatedFromRemote += 1;
      }
      mergedProjects.push(merged);
    } else if (localProject) {
      projectsFromLocalOnly += 1;
      mergedProjects.push(localProject);
    } else if (remoteProject) {
      projectsFromRemoteOnly += 1;
      mergedProjects.push(remoteProject);
    }
  }

  mergedProjects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return {
    payload: {
      projects: mergedProjects,
      identities: mergeLyreflyIdentities(local.identities, remote.identities),
      sketchbook: mergeLyreflySketchbook(local.sketchbook, remote.sketchbook),
      collections: mergeLyreflyCollections(local.collections, remote.collections),
    },
    report: {
      projectsMerged,
      projectsFromLocalOnly,
      projectsFromRemoteOnly,
      projectsUpdatedFromRemote,
    },
  };
}

export function formatLyreflyDriveMergeReport(report: LyreflyDriveMergeReport): string {
  const parts: string[] = [];
  if (report.projectsFromRemoteOnly > 0) {
    parts.push(`${report.projectsFromRemoteOnly} project(s) from Drive`);
  }
  if (report.projectsUpdatedFromRemote > 0) {
    parts.push(`${report.projectsUpdatedFromRemote} project(s) updated from Drive`);
  }
  if (parts.length === 0) return 'Library already in sync.';
  return parts.join('; ');
}

export function lyreflyMergeReportHasUserVisibleRemoteChanges(report: LyreflyDriveMergeReport): boolean {
  return report.projectsFromRemoteOnly > 0 || report.projectsUpdatedFromRemote > 0;
}
