import type { StanzaMarker, StanzaSong, StanzaStemTrack } from '../stanza/db/stanzaDb';
import type { StanzaSongDriveRow } from '../stanza/drive/stanzaDriveEnvelope';
import { mergeDriveRowsIntoLocalLibrary } from '../stanza/drive/stanzaDriveMerge';
import { type Reasons, type Field, f, req, type Table, table, KEPT, thisDevice, STUCK, TIE } from './mergeLawKit';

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
const SECTION_MAP: Reasons = { delete: 'GAP: maps union per section and nothing records a cleared one, so it comes back.' };
const BYTES = thisDevice('Describes the bytes on this device.');
const STAYS_ON: Reasons = {
  newer: 'On beats off: a stale "off" must not clear a practice toggle (stanzaSongMetadataMerge.ts).',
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
  stats: f({ m1: { totalMs: 5, lastPracticed: 1 } }, { m1: { totalMs: 9, lastPracticed: 2 } }, { ...STUCK, ...SECTION_MAP }, { beside: { m2: { totalMs: 1, lastPracticed: 1 } } }),
  driveSourceFileId: f('d1', 'd2', thisDevice('With no bytes here, take the link Drive has so the download can run.')),
  encoreSongId: f('e1', 'e2', STUCK),
  driveMainMediaBytesFingerprint: f('1:a', '2:a', BYTES),
  localMediaFingerprint: f('1:a', '2:a', BYTES),
  primaryGain: f(0.2, 0.9, KEPT),
  primaryMuted: f(true, false, KEPT),
  metronomeBySegmentId: f({ m1: calibration(100) }, { m1: calibration(120) }, { ...STUCK, ...SECTION_MAP }, { beside: { m2: calibration(90) } }),
  metronomeSongCalibration: f(calibration(100), calibration(120), STUCK),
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
  drumPatternBySegmentId: f({ m1: 'D---' }, { m1: 'T---' }, { order: 'BUG: a newer copy from Drive replaces the whole map, so sections set here are lost.', ...SECTION_MAP }, { beside: { m2: 'K---' } }),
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
const DRIVE_WINS = 'BUG: the copy from Drive always wins, so a name or level just set here is undone.';
const layerComesBack = (deletedOnLocal: boolean) => {
  const kept = { ...stanzaBase, stems: [layer], updatedAt: 1 };
  const removed = { ...stanzaBase, stems: [], updatedAt: 5 };
  const merged = deletedOnLocal ? pullStanza(removed, kept) : pullStanza(kept, removed);
  return (merged.stems ?? []).length > 0;
};

const ALL_SECTIONS = 'BUG: a song left with no sections reads as a bare copy, so its delete records are skipped.';

export const STANZA: Table[] = [
  table<StanzaSong>({
    name: 'Stanza song',
    covers: STANZA_FILES,
    base: stanzaBase,
    at: (row, clock) => ({ ...row, updatedAt: clock }),
    merge: pullStanza,
    tie: TIE,
    fields: stanzaFields,
    deletes: [
      { what: 'one of two sections', comesBack: sectionComesBack([chorus], ['m1']) },
      { what: 'every section', comesBack: sectionComesBack([], ['m1', 'm2']), except: ALL_SECTIONS },
      {
        what: 'every section but the unnamed first',
        comesBack: sectionComesBack([{ id: 'm0', time: 0, label: 'A' }], ['m1', 'm2']),
        except: ALL_SECTIONS,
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
    fields: {
      ...stanzaFields,
      driveSourceFileId: 'the "Stanza song" table',
      stats: f({ m1: 1 }, { m1: 2 }, { order: STUCK.order, ...SECTION_MAP }, { beside: { m2: 1 } }),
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
    fields: {
      id: 'row key',
      songClock: 'the clock',
      time: req(10, 12),
      label: req('Verse', 'Chorus', { newer: 'BUG: the longer name wins, so a section renamed to something shorter gets its old name back.' }),
    },
  }),
  table<InSong<StanzaStemTrack>>({
    name: 'Stanza layer',
    covers: STANZA_FILES,
    base: { ...layer, songClock: 1 },
    at: songClock,
    merge: inSong<StanzaStemTrack>('stems'),
    tie: TIE,
    fields: {
      id: 'row key',
      songClock: 'the clock',
      localBlob: 'bytes on this device, never in the backup',
      label: req('Bass', 'Drums', { order: DRIVE_WINS, newer: DRIVE_WINS }),
      driveFileId: f('d1', 'd2', { order: DRIVE_WINS, newer: DRIVE_WINS, ...KEPT }),
      driveStemBytesFingerprint: f('1:a', '2:a', { order: DRIVE_WINS, newer: DRIVE_WINS, ...KEPT }),
      muted: f(true, false, { order: DRIVE_WINS, newer: DRIVE_WINS, ...KEPT }),
      gain: f(0.2, 0.9, { order: DRIVE_WINS, newer: DRIVE_WINS, ...KEPT }),
    },
  }),
];
