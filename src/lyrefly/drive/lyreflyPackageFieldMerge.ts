/**
 * Field-level merge helpers for Lyrefly project packages (same-id rows after hydrate).
 *
 * Additive insert-if-missing was the safety floor; this layer reconciles cross-device edits to the
 * *same* page/asset/script/project fields using content-beats-empty + newer-`updatedAt` (ADR 0019 /
 * Zinebox/Stanza portfolio patterns). Blobs are never overwritten here — only metadata rows.
 *
 * Every row merge here runs a {@link LyreflyFieldMergePolicy}: one resolver per key of the entity, so a
 * field added to the type does not compile until it has a merge disposition.
 */
import type {
  ComicArchiveBinder,
  ComicProject,
  PageNode,
  PageRevision,
  ScriptDocument,
  VisualDevAsset,
} from '../types';
import {
  earliest,
  filledRequiredText,
  filledText,
  isBlankLyreflyText,
  latest,
  localThenRemote,
  lww,
  mergeLyreflyRowByPolicy,
  preferredThenOther,
  preferredUnlessUnset,
  unionIds,
  type LyreflyFieldMergePolicy,
} from './lyreflyFieldMergePolicy';

const PAGE_NODE_MERGE_POLICY = {
  id: lww,
  projectId: lww,
  displayName: filledText,
  scriptPageSectionId: localThenRemote,
  isSpread: lww,
  activeRevisionId: preferredThenOther,
  revisionIds: unionIds,
  createdAt: earliest,
  updatedAt: latest,
} satisfies LyreflyFieldMergePolicy<PageNode>;

export function mergeLyreflyPageNode(local: PageNode, remote: PageNode): PageNode {
  return mergeLyreflyRowByPolicy(PAGE_NODE_MERGE_POLICY, local, remote, {
    preferLocal: local.updatedAt >= remote.updatedAt,
  });
}

/** The larger of two pixel or byte sizes; when neither is positive, the preferred side's. */
function largerSize<V extends number | undefined>(local: V, remote: V, ctx: { preferLocal: boolean }): V {
  return (Math.max(local ?? 0, remote ?? 0) || lww(local, remote, ctx)) as V;
}

const PAGE_REVISION_MERGE_POLICY = {
  id: lww,
  pageNodeId: lww,
  label: filledRequiredText,
  stage: lww,
  fileName: lww,
  mimeType: lww,
  width: largerSize,
  height: largerSize,
  byteSize: largerSize,
  driveFileId: localThenRemote,
  importedAt: lww,
  createdAt: lww,
} satisfies LyreflyFieldMergePolicy<PageRevision>;

/** Revisions are mostly immutable art versions — prefer richer metadata; never drop driveFileId. */
export function mergeLyreflyPageRevision(local: PageRevision, remote: PageRevision): PageRevision {
  const preferLocal =
    Boolean(local.driveFileId) && !remote.driveFileId
      ? true
      : Boolean(remote.driveFileId) && !local.driveFileId
        ? false
        : local.createdAt >= remote.createdAt;
  return mergeLyreflyRowByPolicy(PAGE_REVISION_MERGE_POLICY, local, remote, { preferLocal });
}

const VISUAL_DEV_ASSET_MERGE_POLICY = {
  id: lww,
  projectId: lww,
  kind: lww,
  title: filledRequiredText,
  caption: filledText,
  tags: unionIds,
  fileName: localThenRemote,
  mimeType: localThenRemote,
  driveFileId: localThenRemote,
  url: filledText,
  markdown: filledText,
  createdAt: lww,
  updatedAt: latest,
} satisfies LyreflyFieldMergePolicy<VisualDevAsset>;

export function mergeLyreflyVisualDevAsset(local: VisualDevAsset, remote: VisualDevAsset): VisualDevAsset {
  return mergeLyreflyRowByPolicy(VISUAL_DEV_ASSET_MERGE_POLICY, local, remote, {
    preferLocal: local.updatedAt >= remote.updatedAt,
  });
}

/**
 * The script moves as a unit — markdown, its parsed blocks and their pacing warnings must come from
 * the same side — so every field follows the side chosen in {@link mergeLyreflyScriptDocument}.
 */
