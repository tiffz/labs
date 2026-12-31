import type { RepertoireExtrasRow, Saves } from '../db/encoreDb';
import type { EncoreDriveContentIndex } from './encoreDriveContentIndex';
import {
  derivePlaylistImportTagsFromFilters,
  normalizeExcludedRepertoireFieldIds,
  normalizeSavedSearchFilterValues,
} from '../repertoire/repertoireSavedSearchFilter';
import type {
  EncoreDriveUploadFolderKind,
  EncoreDriveUploadFolderOverrideLabels,
  EncoreDriveUploadFolderOverrides,
  EncorePerformance,
  EncoreRepertoireSavedSearch,
  EncoreSong,
  EncoreTableUiBundle,
  RepertoireWirePayload,
} from '../types';

const DRIVE_UPLOAD_FOLDER_KINDS = new Set<EncoreDriveUploadFolderKind>([
  'performances',
  'charts',
  'referenceTracks',
  'backingTracks',
  'takes',
  'misc',
]);

function parseDriveUploadFolderOverrides(raw: unknown): EncoreDriveUploadFolderOverrides | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const out: EncoreDriveUploadFolderOverrides = {};
  for (const key of DRIVE_UPLOAD_FOLDER_KINDS) {
    const v = o[key];
    if (typeof v === 'string' && v.trim()) out[key] = v.trim();
  }
  return Object.keys(out).length ? out : undefined;
}

function parseDriveUploadFolderOverrideLabels(raw: unknown): EncoreDriveUploadFolderOverrideLabels | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const out: EncoreDriveUploadFolderOverrideLabels = {};
  for (const key of DRIVE_UPLOAD_FOLDER_KINDS) {
    const v = o[key];
    if (typeof v === 'string' && v.trim()) out[key] = v.trim();
  }
  return Object.keys(out).length ? out : undefined;
}

function parseRepertoireSavedSearches(raw: unknown): EncoreRepertoireSavedSearch[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: EncoreRepertoireSavedSearch[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const id = typeof o.id === 'string' ? o.id.trim() : '';
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    // Not the time of reading: then the search would look changed at every sync.
    const updatedAt = typeof o.updatedAt === 'string' ? o.updatedAt.trim() : '';
    if (!id || !name) continue;
    const searchQuery = typeof o.searchQuery === 'string' ? o.searchQuery : '';
    const visibleFieldIds = Array.isArray(o.visibleFieldIds)
      ? (o.visibleFieldIds as unknown[]).filter((x): x is string => typeof x === 'string')
      : [];
    const filterValues: Record<string, string[]> = {};
    if (o.filterValues && typeof o.filterValues === 'object' && !Array.isArray(o.filterValues)) {
      for (const [k, v] of Object.entries(o.filterValues as Record<string, unknown>)) {
        if (!k) continue;
        if (Array.isArray(v)) filterValues[k] = v.filter((x): x is string => typeof x === 'string');
      }
    }
    const normalizedFilters = normalizeSavedSearchFilterValues(filterValues);
    const excludedFieldIds = normalizeExcludedRepertoireFieldIds(
      Array.isArray(o.excludedFieldIds)
        ? (o.excludedFieldIds as unknown[]).filter((x): x is string => typeof x === 'string')
        : undefined,
    );
    const spotifyPlaylistId =
      typeof o.spotifyPlaylistId === 'string' ? o.spotifyPlaylistId.trim() || undefined : undefined;
    const tagRaw = o.playlistImportTags;
    let playlistImportTags =
      Array.isArray(tagRaw) && tagRaw.length > 0
        ? tagRaw.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean)
        : undefined;
    if (!playlistImportTags?.length) {
      playlistImportTags = derivePlaylistImportTagsFromFilters(normalizedFilters, excludedFieldIds);
    }
    out.push({
      id,
      name,
      updatedAt,
      searchQuery,
      visibleFieldIds,
      filterValues: normalizedFilters,
      excludedFieldIds: excludedFieldIds.length > 0 ? excludedFieldIds : undefined,
      spotifyPlaylistId,
      playlistImportTags: playlistImportTags?.length ? playlistImportTags : undefined,
    });
  }
  return out.length > 0 ? out : undefined;
}

export function defaultRepertoireExtrasRow(iso: string): RepertoireExtrasRow {
  return { id: 'default', venueCatalog: [], milestoneTemplate: [], updatedAt: iso };
}

/** With this check, a new field does not compile until it is read, sent and kept. A sync would drop it. */
type EveryFieldOf<T> = { [K in keyof Required<T>]: T[K] | undefined };

