import { createLabsTombstoneStore } from '../../shared/drive/labsPortfolioDriveTombstones';
import type { StanzaSong } from '../db/stanzaDb';

/**
 * Songs removed from the library. Without these, a pull brings back a removed song that Drive or
 * another device still lists. A song is known by its Drive file, its YouTube video, or its row id.
 * See [ADR 0006](../../../docs/adr/0006-stanza-drive-backup-merge-and-restore.md).
 */
export const removedDriveSongs = createLabsTombstoneStore({
  storageKey: 'stanza_drive_file_tombstones_v1',
  driveList: 'deletedDriveSourceFileIds',
  idKey: 'fileId',
  max: 500,
});

export const removedYoutubeSongs = createLabsTombstoneStore({
  storageKey: 'stanza_drive_youtube_tombstones_v1',
  driveList: 'deletedYoutubeVideoIds',
  idKey: 'videoId',
  max: 500,
});

/**
 * Rows removed by id, for uploads with no Drive file and no video. The id belongs to one device's
 * row, so another device's own upload of the same recording can still arrive. Naming the recording by
 * size and length would close that, and could remove a different one that happens to match (ADR 0028).
 */
export const removedSongRows = createLabsTombstoneStore({
  storageKey: 'stanza_local_song_tombstones_v1',
  driveList: 'deletedLocalSongIds',
  idKey: 'songId',
  max: 500,
});

export const STANZA_TOMBSTONES = [removedDriveSongs, removedYoutubeSongs, removedSongRows];

type SongKeys = Pick<StanzaSong, 'id'> & Partial<Pick<StanzaSong, 'ytId' | 'driveSourceFileId'>>;

export function recordStanzaSongRemoved({ id, ytId, driveSourceFileId }: SongKeys): void {
  if (driveSourceFileId) removedDriveSongs.record([driveSourceFileId]);
  if (ytId) removedYoutubeSongs.record([ytId]);
  if (!driveSourceFileId && !ytId) removedSongRows.record([id]);
}

/** Someone brought this song back: an undo, an add, a link or a snapshot. Returns whether it was gone. */
export function restoreStanzaSong({ id, ytId, driveSourceFileId }: SongKeys): boolean {
  const wereGone = [
    removedDriveSongs.restore(driveSourceFileId ? [driveSourceFileId] : []),
    removedYoutubeSongs.restore(ytId ? [ytId] : []),
    removedSongRows.restore([id]),
  ];
  return wereGone.some((ids) => ids.size > 0);
}

/** What the merge leaves out, after joining the removals in `envelope`. */
export function stanzaGoneIds(envelope?: object) {
  if (envelope) STANZA_TOMBSTONES.forEach((store) => store.mergeEnvelope(envelope));
  return {
    tombstoneFileIds: removedDriveSongs.goneIds(),
    youtubeTombstoneVideoIds: removedYoutubeSongs.goneIds(),
    localSongTombstoneIds: removedSongRows.goneIds(),
  };
}
