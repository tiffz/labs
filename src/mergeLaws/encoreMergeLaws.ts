import { mergeOriginalSongPreservingContent } from '../encore/originals/drive/encoreOriginalsMerge';
import type { EncoreOriginalSong } from '../encore/originals/types';
import { FIXED, type Reasons, f, req, type Table, table, KEPT, UNION, STAGE_DONE, TIE, stamp, T0, ONE_CLOCK } from './mergeLawKit';

const idRow = (id: string, label: string) => [{ id, label, createdAt: T0 }];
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
const take = (label: string) => [{ id: 'k', label, timestamp: 1, source: 'recorded' }];
const RICHER: Reasons = { newer: 'The longer text wins (ADR 0019), so a cut made on one device can come back.', ...KEPT };

/**
 * Songs, performances and settings are not here. They merge three ways, against the last version that both
 * devices knew, so no clock decides: `mergeThreeWay.test.ts`, `repertoireSyncCases.test.ts` and the random
 * histories in `repertoireSyncHistories.test.ts` check them.
 */
export const ENCORE: Table[] = [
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
    // A delete record travels with the library's settings. The originals tests check that it holds.
    deletes: [],
  }),
];
