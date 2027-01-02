/**
 * Non-destructive 3-way merge for tiled LyreflyCanvasDoc manifests (ADR 0033 B2).
 *
 * Guarantees:
 *  - Layers merge by stable id, respecting `deletedAt` tombstones.
 *  - Disjoint tile edits within the same layer auto-merge cleanly via
 *    `(contentHash, baseContentHash, updatedAt)` and keep `empty: true` erased tiles erased.
 *  - When BOTH devices edited the SAME `(layerId, tx, ty)` from the same base to
 *    different `contentHash` values, neither artist's strokes are dropped: the remote
 *    layer is forked into a sibling layer (`"{name} (other device)"`) referencing the
 *    remote's immutable tile `driveFileId`s.
 *  - Vector panels and speech bubbles merge by stable id + `updatedAt` + `deletedVectorIds`.
 */
import type {
  CanvasLayerSpec,
  ComicPanelFrame,
  ComicSpeechBubble,
  LyreflyCanvasDoc,
  TileDriveRef,
} from '../types';

export interface CanvasMergeResult {
  doc: LyreflyCanvasDoc;
  forkedLayerIds: string[];
  remoteHasNewerTiles: boolean;
}

function mergeDeletedVectorIds(
  local: Record<string, string> | undefined,
  remote: Record<string, string> | undefined,
): Record<string, string> | undefined {
  const out: Record<string, string> = { ...local };
  for (const [id, at] of Object.entries(remote ?? {})) {
    if (!out[id] || at > out[id]) out[id] = at;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function mergeVectorItems<T extends { id: string; updatedAt?: string }>(
  local: readonly T[] | undefined,
  remote: readonly T[] | undefined,
  deletedIds: Record<string, string> | undefined,
): T[] | undefined {
  if (!local && !remote) return undefined;
  const byId = new Map<string, T>();
  for (const item of local ?? []) byId.set(item.id, item);
  for (const item of remote ?? []) {
    const prev = byId.get(item.id);
    if (!prev || (item.updatedAt ?? '') > (prev.updatedAt ?? '')) {
      byId.set(item.id, item);
    }
  }
  const tombstones = deletedIds ?? {};
  return [...byId.values()].filter((item) => {
    const deletedAt = tombstones[item.id];
    if (!deletedAt) return true;
    return (item.updatedAt ?? '') > deletedAt;
  });
}

function mergeTileRefsForLayer(
  localRefs: Record<string, TileDriveRef>,
  remoteRefs: Record<string, TileDriveRef>,
): { merged: Record<string, TileDriveRef>; hasConflict: boolean; tookRemote: boolean } {
  const allKeys = new Set([...Object.keys(localRefs), ...Object.keys(remoteRefs)]);
  const merged: Record<string, TileDriveRef> = {};
  let hasConflict = false;
  let tookRemote = false;

  for (const key of allKeys) {
    const l = localRefs[key];
    const r = remoteRefs[key];
    if (l && !r) {
      merged[key] = l;
      continue;
    }
    if (!l && r) {
      merged[key] = r;
      tookRemote = true;
      continue;
    }
    if (!l || !r) continue;

    if (l.contentHash === r.contentHash) {
      // Identical pixels: preserve whichever side already uploaded its immutable driveFileId.
      merged[key] = {
        ...l,
        version: Math.max(l.version, r.version),
        driveFileId: l.driveFileId ?? r.driveFileId,
        updatedAt: l.updatedAt >= r.updatedAt ? l.updatedAt : r.updatedAt,
      };
      continue;
    }

    // Check 3-way ancestry via baseContentHash so disjoint sequential edits auto-merge.
    if (r.baseContentHash && r.baseContentHash === l.contentHash) {
      merged[key] = r;
      tookRemote = true;
      continue;
    }
    if (l.baseContentHash && l.baseContentHash === r.contentHash) {
      merged[key] = l;
      continue;
    }

    // True concurrent conflict on the exact same tile! Keep local on this layer and flag
    // so caller forks the remote layer as a non-destructive sibling layer.
    merged[key] = l;
    hasConflict = true;
  }

  return { merged, hasConflict, tookRemote };
}

export function mergeLyreflyCanvasDoc(
  local: LyreflyCanvasDoc,
  remote: LyreflyCanvasDoc,
): CanvasMergeResult {
  const localById = new Map(local.layers.map((l) => [l.id, l] as const));
  const remoteById = new Map(remote.layers.map((l) => [l.id, l] as const));
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const l of local.layers) {
    seen.add(l.id);
    orderedIds.push(l.id);
  }
  for (const r of remote.layers) {
    if (!seen.has(r.id)) {
      seen.add(r.id);
      orderedIds.push(r.id);
    }
  }

  const mergedLayers: CanvasLayerSpec[] = [];
  const forkedLayerIds: string[] = [];
  let remoteHasNewerTiles = false;

  for (const id of orderedIds) {
    const l = localById.get(id);
    const r = remoteById.get(id);
    if (l && !r) {
      mergedLayers.push(l);
      continue;
    }
    if (!l && r) {
      mergedLayers.push(r);
      if (!r.deletedAt && r.tileRefs && Object.keys(r.tileRefs).length > 0) {
        remoteHasNewerTiles = true;
      }
      continue;
    }
    if (!l || !r) continue;

    // Tombstone beats older edit; newer un-deleted edit beats older tombstone.
    const lUpdated = l.updatedAt ?? '';
    const rUpdated = r.updatedAt ?? '';
    const newerMeta = rUpdated > lUpdated ? r : l;

    const deletedVectorIds = mergeDeletedVectorIds(l.deletedVectorIds, r.deletedVectorIds);
    const panels = mergeVectorItems<ComicPanelFrame>(l.panels, r.panels, deletedVectorIds);
    const bubbles = mergeVectorItems<ComicSpeechBubble>(l.bubbles, r.bubbles, deletedVectorIds);

    if (l.kind === 'raster' && r.kind === 'raster') {
      const tileMerge = mergeTileRefsForLayer(l.tileRefs ?? {}, r.tileRefs ?? {});
      if (tileMerge.tookRemote) remoteHasNewerTiles = true;
      mergedLayers.push({
        ...newerMeta,
        tileRefs: tileMerge.merged,
        deletedAt: l.deletedAt && r.deletedAt
          ? (l.deletedAt >= r.deletedAt ? l.deletedAt : r.deletedAt)
          : (l.deletedAt && l.deletedAt >= rUpdated)
            ? l.deletedAt
            : (r.deletedAt && r.deletedAt >= lUpdated)
              ? r.deletedAt
              : undefined,
      });

      if (tileMerge.hasConflict && !r.deletedAt) {
        const conflictSig = Object.entries(r.tileRefs ?? {})
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}:${v.contentHash}`)
          .join('|');
        let h = 2166136261;
        const seed = `${r.id}|${r.updatedAt ?? remote.updatedAt}|${conflictSig}`;
        for (let i = 0; i < seed.length; i += 1) {
          h ^= seed.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        const forkSuffix = (h >>> 0).toString(16).padStart(8, '0');
        const forkId = `${r.id}-fork-${forkSuffix}`;
        if (!seen.has(forkId)) {
          seen.add(forkId);
          forkedLayerIds.push(forkId);
          remoteHasNewerTiles = true;
          mergedLayers.push({
            ...structuredClone(r),
            id: forkId,
            name: `${r.name} (other device)`,
            isReference: false,
          });
        }
      }
      continue;
    }

    mergedLayers.push({
      ...newerMeta,
      panels,
      bubbles,
      deletedVectorIds,
      deletedAt: l.deletedAt && r.deletedAt
        ? (l.deletedAt >= r.deletedAt ? l.deletedAt : r.deletedAt)
        : (l.deletedAt && l.deletedAt >= rUpdated)
          ? l.deletedAt
          : (r.deletedAt && r.deletedAt >= lUpdated)
            ? r.deletedAt
            : undefined,
    });
  }

  const preferRemoteComposite =
    (remote.compositeUpdatedAt ?? '') > (local.compositeUpdatedAt ?? '');
  const useLocalComposite = !preferRemoteComposite && Boolean(local.compositeHash);

  const newerDoc = remote.updatedAt > local.updatedAt ? remote : local;
  const olderDoc = remote.updatedAt > local.updatedAt ? local : remote;

  return {
    doc: {
      ...newerDoc,
      schemaVersion: 1,
      clipToPanels: newerDoc.clipToPanels ?? olderDoc.clipToPanels,
      layers: mergedLayers,
      compositeHash: useLocalComposite ? local.compositeHash : remote.compositeHash,
      compositeDriveFileId: useLocalComposite
        ? (local.compositeHash === remote.compositeHash
          ? (local.compositeDriveFileId ?? remote.compositeDriveFileId)
          : local.compositeDriveFileId)
        : remote.compositeDriveFileId,
      compositeUpdatedAt: useLocalComposite ? local.compositeUpdatedAt : remote.compositeUpdatedAt,
      updatedAt: local.updatedAt >= remote.updatedAt ? local.updatedAt : remote.updatedAt,
    },
    forkedLayerIds,
    remoteHasNewerTiles,
  };
}
