import type { StanzaStemTrack } from '../db/stanzaDb';
import type { StanzaStemDriveRow } from '../drive/stanzaDriveEnvelope';

type StemLike = StanzaStemTrack | StanzaStemDriveRow;

function emptyStemBlob(): Blob {
  return new Blob([], { type: 'application/octet-stream' });
}

function pickStemBlob(local: StanzaStemTrack | undefined, remote: StemLike | undefined): Blob {
  const localBlob = local?.localBlob;
  if (localBlob && localBlob.size > 0) return localBlob;
  const remoteBlob = remote && 'localBlob' in remote ? remote.localBlob : undefined;
  if (remoteBlob && remoteBlob.size > 0) return remoteBlob;
  return localBlob ?? remoteBlob ?? emptyStemBlob();
}

/**
 * Union mix-layer rows by stem id. Keeps local blobs when present; always carries forward
 * remote `driveFileId` metadata so other devices can hydrate bytes from `stem_audio/`.
 * Names, levels and order come from the remote side unless `preferLocal`; file ids always do.
 */
export function mergeStanzaStemTracks(
  localStems: StanzaStemTrack[] | undefined,
  remoteStems: StemLike[] | undefined,
  opts?: { preferLocal?: boolean },
): StanzaStemTrack[] | undefined {
  const localById = new Map((localStems ?? []).map((s) => [s.id, s]));
  const remoteById = new Map((remoteStems ?? []).map((s) => [s.id, s]));
  const [top, under] = opts?.preferLocal ? [localById, remoteById] : [remoteById, localById];
  const out: StanzaStemTrack[] = [];

  for (const id of new Set([...top.keys(), ...under.keys()])) {
    const local = localById.get(id);
    const remote = remoteById.get(id);
    // A layer only this device lists needs audio somewhere, or there is nothing to play.
    if (!remote && !local?.localBlob?.size && !local?.driveFileId?.trim()) continue;
    const a = top.get(id);
    const b = under.get(id);
    out.push({
      id,
      label: a?.label || b?.label || 'Layer',
      muted: a?.muted ?? b?.muted,
      gain: a?.gain ?? b?.gain,
      driveFileId: remote?.driveFileId ?? local?.driveFileId,
      driveStemBytesFingerprint:
        remote?.driveStemBytesFingerprint ?? local?.driveStemBytesFingerprint,
      localBlob: pickStemBlob(local, remote),
    });
  }

  return out.length > 0 ? out : undefined;
}
