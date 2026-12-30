import type { StanzaMarker, StanzaSong, StanzaStemTrack } from '../stanza/db/stanzaDb';
import type { StanzaSongDriveRow } from '../stanza/drive/stanzaDriveEnvelope';
import { mergeDriveRowsIntoLocalLibrary } from '../stanza/drive/stanzaDriveMerge';
import {
  buildStanzaPracticeOverlayFromRows,
  mergeStanzaPracticeOverlayIntoRows,
} from '../stanza/drive/stanzaPracticeOverlaySync';
import { type Reasons, type Field, f, req, type Table, table, KEPT, thisDevice, EACH_ITS_OWN, ONE_CLOCK, TIE } from './mergeLawKit';

const STANZA_FILES = [
  'stanza/drive/stanzaDriveMerge.ts',
  'stanza/utils/stanzaSongMetadataMerge.ts',
  'stanza/utils/stanzaMarkerMerge.ts',
  'stanza/utils/stanzaStemMerge.ts',
];
const pullStanza = (local: StanzaSong, remote: StanzaSong): StanzaSong =>
  mergeDriveRowsIntoLocalLibrary([local], [remote as StanzaSongDriveRow]).nextRows[0];
const calibration = (bpm: number) => ({ bpm, anchorMediaTime: 0.5, source: 'tap' });
const stanzaBase: StanzaSong = { id: 's', ytId: 'vid', title: 'Song', markers: [], stats: {}, updatedAt: 1 };
const verse: StanzaMarker = { id: 'm1', time: 10, label: 'Verse' };
const chorus: StanzaMarker = { id: 'm2', time: 20, label: 'Chorus' };
const layer: StanzaStemTrack = { id: 'k', label: 'Bass', driveFileId: 'd1', localBlob: new Blob([]) };

const NEEDS_RECORD: Reasons = { delete: 'An empty list alone may be a bare copy. A real delete leaves a record, checked below.' };
const STATS: Reasons = { ...EACH_ITS_OWN, delete: 'Practice time: no screen reads it now, and clearing a section keeps it.' };
const BYTES = thisDevice('Describes the bytes on this device.');
const STAYS_ON: Reasons = {
  newer: 'On beats off: a stale "off" must not clear a practice toggle (stanzaSongMetadataMerge.ts).',
  ...KEPT,
};

const sectionStats = (reasons: Reasons) =>
  f({ m1: { totalMs: 5, lastPracticed: 1 } }, { m1: { totalMs: 9, lastPracticed: 2 } }, reasons, { beside: { m2: { totalMs: 1, lastPracticed: 1 } } });
const sectionTempos = (reasons: Reasons) =>
  f({ m1: calibration(100) }, { m1: calibration(120) }, reasons, { beside: { m2: calibration(90) } });
const STATS_FROM_NEWER = sectionStats({ order: STATS.order, delete: STATS.delete });
const DRUM_SECTIONS: Reasons = {
  order: 'GAP: a pull takes the whole map of a newer song, and joins the map of an older one.',
  ...KEPT,
};

