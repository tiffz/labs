import { describe, expect, it } from 'vitest';
import type {
  EncoreCharacterNineQuestionsExerciseRun,
  EncoreMediaLink,
  EncoreMiscResource,
  EncorePerformance,
  EncoreSong,
} from '../types';
import {
  buildDataRecoveryPlan,
  buildSongRestore,
  type RepertoireHistorySnapshot,
  type SongRecoveryEntry,
} from './encoreDataRecovery';

function song(id: string, over: Partial<EncoreSong> = {}): EncoreSong {
  return {
    id,
    title: `Song ${id}`,
    artist: 'A',
    journalMarkdown: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    ...over,
  } as EncoreSong;
}

function mediaLink(id: string): EncoreMediaLink {
  return { id, source: 'youtube', youtubeVideoId: id };
}

function misc(id: string): EncoreMiscResource {
  return { id, kind: 'link', label: id, url: `https://x/${id}`, createdAt: '2026-01-01T00:00:00.000Z' };
}

function perf(id: string, songId: string): EncorePerformance {
  return {
    id,
    songId,
    date: '2026-02-02',
    venueTag: 'Open Mic',
    createdAt: '2026-02-02T00:00:00.000Z',
    updatedAt: '2026-02-02T00:00:00.000Z',
  };
}

function nineQuestions(id: string, answers: string[]): EncoreCharacterNineQuestionsExerciseRun {
  return { id, kind: 'characterNineQuestions', status: 'draft', startedAt: 't', updatedAt: 't', answers };
}

function snap(
  sourceId: string,
  songs: EncoreSong[],
  performances: EncorePerformance[] = [],
  modifiedTime = '2026-03-01T00:00:00.000Z',
): RepertoireHistorySnapshot {
  return { sourceId, modifiedTime, songs, performances };
}

const NO_PERF: EncorePerformance[] = [];