export function parseRepertoireWire(json: string): RepertoireWirePayload {
  const data = JSON.parse(json) as Partial<RepertoireWirePayload>;
  if (data.version !== 1 || !Array.isArray(data.songs) || !Array.isArray(data.performances)) {
    throw new Error('Invalid repertoire_data.json');
  }
  const exportedAt = data.exportedAt ?? new Date().toISOString();
  const known = {
    version: 1 as const,
    exportedAt,
    saves: parseSaves(data.saves),
    songs: data.songs as EncoreSong[],
    performances: data.performances as EncorePerformance[],
    venueCatalog: Array.isArray(data.venueCatalog) ? data.venueCatalog : undefined,
    milestoneTemplate: Array.isArray(data.milestoneTemplate) ? data.milestoneTemplate : undefined,
    ownerDisplayName: typeof data.ownerDisplayName === 'string' ? data.ownerDisplayName : undefined,
    currentlyLearningSpotifyPlaylistId:
      typeof data.currentlyLearningSpotifyPlaylistId === 'string'
        ? data.currentlyLearningSpotifyPlaylistId.trim() || undefined
        : undefined,
    lastSyncedLearningPlaylistTrackIds: Array.isArray(data.lastSyncedLearningPlaylistTrackIds)
      ? (data.lastSyncedLearningPlaylistTrackIds as unknown[])
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim())
      : undefined,
    repertoireSpotifySyncPerformedOnly:
      typeof data.repertoireSpotifySyncPerformedOnly === 'boolean'
        ? data.repertoireSpotifySyncPerformedOnly
        : undefined,
    repertoireSavedSearches: parseRepertoireSavedSearches(data.repertoireSavedSearches),
    tableUi: parseTableUiBundle(data.tableUi),
    driveUploadFolderOverrides: parseDriveUploadFolderOverrides(data.driveUploadFolderOverrides),
    driveUploadFolderOverrideLabels: parseDriveUploadFolderOverrideLabels(data.driveUploadFolderOverrideLabels),
    driveContentIndex: parseDriveContentIndex(data.driveContentIndex),
    deletedExerciseRunIds: parseStringIdArray(data.deletedExerciseRunIds),
    deletedSongIds: parseDeleteRecords(data.deletedSongIds, exportedAt),
    deletedPerformanceIds: parseDeleteRecords(data.deletedPerformanceIds, exportedAt),
    deletedOriginalIds: parseDeleteRecords(data.deletedOriginalIds, exportedAt),
  } satisfies EveryFieldOf<Omit<RepertoireWirePayload, 'laterFields'>>;
  const later = Object.entries(data).filter(([key]) => !(key in known));
  return { ...known, laterFields: later.length > 0 ? Object.fromEntries(later) : undefined };
}

/** Older code writes the file without this field. */
function parseSaves(raw: unknown): Saves | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, number] => typeof entry[1] === 'number'));
}

/** Delete records, `id -> deletedAt`. The first files had ids only: those count from when the file was written. */
function parseDeleteRecords(raw: unknown, writtenAt: string): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const records = Object.entries(Array.isArray(raw) ? Object.fromEntries(raw.map((id) => [id, writtenAt])) : raw)
    .map(([id, at]): [string, unknown] => [id.trim(), typeof at === 'string' ? at.trim() : at])
    .filter((entry): entry is [string, string] => entry[0] !== '' && typeof entry[1] === 'string' && entry[1] !== '');
  return records.length > 0 ? Object.fromEntries(records) : undefined;
}

/** Parse a wire string-id list (tombstones): trim, drop blanks, or `undefined` when absent/empty. */
function parseStringIdArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = (raw as unknown[])
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .map((x) => x.trim());
  return out.length > 0 ? out : undefined;
}

function parseDriveContentIndex(raw: unknown): EncoreDriveContentIndex | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const out: EncoreDriveContentIndex = {};
  for (const [key, value] of Object.entries(o)) {
    if (!key.trim() || !value || typeof value !== 'object' || Array.isArray(value)) continue;
    const entry = value as Record<string, unknown>;
    const driveFileId = typeof entry.driveFileId === 'string' ? entry.driveFileId.trim() : '';
    const mediaFileId = typeof entry.mediaFileId === 'string' ? entry.mediaFileId.trim() : '';
    const name = typeof entry.name === 'string' ? entry.name : '';
    if (!driveFileId || !mediaFileId) continue;
    const sampleLabels = Array.isArray(entry.sampleLabels)
      ? (entry.sampleLabels as unknown[]).filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
    out[key] = { driveFileId, mediaFileId, name: name || 'Untitled', sampleLabels };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function parseTableUiBundle(raw: unknown): EncoreTableUiBundle | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const repertoire = parseMrtPrefs(o.repertoire);
  const performances = parseMrtPrefs(o.performances);
  if (!repertoire && !performances) return undefined;
  return { repertoire, performances };
}

