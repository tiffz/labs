import type { StanzaSong } from '../db/stanzaDb';
import { updateStanzaSongRow } from '../db/updateStanzaSongRow';
import { computeStanzaLocalMediaFingerprint } from '../utils/stanzaLocalMediaFingerprint';
import { probeFileAudioDurationSeconds } from '../utils/probeFileAudioDuration';
import { loadDriveFileAsStanzaLocalBlob } from './loadDriveSourceForStanza';

/**
 * True when the row is Drive-linked but this device has not yet downloaded the media bytes.
 * After a Drive metadata pull, rows often have `driveSourceFileId` and markers only.
 *
 * Dual-source songs (`ytId` + uploaded file) still need hydration — do not skip
 * merely because a YouTube id is present.
 */
export function stanzaDriveSongNeedsMediaDownload(
  song: Pick<StanzaSong, 'driveSourceFileId' | 'localAudioBlob'>
): boolean {
  const fileId = song.driveSourceFileId?.trim();
  if (!fileId) return false;
  return !song.localAudioBlob;
}

/** False once the song has its media, or points at a different Drive file than the one downloaded. */
export function stanzaRowStillWantsDriveMedia(
  fresh: Pick<StanzaSong, 'driveSourceFileId' | 'localAudioBlob'>,
  downloadedFileId: string
): boolean {
  return (
    stanzaDriveSongNeedsMediaDownload(fresh) &&
    fresh.driveSourceFileId?.trim() === downloadedFileId
  );
}

/**
 * Download Drive media into `localAudioBlob` for an existing library row.
 * No-op when {@link stanzaDriveSongNeedsMediaDownload} is false.
 *
 * A download takes seconds, so only the media fields go onto the row as it is *now*. Writing back the
 * row read before the download erased every section, BPM and Beat 1 edit made while it ran, and
 * brought back a song deleted meanwhile.
 */
export async function hydrateStanzaDriveSongMedia(opts: {
  row: StanzaSong;
  suggestedTitle?: string | null;
  interactiveOAuth?: boolean;
}): Promise<StanzaSong> {
  const { row, suggestedTitle, interactiveOAuth = true } = opts;
  if (!stanzaDriveSongNeedsMediaDownload(row)) return row;
  const fileId = row.driveSourceFileId!.trim();
  const { blob, title, driveSourceFileId } =
    await loadDriveFileAsStanzaLocalBlob({
      fileId,
      suggestedTitle: suggestedTitle ?? row.title,
      interactiveOAuth,
    });
  const mediaTitle = suggestedTitle?.trim() || title || row.title;
  const probeFile = new File([blob], mediaTitle, {
    type: blob.type || 'audio/mpeg',
  });
  const durationSec = await probeFileAudioDurationSeconds(probeFile);
  const saved = await updateStanzaSongRow(row.id, (fresh) => {
    if (!stanzaRowStillWantsDriveMedia(fresh, fileId)) return fresh;
    return {
      ...fresh,
      // Keep ytId when present (YouTube + uploaded dual-source).
      title: fresh.title === row.title ? mediaTitle : fresh.title,
      localAudioBlob: blob,
      driveSourceFileId,
      localMediaFingerprint:
        fresh.localMediaFingerprint ??
        computeStanzaLocalMediaFingerprint({
          sizeBytes: blob.size,
          durationSec: durationSec ?? undefined,
          fileName: mediaTitle,
        }),
    };
  });
  return saved?.next ?? row;
}