const SCRIPT_DOCUMENT_MERGE_POLICY = {
  id: lww,
  projectId: lww,
  markdown: lww,
  blocks: lww,
  pacingWarnings: lww,
  updatedAt: lww,
} satisfies LyreflyFieldMergePolicy<ScriptDocument>;

/** A filled script beats a blank one regardless of clock; otherwise the newer script wins whole. */
export function mergeLyreflyScriptDocument(local: ScriptDocument, remote: ScriptDocument): ScriptDocument {
  const localBlank = isBlankLyreflyText(local.markdown);
  const remoteBlank = isBlankLyreflyText(remote.markdown);
  const preferLocal =
    localBlank !== remoteBlank ? remoteBlank : local.updatedAt >= remote.updatedAt;
  return mergeLyreflyRowByPolicy(SCRIPT_DOCUMENT_MERGE_POLICY, local, remote, { preferLocal });
}

function mergeMilestones(
  local: ComicProject['milestones'],
  remote: ComicProject['milestones'],
): ComicProject['milestones'] {
  if (!local.length) return remote;
  if (!remote.length) return local;
  const byId = new Map(local.map((m) => [m.id, m] as const));
  for (const m of remote) {
    const prev = byId.get(m.id);
    if (!prev) {
      byId.set(m.id, m);
      continue;
    }
    const complete = prev.complete || m.complete;
    byId.set(m.id, {
      ...prev,
      label: prev.label ?? m.label,
      note: prev.note ?? m.note,
      complete,
      completedAt: complete ? (prev.completedAt ?? m.completedAt) : undefined,
    });
  }
  return [...byId.values()];
}

function mergeStageCompletion(
  local: ComicProject['stageCompletion'],
  remote: ComicProject['stageCompletion'],
): ComicProject['stageCompletion'] {
  const keys = new Set([...Object.keys(local ?? {}), ...Object.keys(remote ?? {})]) as Set<
    keyof NonNullable<ComicProject['stageCompletion']>
  >;
  if (keys.size === 0) return undefined;
  const out: NonNullable<ComicProject['stageCompletion']> = {};
  for (const key of keys) {
    out[key] = Boolean(local?.[key] || remote?.[key]);
  }
  return out;
}

function mergeCharacterPalettes(
  local: ComicProject['characterPalettes'],
  remote: ComicProject['characterPalettes'],
): ComicProject['characterPalettes'] {
  const l = local ?? [];
  const r = remote ?? [];
  if (l.length === 0 && r.length === 0) return local ?? remote;
  const byId = new Map(l.map((p) => [p.id, p] as const));
  for (const palette of r) {
    const prev = byId.get(palette.id);
    if (!prev || palette.updatedAt > prev.updatedAt) {
      byId.set(palette.id, palette);
    }
  }
  return [...byId.values()];
}

/**
 * Every {@link ComicProject} field and how two devices' copies combine. Id lists union so a page,
 * snapshot or art version saved on either device is kept; module flags OR so a module turned on
 * anywhere stays on.
 */
const PROJECT_MERGE_POLICY = {
  id: lww,
  title: filledRequiredText,
  status: lww,
  subtitle: filledText,
  coverRef: localThenRemote,
  modules: (local, remote) => ({
    milestones: local.milestones || remote.milestones,
    visualDev: local.visualDev || remote.visualDev,
    script: local.script || remote.script,
    layout: local.layout || remote.layout,
    archive: local.archive || remote.archive,
  }),
  milestones: mergeMilestones,
  // Page order belongs to the package's layout.json: `applyLyreflyProjectPackageToDb` replaces this
  // with the union of both layouts.
  layoutOrder: lww,
  scriptDocumentId: lww,
  snapshotIds: unionIds,
  // Absent on both sides becomes `[]`, as the package hydrate always wrote it.
  artVersionIds: (local, remote) => unionIds(local ?? [], remote ?? []),
  finalArtVersionId: localThenRemote,
  archiveId: localThenRemote,
  brainstormHtml: filledText,
  stageCompletion: mergeStageCompletion,
  publicSnapshotDriveFileId: localThenRemote,
  distributionPdfDriveFileId: localThenRemote,
  projectFolderId: localThenRemote,
  printSpec: localThenRemote,
  colorPalette: localThenRemote,
  characterPalettes: mergeCharacterPalettes,
  // Last writer wins, unlike `stageCompletion`, so "Start developing" can be undone.
  developingAt: lww,
  mergedIntoId: lww,
  sources: lww,
  pipelineStatus: localThenRemote,
  priorityRank: localThenRemote,
  // `applyLyreflyProjectPackageToDb` derives this from the merged layout.
  pageCount: lww,
  // Credit and series: the newer side's choice, including a deliberate "none" ([] / null). Only a
  // side that never set one (undefined) defers to the other.
  personaIds: preferredUnlessUnset,
  seriesId: preferredUnlessUnset,
  importKey: localThenRemote,
  createdAt: lww,
  updatedAt: latest,
} satisfies LyreflyFieldMergePolicy<ComicProject>;