function parseMrtPrefs(raw: unknown): EncoreTableUiBundle['repertoire'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const columnVisibility =
    o.columnVisibility && typeof o.columnVisibility === 'object' && !Array.isArray(o.columnVisibility)
      ? (o.columnVisibility as Record<string, boolean>)
      : undefined;
  const columnOrder = Array.isArray(o.columnOrder)
    ? (o.columnOrder as string[]).filter((x) => typeof x === 'string')
    : undefined;
  const sorting = Array.isArray(o.sorting)
    ? (o.sorting as unknown[])
        .filter(
          (s): s is { id: string; desc: boolean } =>
            Boolean(s) &&
            typeof s === 'object' &&
            typeof (s as { id?: unknown }).id === 'string' &&
            typeof (s as { desc?: unknown }).desc === 'boolean',
        )
    : undefined;
  if (!columnVisibility && !columnOrder?.length && !sorting?.length) return undefined;
  return { columnVisibility, columnOrder, sorting };
}

export function serializeRepertoireWire({ laterFields, ...known }: RepertoireWirePayload): string {
  return JSON.stringify({ ...laterFields, ...known });
}

export function buildWireFromTables(
  songs: EncoreSong[],
  performances: EncorePerformance[],
  extras: RepertoireExtrasRow,
): RepertoireWirePayload {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    songs,
    performances,
    venueCatalog: extras.venueCatalog,
    milestoneTemplate: extras.milestoneTemplate,
    ownerDisplayName: extras.ownerDisplayName,
    currentlyLearningSpotifyPlaylistId: extras.currentlyLearningSpotifyPlaylistId,
    lastSyncedLearningPlaylistTrackIds: extras.lastSyncedLearningPlaylistTrackIds,
    repertoireSpotifySyncPerformedOnly: extras.repertoireSpotifySyncPerformedOnly,
    repertoireSavedSearches: extras.repertoireSavedSearches,
    tableUi: extras.tableUi,
    driveUploadFolderOverrides: extras.driveUploadFolderOverrides,
    driveUploadFolderOverrideLabels: extras.driveUploadFolderOverrideLabels,
    driveContentIndex: extras.driveContentIndex,
    deletedExerciseRunIds:
      extras.deletedExerciseRunIds && extras.deletedExerciseRunIds.length > 0
        ? [...extras.deletedExerciseRunIds]
        : undefined,
    deletedSongIds: nonEmptyTombstones(extras.deletedSongIds),
    deletedPerformanceIds: nonEmptyTombstones(extras.deletedPerformanceIds),
    deletedOriginalIds: nonEmptyTombstones(extras.deletedOriginalIds),
    laterFields: extras.laterFields,
  } satisfies EveryFieldOf<Omit<RepertoireWirePayload, 'saves'>>;
}

/** Derive `repertoireExtras` row from a parsed wire payload (used after pull). */
export function repertoireExtrasFromWire(wire: RepertoireWirePayload): RepertoireExtrasRow {
  const fromPerformances = [...new Set(wire.performances.map((p) => p.venueTag.trim()).filter(Boolean))].sort(
    (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }),
  );
  return {
    id: 'default',
    // Only a file from before the catalog lacks it. An empty one means that somebody emptied it.
    venueCatalog: wire.venueCatalog ?? fromPerformances,
    milestoneTemplate: wire.milestoneTemplate ?? [],
    ownerDisplayName: wire.ownerDisplayName?.trim() || undefined,
    currentlyLearningSpotifyPlaylistId: wire.currentlyLearningSpotifyPlaylistId?.trim() || undefined,
    lastSyncedLearningPlaylistTrackIds:
      wire.lastSyncedLearningPlaylistTrackIds && wire.lastSyncedLearningPlaylistTrackIds.length > 0
        ? [...wire.lastSyncedLearningPlaylistTrackIds]
        : undefined,
    repertoireSpotifySyncPerformedOnly:
      typeof wire.repertoireSpotifySyncPerformedOnly === 'boolean'
        ? wire.repertoireSpotifySyncPerformedOnly
        : undefined,
    repertoireSavedSearches: wire.repertoireSavedSearches,
    tableUi: wire.tableUi,
    driveUploadFolderOverrides: wire.driveUploadFolderOverrides,
    driveUploadFolderOverrideLabels: wire.driveUploadFolderOverrideLabels,
    driveContentIndex: wire.driveContentIndex,
    deletedExerciseRunIds:
      wire.deletedExerciseRunIds && wire.deletedExerciseRunIds.length > 0
        ? [...wire.deletedExerciseRunIds]
        : undefined,
    deletedSongIds: nonEmptyTombstones(wire.deletedSongIds),
    deletedPerformanceIds: nonEmptyTombstones(wire.deletedPerformanceIds),
    deletedOriginalIds: nonEmptyTombstones(wire.deletedOriginalIds),
    laterFields: wire.laterFields,
    updatedAt: wire.exportedAt,
  } satisfies EveryFieldOf<RepertoireExtrasRow>;
}

/** Shallow-copy a tombstone map, or `undefined` when absent/empty. */
function nonEmptyTombstones(
  map: Record<string, string> | undefined,
): Record<string, string> | undefined {
  return map && Object.keys(map).length > 0 ? { ...map } : undefined;
}
