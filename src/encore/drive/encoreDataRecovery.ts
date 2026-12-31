import type {
  EncorePerformance,
  EncoreSong,
} from '../types';
import { isEmpty, mergeThreeWay } from './mergeThreeWay';

/**
 * Generalized data-loss recovery from history (Drive revisions + local pre-sync snapshots).
 *
 * The "Because of You" incident (ADR 0019) was an exercise-answer loss, but the same root cause —
 * a sparser copy overwriting a richer one during sync — can wipe *any* repertoire content: whole
 * songs, media/file references, misc resources, lyrics, journals, and logged performances. Every
 * historical snapshot deserializes the full repertoire, so one generic scan can take the last copy
 * of each entity, fill its gaps from older ones, and offer back exactly what is missing now.
 *
 * Guiding invariant (identical to the answer-recovery engine): **restore can only ever ADD content
 * the user no longer has; it never downgrades or overwrites something present locally.** Selection
 * is per song, per category, so an intentional delete is opt-in, never silently re-applied.
 */

/** One historical copy of the repertoire (a Drive revision or a local undo snapshot). */
export type RepertoireHistorySnapshot = {
  /** `rev:<driveRevisionId>` or `local:<createdAtMs>` — for provenance only. */
  sourceId: string;
  modifiedTime?: string;
  songs: EncoreSong[];
  performances: EncorePerformance[];
};

/** Per-song recoverable content categories, each a single per-(song,category) toggle in the UI. */
export type RecoveryCategory =
  | 'song'
  | 'exerciseAnswers'
  | 'mediaRefs'
  | 'miscResources'
  | 'lyrics'
  | 'journal'
  | 'deletedPerformances';

export type RecoveryDelta = {
  category: RecoveryCategory;
  /** Discrete items restore would add (answers, links/attachments, resources, performances). */
  count: number;
  /** Short human chip label, e.g. "3 media links", "9 answers", "lyrics", "2 performances". */
  label: string;
};

export type SongRecoveryEntry = {
  songId: string;
  title: string;
  artist?: string;
  /** The whole song row is gone locally and would be recreated from history. */
  songMissingLocally: boolean;
  /** modifiedTime of the last version that holds what is missing here (for "found a copy from …" provenance). */
  sourceModifiedTime?: string;
  /** Recoverable categories for this song (only those where history adds content). */
  deltas: RecoveryDelta[];
  /** The song as it is here, or as it was last when it is gone. */
  lastSong: EncoreSong;
  /** All that this version and older ones hold together. A restore copies from it what somebody ticked. */
  recoveredSong: EncoreSong;
  /** Logged performances for this song that are missing locally and would be recreated. */
  recoveredPerformances: EncorePerformance[];
  /** Total discrete recoverable items across all categories (for sorting + summary copy). */
  totalRecoverable: number;
};

type FieldCategory = Exclude<RecoveryCategory, 'song' | 'deletedPerformances'>;

/** Song fields each category owns — used by {@link buildSongRestore} to apply only chosen categories. */
const CATEGORY_SONG_FIELDS: Record<FieldCategory, (keyof EncoreSong)[]> = {
  exerciseAnswers: ['practiceExerciseRuns'],
  mediaRefs: [
    'referenceLinks',
    'backingLinks',
    'attachments',
    'recordingDriveFileIds',
    'youtubeVideoId',
    'spotifyTrackId',
  ],
  miscResources: ['miscResources'],
  lyrics: ['lyricsSourceGenius'],
  journal: ['journalMarkdown'],
};

/** Add to `song` what only `older` has. What `song` has stands. */
const withContentOf = (song: EncoreSong, older: EncoreSong): EncoreSong =>
  mergeThreeWay(undefined, song, older, { stands: 'mine' }).merged;

/** For a sort: the later clock first. What has none comes last. */
const laterFirst = (a: string | undefined, b: string | undefined) => (b ?? '').localeCompare(a ?? '');