const stanzaFields: { [K in keyof StanzaSong]-?: Field | string } = {
  id: 'row key',
  updatedAt: 'the clock',
  ytId: 'never merged: this device wins, so a stale copy cannot restore a removed video',
  localAudioBlob: 'bytes on this device, never in the backup',
  localVideoThumbnailBlob: 'bytes on this device, never in the backup',
  analysisCache: 'cache on this device, never in the backup',
  stems: 'the "Stanza layer" table',
  title: req('X', 'Y'),
  markers: f([verse], [{ ...verse, time: 12 }], NEEDS_RECORD, { empty: { value: [] }, beside: [chorus] }),
  deletedMarkerIds: 'delete records: they only grow',
  restoredMarkerIds: 'restore records: they only grow',
  stats: sectionStats(STATS),
  driveSourceFileId: f('d1', 'd2', thisDevice('With no bytes here, take the link Drive has so the download can run.')),
  encoreSongId: f('e1', 'e2', thisDevice('Set once, when a song is opened from Encore.')),
  driveMainMediaBytesFingerprint: f('1:a', '2:a', BYTES),
  localMediaFingerprint: f('1:a', '2:a', BYTES),
  primaryGain: f(0.2, 0.9, KEPT),
  primaryMuted: f(true, false, KEPT),
  metronomeBySegmentId: sectionTempos(EACH_ITS_OWN),
  metronomeSongCalibration: f(calibration(100), calibration(120), EACH_ITS_OWN),
  localTransposeSemitones: f(1, 2, KEPT),
  practiceSource: f('youtube', 'local', KEPT),
  localOriginalKey: f('C major', 'Am', KEPT),
  metronomeTimingScope: f('song', 'section', KEPT),
  metronomeEnabled: f(true, false, STAYS_ON),
  metronomeGain: f(0.2, 0.9, KEPT),
  metronomeMuted: f(true, false, KEPT),
  playbackRate: f(0.5, 0.75, KEPT),
  drumsEnabled: f(true, false, STAYS_ON),
  drumPattern: f('D---', 'T---', KEPT),
  drumPatternBySegmentId: f({ m1: 'D---' }, { m1: 'T---' }, DRUM_SECTIONS, { beside: { m2: 'K---' } }),
  drumsGain: f(0.2, 0.9, KEPT),
  drumsMuted: f(true, false, KEPT),
  skippedBySegmentId: f({ m1: true }, { m2: true }),
};

const UPLOAD_TOGGLE: Reasons = { ...STAYS_ON, order: 'An upload takes a newer "off" from Drive; an older "on" still beats an "off" here.' };

/** Rows whose clock is the clock of the song they sit in. */
type InSong<T> = T & { songClock: number };
const songClock = <T,>(row: InSong<T>, clock: number) => ({ ...row, songClock: clock });
const inSong = <T extends object>(field: 'markers' | 'stems') => (local: InSong<T>, remote: InSong<T>): InSong<T> => {
  const song = (row: InSong<T>): StanzaSong => {
    const { songClock: updatedAt, ...item } = row;
    return { ...stanzaBase, updatedAt, [field]: [item] };
  };
  const merged = pullStanza(song(local), song(remote));
  return { ...(merged[field]![0] as unknown as T), songClock: merged.updatedAt };
};

/** One device deletes `deleted`; the other still has both sections and an older clock. */
const sectionComesBack = (left: StanzaMarker[], deleted: string[]) => (deletedOnLocal: boolean) => {
  const kept = { ...stanzaBase, markers: [verse, chorus], updatedAt: 1 };
  const edited: StanzaSong = {
    ...stanzaBase,
    markers: left,
    deletedMarkerIds: Object.fromEntries(deleted.map((id) => [id, 5])),
    updatedAt: 5,
  };
  const merged = deletedOnLocal ? pullStanza(edited, kept) : pullStanza(kept, edited);
  return merged.markers.some((m) => deleted.includes(m.id!));
};
const LONGER_NAME =
  'GAP: names have no clock of their own, so the longer one wins. That saves a rename made on the older copy, ' +
  'and undoes a rename to something shorter.';
const DRIVE_GAP = 'GAP: layers have no clock, and the copy from Drive wins. The newer song is no better guide: any edit moves its clock.';
const DRIVE_WINS: Reasons = { order: DRIVE_GAP, newer: DRIVE_GAP };
const LAYER_FILE = thisDevice('Drive names the file it holds, so its id wins on either device.');
const layerComesBack = (deletedOnLocal: boolean) => {
  const kept = { ...stanzaBase, stems: [layer], updatedAt: 1 };
  const removed = { ...stanzaBase, stems: [], updatedAt: 5 };
  const merged = deletedOnLocal ? pullStanza(removed, kept) : pullStanza(kept, removed);
  return (merged.stems ?? []).length > 0;
};