/** Merge project-level fields after first hydrate (not first-hydrate-only adopt). */
export function mergeLyreflyProjectFields(local: ComicProject, remote: ComicProject): ComicProject {
  return mergeLyreflyRowByPolicy(PROJECT_MERGE_POLICY, local, remote, {
    preferLocal: local.updatedAt >= remote.updatedAt,
  });
}

type ArchiveRow = { id: string; updatedAt?: string };

/** Union of two archive lists by id; the newer edit of a shared row wins. Deletes are filtered after. */
function unionArchiveRows<T extends ArchiveRow>(local: T[], remote: T[]): T[] {
  const byId = new Map(local.map((r) => [r.id, r] as const));
  for (const r of remote) {
    const prev = byId.get(r.id);
    // Rows without a clock predate edit stamps: keep this device's copy.
    if (!prev || (r.updatedAt ?? '') > (prev.updatedAt ?? '')) byId.set(r.id, r);
  }
  return [...byId.values()];
}

function unionDeletedRowIds(
  local: Readonly<Record<string, string>> | undefined,
  remote: Readonly<Record<string, string>> | undefined,
): Record<string, string> | undefined {
  const out: Record<string, string> = { ...local };
  for (const [id, at] of Object.entries(remote ?? {})) {
    if (!out[id] || at > out[id]) out[id] = at;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * The binder keeps this device's identity (`preferLocal`), so its rows land in the archive this
 * device's project points at; the lists union and the delete records union.
 */
const ARCHIVE_MERGE_POLICY = {
  id: lww,
  projectId: lww,
  publishLog: unionArchiveRows,
  pressEntries: unionArchiveRows,
  salesLedger: unionArchiveRows,
  deletedRowIds: unionDeletedRowIds,
} satisfies LyreflyFieldMergePolicy<ComicArchiveBinder>;

/**
 * Row-level union of two archives for the same project. Keeps the local archive's id: two devices
 * that each created an archive before syncing hold different ids for the same binder, and rows
 * must land in the one this device's project points at. A row deleted on either side stays
 * deleted. `remoteLacksLocalRows` says Drive is missing something this device holds, so the
 * caller must queue a push.
 */
export function mergeLyreflyArchive(
  local: ComicArchiveBinder,
  remote: ComicArchiveBinder,
): { archive: ComicArchiveBinder; remoteLacksLocalRows: boolean } {
  const unioned = mergeLyreflyRowByPolicy(ARCHIVE_MERGE_POLICY, local, remote, { preferLocal: true });
  const deletedRowIds = unioned.deletedRowIds ?? {};
  const live = <T extends ArchiveRow>(rows: T[]) => rows.filter((r) => !(r.id in deletedRowIds));
  const archive: ComicArchiveBinder = {
    ...unioned,
    publishLog: live(unioned.publishLog),
    pressEntries: live(unioned.pressEntries),
    salesLedger: live(unioned.salesLedger),
  };

  const remoteRows = new Map<string, string>();
  for (const r of [...remote.publishLog, ...remote.pressEntries, ...remote.salesLedger]) {
    remoteRows.set(r.id, r.updatedAt ?? '');
  }
  const mergedRows = [...archive.publishLog, ...archive.pressEntries, ...archive.salesLedger];
  const remoteLacksLocalRows =
    mergedRows.some((r) => !remoteRows.has(r.id) || (r.updatedAt ?? '') > (remoteRows.get(r.id) ?? '')) ||
    Object.keys(deletedRowIds).some((id) => !remote.deletedRowIds?.[id]);
  return { archive, remoteLacksLocalRows };
}