/** How many exercise fields hold somebody's words. */
function answerCount(song: EncoreSong): number {
  const texts = (song.practiceExerciseRuns ?? []).flatMap((run): (string | undefined)[] => {
    if (run.kind === 'characterNineQuestions') return run.answers ?? [];
    if (run.kind === 'lyricsSectionNarrative') return (run.sections ?? []).map((section) => section.narrative);
    return [...(run.sections ?? []).flatMap((section) => section.lines ?? []), ...(run.lines ?? [])].map(
      (line) => line.rewrite,
    );
  });
  return texts.filter((text) => !isEmpty(text)).length;
}

function mediaRefCount(song: EncoreSong): number {
  return (
    (song.referenceLinks?.length ?? 0) +
    (song.backingLinks?.length ?? 0) +
    (song.attachments?.length ?? 0) +
    (song.recordingDriveFileIds?.length ?? 0) +
    (song.youtubeVideoId ? 1 : 0) +
    (song.spotifyTrackId ? 1 : 0)
  );
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function buildDeltas(current: EncoreSong, recovered: EncoreSong): RecoveryDelta[] {
  const deltas: RecoveryDelta[] = [];

  const answerGain = answerCount(recovered) - answerCount(current);
  if (answerGain > 0) {
    deltas.push({ category: 'exerciseAnswers', count: answerGain, label: pluralize(answerGain, 'answer') });
  }

  const mediaGain = mediaRefCount(recovered) - mediaRefCount(current);
  if (mediaGain > 0) {
    deltas.push({ category: 'mediaRefs', count: mediaGain, label: pluralize(mediaGain, 'media link') });
  }

  const miscGain = (recovered.miscResources?.length ?? 0) - (current.miscResources?.length ?? 0);
  if (miscGain > 0) {
    deltas.push({ category: 'miscResources', count: miscGain, label: pluralize(miscGain, 'resource') });
  }

  if (isEmpty(current.lyricsSourceGenius) && !isEmpty(recovered.lyricsSourceGenius)) {
    deltas.push({ category: 'lyrics', count: 1, label: 'lyrics' });
  }
  if (isEmpty(current.journalMarkdown) && !isEmpty(recovered.journalMarkdown)) {
    deltas.push({ category: 'journal', count: 1, label: 'journal' });
  }

  return deltas;
}

/**
 * Put together, per song, what is here now with all history, and report which categories have
 * recoverable content. The last version of a song or a performance counts, and what only older ones have
 * is a category of its own. A song is included when it is missing locally, has a recoverable field
 * category, or has logged performances missing locally. Sorted by most recoverable first.
 */
export function buildDataRecoveryPlan(
  current: { songs: EncoreSong[]; performances: EncorePerformance[] },
  snapshots: RepertoireHistorySnapshot[],
): SongRecoveryEntry[] {
  const currentSongById = new Map(current.songs.map((s) => [s.id, s] as const));
  const currentPerfIds = new Set(current.performances.map((p) => p.id));

  // The clock of a row says how new it is. Of two that are the same age, the one from the later file counts.
  const versions = [...snapshots].sort((a, b) => laterFirst(a.modifiedTime, b.modifiedTime));

  const songIds = new Set<string>(currentSongById.keys());
  for (const snap of versions) for (const s of snap.songs) songIds.add(s.id);

  const lostPerformances = new Map<string, EncorePerformance>();
  for (const snap of versions) {
    for (const perf of snap.performances) {
      if (currentPerfIds.has(perf.id)) continue;
      // Skip performances logged against an original. Their `songId` is an ORIGINALS id, so
      // bucketing them here would synthesize a phantom `songs` row under that id — putting the
      // same id in both tables and breaking the disjoint-id-space invariant `subjectKind` relies
      // on. Worse, deleting that phantom song would cascade-delete the original's performances.
      if (perf.subjectKind === 'original') continue;
      const known = lostPerformances.get(perf.id);
      if (!known || laterFirst(known.updatedAt, perf.updatedAt) > 0) lostPerformances.set(perf.id, perf);
    }
  }
  for (const perf of lostPerformances.values()) songIds.add(perf.songId);

  const entries: SongRecoveryEntry[] = [];

  for (const songId of songIds) {
    const currentSong = currentSongById.get(songId);

    // Collect historical copies with provenance, the last one first.
    const historical = versions
      .map((snap) => ({ snap, song: snap.songs.find((s) => s.id === songId) }))
      .filter((h): h is { snap: RepertoireHistorySnapshot; song: EncoreSong } => Boolean(h.song))
      .sort((a, b) => laterFirst(a.song.updatedAt, b.song.updatedAt));

    // A song id that only came from a deleted performance has no row to reconstruct.
    const lastSong = currentSong ?? historical[0]?.song ?? minimalSongRow(songId);
    let recoveredSong = lastSong;
    let sourceModifiedTime: string | undefined;
    for (const { snap, song } of historical) {
      recoveredSong = withContentOf(recoveredSong, song);
      if (!currentSong || buildDeltas(lastSong, recoveredSong).length > 0) sourceModifiedTime ??= snap.modifiedTime;
    }

    const deltas = buildDeltas(lastSong, recoveredSong);
    if (!currentSong && historical.length > 0) deltas.unshift({ category: 'song', count: 1, label: 'song' });

    const recoveredPerformances = [...lostPerformances.values()].filter((perf) => perf.songId === songId);
    if (recoveredPerformances.length > 0) {
      deltas.push({
        category: 'deletedPerformances',
        count: recoveredPerformances.length,
        label: pluralize(recoveredPerformances.length, 'performance'),
      });
    }

    if (deltas.length === 0) continue;

    entries.push({
      songId,
      title: recoveredSong.title?.trim() || 'Untitled song',
      artist: recoveredSong.artist?.trim() || undefined,
      songMissingLocally: !currentSong,
      sourceModifiedTime,
      deltas,
      lastSong,
      recoveredSong,
      recoveredPerformances,
      totalRecoverable: deltas.reduce((acc, d) => acc + d.count, 0),
    });
  }

  return entries.sort((a, b) => b.totalRecoverable - a.totalRecoverable);
}

function minimalSongRow(songId: string): EncoreSong {
  const now = new Date().toISOString();
  return {
    id: songId,
    title: 'Untitled song',
    artist: '',
    journalMarkdown: '',
    createdAt: now,
    updatedAt: now,
  } as EncoreSong;
}

/** `song` with the fields of these categories filled up from `other`. What `song` has stands. */
function fillFields(song: EncoreSong, other: EncoreSong, categories: FieldCategory[]): EncoreSong {
  const both = withContentOf(song, other);
  const fields = categories.flatMap((category) => CATEGORY_SONG_FIELDS[category]).filter((field) => both[field] !== undefined);
  return { ...song, ...Object.fromEntries(fields.map((field) => [field, both[field]])) };
}

/**
 * Build the song row to persist for a restore. A deleted song comes back as it was last, and gets from
 * older versions **only** what is selected. The live song may have changed since the scan, and what it
 * holds now stays. `deletedPerformances` is handled separately by the caller. Returns `undefined` when
 * there is nothing to do for the row (e.g. the user only ticked performances of a song that is still here).
 */
export function buildSongRestore(
  entry: SongRecoveryEntry,
  liveSong: EncoreSong | undefined,
  selectedCategories: RecoveryCategory[],
): EncoreSong | undefined {
  const fieldCategories = selectedCategories.filter((c): c is FieldCategory => c in CATEGORY_SONG_FIELDS);
  if (!liveSong) {
    // Whatever comes back of a deleted song needs the song, its performances too.
    return selectedCategories.length > 0 ? fillFields(entry.lastSong, entry.recoveredSong, fieldCategories) : undefined;
  }
  // Another device can have brought the song back since the scan.
  const isSongWanted = selectedCategories.includes('song');
  if (!isSongWanted && fieldCategories.length === 0) return undefined;
  const start = isSongWanted
    ? fillFields(liveSong, entry.lastSong, Object.keys(CATEGORY_SONG_FIELDS) as FieldCategory[])
    : liveSong;
  return fillFields(start, entry.recoveredSong, fieldCategories);
}