export const STANZA: Table[] = [
  table<StanzaSong>({
    name: 'Stanza song',
    covers: STANZA_FILES,
    base: stanzaBase,
    at: (row, clock) => ({ ...row, updatedAt: clock }),
    merge: pullStanza,
    tie: TIE,
    oneClock: ONE_CLOCK,
    fields: stanzaFields,
    deletes: [
      { what: 'one of two sections', comesBack: sectionComesBack([chorus], ['m1']) },
      { what: 'every section', comesBack: sectionComesBack([], ['m1', 'm2']) },
      {
        what: 'every section but the unnamed first',
        comesBack: sectionComesBack([{ id: 'm0', time: 0, label: 'A' }], ['m1', 'm2']),
      },
      {
        what: 'a section, when the other device saves something else after it',
        comesBack: () => {
          const later = { ...stanzaBase, title: 'Renamed', markers: [verse, chorus], updatedAt: 6 };
          const deleted = { ...stanzaBase, markers: [chorus], deletedMarkerIds: { m1: 5 }, updatedAt: 5 };
          return pullStanza(deleted, later).markers.length > 1;
        },
        except: 'GAP: a newer song that still holds the section reads as putting it back. An undo from an older build looks the same.',
      },
      { what: 'a mix layer', comesBack: layerComesBack, except: 'GAP: nothing records a removed layer.' },
      {
        what: 'a YouTube song',
        comesBack: () =>
          mergeDriveRowsIntoLocalLibrary([], [stanzaBase as StanzaSongDriveRow], {
            youtubeTombstoneVideoIds: new Set(['vid']),
          }).nextRows.length > 0,
      },
    ],
  }),
  table<StanzaSong>({
    name: 'Stanza upload with no YouTube or Drive link',
    covers: STANZA_FILES,
    base: { ...stanzaBase, ytId: null, localMediaFingerprint: '1:a' },
    at: (row, clock) => ({ ...row, updatedAt: clock }),
    merge: pullStanza,
    tie: TIE,
    oneClock: ONE_CLOCK,
    fields: {
      ...stanzaFields,
      driveSourceFileId: 'the "Stanza song" table',
      stats: STATS_FROM_NEWER,
      metronomeEnabled: f(true, false, UPLOAD_TOGGLE),
      drumsEnabled: f(true, false, UPLOAD_TOGGLE),
    },
  }),
  table<InSong<StanzaMarker>>({
    name: 'Stanza section',
    covers: STANZA_FILES,
    base: { ...verse, songClock: 1 },
    at: songClock,
    merge: inSong<StanzaMarker>('markers'),
    tie: TIE,
    oneClock: ONE_CLOCK,
    fields: {
      id: 'row key',
      songClock: 'the clock',
      time: req(10, 12),
      label: req('Verse', 'Chorus', { newer: LONGER_NAME }),
    },
  }),
  table<InSong<StanzaStemTrack>>({
    name: 'Stanza layer',
    covers: STANZA_FILES,
    base: { ...layer, songClock: 1 },
    at: songClock,
    merge: inSong<StanzaStemTrack>('stems'),
    tie: TIE,
    oneClock: ONE_CLOCK,
    fields: {
      id: 'row key',
      songClock: 'the clock',
      localBlob: 'bytes on this device, never in the backup',
      label: req('Bass', 'Drums', DRIVE_WINS),
      driveFileId: f('d1', 'd2', LAYER_FILE),
      driveStemBytesFingerprint: f('1:a', '2:a', LAYER_FILE),
      muted: f(true, false, { ...DRIVE_WINS, ...KEPT }),
      gain: f(0.2, 0.9, { ...DRIVE_WINS, ...KEPT }),
    },
  }),
  table<StanzaSong>({
    name: 'Stanza practice overlay (the Encore side file)',
    covers: ['stanza/drive/stanzaPracticeOverlaySync.ts'],
    base: stanzaBase,
    at: (row, clock) => ({ ...row, updatedAt: clock }),
    // The app reads it after the song merge, onto the merged row.
    merge: (a, b) =>
      mergeStanzaPracticeOverlayIntoRows([pullStanza(a, b)], buildStanzaPracticeOverlayFromRows([b]))[0],
    tie: TIE,
    oneClock: ONE_CLOCK,
    // The side file's newer song brings its tempos and practice time whole.
    fields: {
      ...stanzaFields,
      stats: STATS_FROM_NEWER,
      metronomeBySegmentId: sectionTempos({ order: EACH_ITS_OWN.order, ...KEPT }),
      metronomeSongCalibration: f(calibration(100), calibration(120), KEPT),
    },
  }),
];
