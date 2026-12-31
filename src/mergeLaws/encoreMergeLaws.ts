import type { RepertoireExtrasRow } from '../encore/db/encoreDb';
import {
  mergePerformancePreservingVideos,
  mergePerformanceRecords,
  mergeSongPreservingExercises,
  mergeSongRecords,
} from '../encore/drive/encoreRepertoireMerge';
import { filterTombstonedRows } from '../encore/drive/encoreRepertoireTombstones';
import { mergeRepertoireExtras } from '../encore/drive/repertoireWire';
import {
  mergeOriginalSongPreservingContent,
  mergeOriginalSongRecords,
} from '../encore/originals/drive/encoreOriginalsMerge';
import type { EncoreOriginalSong } from '../encore/originals/types';
import type { EncorePerformance, EncoreSong } from '../encore/types';
import {
  FIXED,
  type Reasons,
  f,
  req,
  type Table,
  table,
  KEPT,
  UNION,
  STAGE_DONE,
  TIE,
  iso,
  stamp,
  T0,
  ONE_CLOCK,
  EACH_ITS_OWN,
} from './mergeLawKit';

const idRow = (id: string, label: string) => [{ id, label, createdAt: T0 }];
const encoreSong = { id: 's', title: 't', artist: 'a', journalMarkdown: '', createdAt: T0, updatedAt: T0 } as EncoreSong;
const performance = { id: 'p', songId: 's', date: '2026-01-01', venueTag: '', createdAt: T0, updatedAt: T0 } as EncorePerformance;
const original: EncoreOriginalSong = {
  id: 'o',
  title: 't',
  key: 'C',
  tempo: 80,
  lyricsAndChords: '',
  takes: [],
  mainTakeId: null,
  history: [],
  createdAt: T0,
  updatedAt: T0,
};
const answers = (text: string, clock: number): EncoreSong['practiceExerciseRuns'] => [
  { id: 'r', kind: 'characterNineQuestions', status: 'draft', answers: [text], startedAt: T0, updatedAt: iso(clock) },
];
const take = (label: string) => [{ id: 'k', label, timestamp: 1, source: 'recorded' }];
/** A row deleted at clock 5 on one device; the other still has it from clock 1. */
const rowComesBack =
  <T extends { id: string; updatedAt: string }>(row: T, merge: (local: T[], remote: T[]) => T[]) =>
  (deletedOnLocal: boolean) =>
    filterTombstonedRows(deletedOnLocal ? merge([], [stamp(row, 1)]) : merge([stamp(row, 1)], []), { [row.id]: iso(5) })
      .length > 0;

/** A field clock needs a stamp on save, undo and redo. All three live in EncoreActionsContext.tsx. */
const OWN_ENTRIES: Reasons = { ...EACH_ITS_OWN, delete: UNION.delete };
const RICHER: Reasons = { newer: 'The longer text wins (ADR 0019), so a cut made on one device can come back.', ...KEPT };