describe('buildDataRecoveryPlan', () => {
  it('returns nothing when current is already the richest copy', () => {
    const current = {
      songs: [song('s', { referenceLinks: [mediaLink('m1')], lyricsSourceGenius: 'la la' })],
      performances: NO_PERF,
    };
    const history = [snap('rev', [song('s', { referenceLinks: [mediaLink('m1')] })])];
    expect(buildDataRecoveryPlan(current, history)).toHaveLength(0);
  });

  it('recovers wiped 9-questions answers on a surviving song (regression: Because of You)', () => {
    const current = {
      songs: [song('because-of-you', { practiceExerciseRuns: [nineQuestions('nq', ['', '', '', '', '', '', '', '', '']) ] })],
      performances: NO_PERF,
    };
    const history = [
      snap('rev', [
        song('because-of-you', { practiceExerciseRuns: [nineQuestions('nq', ['a', 'b', 'c', '', '', '', '', '', ''])] }),
      ]),
    ];
    const plan = buildDataRecoveryPlan(current, history);
    expect(plan).toHaveLength(1);
    expect(plan[0].deltas.find((d) => d.category === 'exerciseAnswers')?.count).toBe(3);
  });

  it('counts the words in every kind of exercise, and no empty field', () => {
    const dates = { status: 'draft' as const, startedAt: 't', updatedAt: 't' };
    const line = (rewrite: string) => ({ original: 'la la', rewrite });
    const history = [
      snap('rev', [
        song('s', {
          practiceExerciseRuns: [
            nineQuestions('nq', ['a', '', '<p>&nbsp;</p>']),
            { id: 'own', kind: 'lyricsInOwnWords', ...dates, sections: [{ title: 'Verse', lines: [line('mine'), line(' ')] }] },
            { id: 'story', kind: 'lyricsSectionNarrative', ...dates, sections: [{ title: 'Verse', narrative: 'She leaves' }] },
          ],
        }),
      ]),
    ];
    const [entry] = buildDataRecoveryPlan({ songs: [song('s')], performances: NO_PERF }, history);
    expect(entry.deltas).toEqual([{ category: 'exerciseAnswers', count: 3, label: '3 answers' }]);
  });

  it('recovers a deleted song with all its content', () => {
    const history = [
      snap('rev', [
        song('gone', {
          practiceExerciseRuns: [nineQuestions('nq', ['a', 'b', 'c'])],
          referenceLinks: [mediaLink('m1'), mediaLink('m2')],
          lyricsSourceGenius: 'verse',
        }),
      ]),
    ];
    const plan = buildDataRecoveryPlan({ songs: [], performances: NO_PERF }, history);
    expect(plan).toHaveLength(1);
    expect(plan[0].songMissingLocally).toBe(true);
    expect(plan[0].deltas.map((d) => d.category)).toEqual(['song']);
    expect(buildSongRestore(plan[0], undefined, ['song'])).toEqual(history[0].songs[0]);
    expect(plan[0].sourceModifiedTime).toBe('2026-03-01T00:00:00.000Z');
  });

  it('offers a deleted song that has only a title', () => {
    const [entry] = buildDataRecoveryPlan({ songs: [], performances: NO_PERF }, [snap('rev', [song('gone')])]);
    expect(entry).toMatchObject({ songMissingLocally: true, deltas: [{ category: 'song', count: 1, label: 'song' }] });
  });

  it('brings a deleted song and performance back as they were last, and from older versions only what is ticked', () => {
    const at = (day: number) => `2026-06-0${day}T00:00:00.000Z`;
    const first = song('gone', {
      title: 'Valery',
      journalMarkdown: 'first words',
      lyricsSourceGenius: 'verse',
      referenceLinks: [mediaLink('m1'), mediaLink('m2')],
      updatedAt: at(1),
    });
    const last = song('gone', { title: 'Valerie', journalMarkdown: 'last words', updatedAt: at(3) });
    const show = (venueTag: string, day: number) => ({ ...perf('p1', 'gone'), venueTag, updatedAt: at(day) });
    // Drive lists its versions oldest first. What this device kept later can still hold an older row.
    const [entry] = buildDataRecoveryPlan({ songs: [], performances: NO_PERF }, [
      snap('rev:1', [first], [show('Martunis', 1)], at(1)),
      snap('rev:2', [song('gone', { title: 'Valeri', updatedAt: at(2) })], [show('Martuni', 2)], at(2)),
      snap('rev:3', [last], [show("Martuni's", 3)], at(3)),
      snap('local:1', [first], [show('Martunis', 1)], at(4)),
    ]);

    expect(entry.deltas.map((d) => d.label)).toEqual(['song', '2 media links', 'lyrics', '1 performance']);
    expect(buildSongRestore(entry, undefined, ['song'])).toEqual(last);
    expect(buildSongRestore(entry, undefined, ['song', 'lyrics'])).toEqual({ ...last, lyricsSourceGenius: 'verse' });
    expect(entry.recoveredPerformances.map((p) => p.venueTag)).toEqual(["Martuni's"]);
    expect(entry.sourceModifiedTime).toBe(at(3));
  });

  it('names the last version that holds what a surviving song lacks', () => {
    const at = (day: number) => `2026-06-0${day}T00:00:00.000Z`;
    const now = song('s', { updatedAt: at(4) });
    const [entry] = buildDataRecoveryPlan({ songs: [now], performances: NO_PERF }, [
      snap('rev:1', [song('s', { journalMarkdown: 'first words', updatedAt: at(1) })], [], at(1)),
      snap('rev:2', [song('s', { journalMarkdown: 'last words', updatedAt: at(2) })], [], at(2)),
      snap('rev:4', [now], [], at(4)),
    ]);
    expect(entry.recoveredSong.journalMarkdown).toBe('last words');
    expect(entry.sourceModifiedTime).toBe(at(2));
  });

  it('recovers lost media links on a surviving song without downgrading current', () => {
    const current = { songs: [song('s', { referenceLinks: [mediaLink('keep')] })], performances: NO_PERF };
    const history = [snap('rev', [song('s', { referenceLinks: [mediaLink('keep'), mediaLink('lost')] })])];
    const plan = buildDataRecoveryPlan(current, history);
    expect(plan).toHaveLength(1);
    const media = plan[0].deltas.find((d) => d.category === 'mediaRefs');
    expect(media?.count).toBe(1);
    expect(plan[0].recoveredSong.referenceLinks?.map((l) => l.id).sort()).toEqual(['keep', 'lost']);
  });

  it('recovers misc resources and emptied lyrics/journal', () => {
    const current = { songs: [song('s', { lyricsSourceGenius: '', journalMarkdown: '' })], performances: NO_PERF };
    const history = [
      snap('rev', [
        song('s', { miscResources: [misc('r1'), misc('r2')], lyricsSourceGenius: 'words', journalMarkdown: '# notes' }),
      ]),
    ];
    const plan = buildDataRecoveryPlan(current, history);
    const cats = plan[0].deltas.map((d) => d.category).sort();
    expect(cats).toEqual(['journal', 'lyrics', 'miscResources']);
    expect(plan[0].deltas.find((d) => d.category === 'miscResources')?.count).toBe(2);
  });

  it('does not restore lyrics when current already has non-blank text', () => {
    const current = { songs: [song('s', { lyricsSourceGenius: 'my edited words' })], performances: NO_PERF };
    const history = [snap('rev', [song('s', { lyricsSourceGenius: 'old longer words here' })])];
    expect(buildDataRecoveryPlan(current, history)).toHaveLength(0);
  });

  it('recovers deleted performances grouped under their song', () => {
    const current = { songs: [song('s')], performances: NO_PERF };
    const history = [snap('rev', [song('s')], [perf('p1', 's'), perf('p2', 's')])];
    const plan = buildDataRecoveryPlan(current, history);
    expect(plan).toHaveLength(1);
    const perfDelta = plan[0].deltas.find((d) => d.category === 'deletedPerformances');
    expect(perfDelta?.count).toBe(2);
    expect(plan[0].recoveredPerformances.map((p) => p.id).sort()).toEqual(['p1', 'p2']);
  });

  it('ignores performances that still exist locally', () => {
    const current = { songs: [song('s')], performances: [perf('p1', 's')] };
    const history = [snap('rev', [song('s')], [perf('p1', 's')])];
    expect(buildDataRecoveryPlan(current, history)).toHaveLength(0);
  });

  it('sorts entries by total recoverable content', () => {
    const history = [
      snap('rev', [
        song('rich', { referenceLinks: [mediaLink('a'), mediaLink('b'), mediaLink('c')] }),
        song('thin', { miscResources: [misc('x')] }),
      ]),
    ];
    const plan = buildDataRecoveryPlan({ songs: [], performances: NO_PERF }, history);
    expect(plan.map((e) => e.songId)).toEqual(['rich', 'thin']);
  });
});

describe('buildSongRestore', () => {
  const entry: SongRecoveryEntry = {
    songId: 's',
    title: 'Song s',
    songMissingLocally: false,
    deltas: [],
    lastSong: song('s', { journalMarkdown: 'last words' }),
    recoveredSong: song('s', {
      referenceLinks: [mediaLink('keep'), mediaLink('lost')],
      lyricsSourceGenius: 'recovered lyrics',
      miscResources: [misc('r1')],
    }),
    recoveredPerformances: [],
    totalRecoverable: 3,
  };

  it('applies only the selected categories onto the live song', () => {
    const live = song('s', { referenceLinks: [mediaLink('keep')], lyricsSourceGenius: 'current' });
    const next = buildSongRestore(entry, live, ['mediaRefs']);
    expect(next?.referenceLinks?.map((l) => l.id).sort()).toEqual(['keep', 'lost']);
    // lyrics NOT selected, so live value is preserved
    expect(next?.lyricsSourceGenius).toBe('current');
  });

  it('returns undefined when only performances are selected', () => {
    const live = song('s');
    expect(buildSongRestore(entry, live, ['deletedPerformances'])).toBeUndefined();
  });

  it('brings a deleted song back with its performances, though only these are selected', () => {
    const missingEntry: SongRecoveryEntry = { ...entry, songMissingLocally: true };
    expect(buildSongRestore(missingEntry, undefined, ['deletedPerformances'])).toEqual(entry.lastSong);
    expect(buildSongRestore(missingEntry, undefined, [])).toBeUndefined();
  });

  it('fills up a song that another device brought back since the scan, when the song is selected', () => {
    const missingEntry: SongRecoveryEntry = { ...entry, songMissingLocally: true };
    const next = buildSongRestore(missingEntry, song('s', { title: 'New title' }), ['song']);
    expect(next).toEqual(song('s', { title: 'New title', journalMarkdown: 'last words' }));
  });
});

describe('what the newer copy of a song lacks', () => {
  const RICH = {
    id: 'rich',
    title: 'Old title',
    artist: 'Old artist',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    albumArtUrl: 'https://art/x',
    spotifyTrackId: 'spot-1',
    youtubeVideoId: 'yt-1',
    performanceKey: 'A',
    referenceLinks: [mediaLink('ref-1')],
    backingLinks: [mediaLink('bk-1')],
    journalMarkdown: 'my journal',
    lyricsSourceGenius: '[Verse 1]\nla la',
    practiceExerciseRuns: [nineQuestions('run-1', ['answer'])],
    sheetMusicDriveFileId: 'att-1',
    backingTrackDriveFileId: 'bk-file',
    recordingDriveFileIds: ['rec-1'],
    attachments: [{ kind: 'chart', driveFileId: 'att-1' }],
    miscResources: [misc('m-1')],
    practicing: true,
    instrumental: true,
    practiceRemovedAt: '2026-01-02T00:00:00.000Z',
    milestoneProgress: { memorized: { state: 'done' } },
    songOnlyMilestones: [{ id: 'own', label: 'Own', state: 'todo' }],
    tags: ['Pop'],
    // A new field of a song does not compile until it is here, so none can be left out of a recovery.
  } satisfies Required<EncoreSong>;
  const sparse = song('rich', { updatedAt: '2026-09-01T00:00:00.000Z' });
  const [entry] = buildDataRecoveryPlan({ songs: [sparse], performances: NO_PERF }, [snap('rev:1', [RICH])]);
  const fields = Object.keys(RICH) as (keyof EncoreSong)[];

  it.each(fields.filter((field) => !sparse[field]))('gets %s from history', (field) => {
    expect(entry.recoveredSong[field]).toEqual(RICH[field]);
  });

  it.each(fields.filter((field) => sparse[field]))('keeps its own %s', (field) => {
    expect(entry.recoveredSong[field]).toEqual(sparse[field]);
  });
});