export const ENCORE: Table[] = [
  table<EncoreSong>({
    name: 'Encore song',
    covers: ['encore/drive/encoreRepertoireMerge.ts'],
    base: encoreSong,
    at: stamp,
    merge: mergeSongPreservingExercises,
    tie: TIE,
    oneClock: ONE_CLOCK,
    fields: {
      id: 'row key',
      createdAt: FIXED,
      updatedAt: 'the clock',
      title: req('a', 'b'),
      artist: req('a', 'b'),
      albumArtUrl: f('a', 'b'),
      spotifyTrackId: f('a', 'b'),
      youtubeVideoId: f('a', 'b'),
      referenceLinks: f(idRow('l', 'a'), idRow('l', 'b')),
      backingLinks: f(idRow('l', 'a'), idRow('l', 'b')),
      performanceKey: f('C', 'D'),
      journalMarkdown: f('a', 'b'),
      lyricsSourceGenius: f('a', 'b'),
      practiceExerciseRuns: f(answers('a', 1), answers('b', 2), {
        newer: 'Runs carry their own clock, and the fuller one wins (ADR 0019).',
        delete: 'A run goes only with its delete record (ADR 0019), checked below.',
      }),
      sheetMusicDriveFileId: f('a', 'b'),
      backingTrackDriveFileId: f('a', 'b'),
      recordingDriveFileIds: f(['a'], ['b']),
      attachments: f(idRow('l', 'a'), idRow('l', 'b')),
      miscResources: f(idRow('l', 'a'), idRow('l', 'b')),
      practicing: f(true, false),
      instrumental: f(true, false),
      practiceRemovedAt: f(iso(1), iso(2)),
      milestoneProgress: f({ m: { state: 'todo' } }, { m: { state: 'done' } }),
      songOnlyMilestones: f(idRow('l', 'a'), idRow('l', 'b')),
      tags: f(['a'], ['b']),
    },
    deletes: [
      { what: 'a song', comesBack: rowComesBack(encoreSong, mergeSongRecords) },
      {
        what: 'an exercise run',
        comesBack: (deletedOnLocal) => {
          const kept = { ...stamp(encoreSong, 1), practiceExerciseRuns: answers('a', 1) };
          const [local, remote] = deletedOnLocal ? [stamp(encoreSong, 5), kept] : [kept, stamp(encoreSong, 5)];
          return Boolean(mergeSongPreservingExercises(local, remote, { deletedRunIds: new Set(['r']) }).practiceExerciseRuns);
        },
      },
    ],
  }),
  table<EncorePerformance>({
    name: 'Encore performance',
    covers: ['encore/drive/encoreRepertoireMerge.ts'],
    base: performance,
    at: stamp,
    merge: mergePerformancePreservingVideos,
    tie: TIE,
    oneClock: ONE_CLOCK,
    fields: {
      id: 'row key',
      createdAt: FIXED,
      updatedAt: 'the clock',
      songId: req('a', 'b'),
      subjectKind: f('song', 'original'),
      date: req('2026-01-01', '2026-01-02'),
      venueTag: req('a', 'b'),
      videoShortcutDriveFileId: f('a', 'b'),
      videoTargetDriveFileId: f('a', 'b'),
      externalVideoUrl: f('a', 'b'),
      videos: f(idRow('v', 'a'), idRow('v', 'b'), OWN_ENTRIES, { beside: idRow('w', 'c') }),
      primaryVideoId: f('a', 'b'),
      notes: f('a', 'b'),
      role: f('Lead vocal', 'Harmony'),
      accompanimentTags: f(['Piano'], ['Guitar']),
    },
    deletes: [{ what: 'a performance', comesBack: rowComesBack(performance, mergePerformanceRecords) }],
  }),
  table<RepertoireExtrasRow>({
    name: 'Encore settings',
    covers: ['encore/drive/repertoireWire.ts'],
    base: { id: 'default', venueCatalog: [], milestoneTemplate: [], updatedAt: T0 },
    at: stamp,
    merge: mergeRepertoireExtras,
    tie: TIE,
    oneClock: ONE_CLOCK,
    fields: {
      id: 'row key',
      updatedAt: 'the clock',
      venueCatalog: f(['a'], ['b'], UNION, { empty: { value: [] } }),
      milestoneTemplate: f(idRow('m', 'a'), idRow('m', 'b'), {}, { empty: { value: [] } }),
      ownerDisplayName: f('a', 'b', KEPT),
      currentlyLearningSpotifyPlaylistId: f('a', 'b', KEPT),
      lastSyncedLearningPlaylistTrackIds: f(['a'], ['b'], UNION),
      repertoireSpotifySyncPerformedOnly: f(true, false, KEPT),
      repertoireSavedSearches: f(idRow('q', 'a'), idRow('q', 'b'), OWN_ENTRIES, { beside: idRow('r', 'c') }),
      tableUi: f({ repertoire: 'a' }, { repertoire: 'b' }, KEPT),
      driveUploadFolderOverrides: f({ charts: 'a' }, { charts: 'b' }, OWN_ENTRIES, { beside: { takes: 'c' } }),
      driveUploadFolderOverrideLabels: f({ charts: 'a' }, { charts: 'b' }, OWN_ENTRIES, { beside: { takes: 'c' } }),
      driveContentIndex: f({ h: { driveFileId: 'a' } }, { h: { driveFileId: 'b' } }, KEPT),
      deletedExerciseRunIds: 'delete records: they only grow',
      deletedSongIds: 'delete records: they only grow',
      deletedPerformanceIds: 'delete records: they only grow',
      deletedOriginalIds: 'delete records: they only grow',
    },
  }),
  table<EncoreOriginalSong>({
    name: 'Encore original',
    covers: ['encore/originals/drive/encoreOriginalsMerge.ts'],
    base: original,
    at: stamp,
    merge: mergeOriginalSongPreservingContent,
    tie: TIE,
    oneClock: ONE_CLOCK,
    fields: {
      id: 'row key',
      createdAt: FIXED,
      updatedAt: 'the clock',
      title: req('a', 'b'),
      key: req('C', 'D'),
      tempo: req(80, 90),
      timeSignature: f({ numerator: 3, denominator: 4 }, { numerator: 6, denominator: 8 }),
      brainstormHtml: f('short', 'longer text', RICHER),
      brainstormResources: f(idRow('r', 'a'), idRow('r', 'b'), { delete: UNION.delete }),
      songReferences: f(idRow('r', 'a'), idRow('r', 'b'), { delete: UNION.delete }),
      lyricsAndChords: f('short', 'longer text', RICHER, { empty: { value: '' } }),
      instrumental: f(true, false),
      takes: f(take('a'), take('b'), { delete: UNION.delete }, { empty: { value: [] } }),
      mainTakeId: 'points into takes, checked by the originals tests',
      stageCompletion: f({ lyrics: true }, { lyrics: false }, STAGE_DONE),
      driveChartGoogleDocId: f('a', 'b'),
      history: 'snapshots: they only grow',
      sectionProgressionOverrides: f({ Verse: '[C]' }, { Verse: '[C][G]' }, RICHER),
      sectionPlaybackOverrides: 'keyed by the lyrics it sits in, checked by the originals tests',
      startedAt: f('2026-01-01', '2026-01-02'),
    },
    deletes: [{ what: 'an original', comesBack: rowComesBack(original, mergeOriginalSongRecords) }],
  }),
];
