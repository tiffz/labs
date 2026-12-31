import { describe, expect, it } from 'vitest';
import { normalizeSavedSearchFilterValues } from '../repertoire/repertoireSavedSearchFilter';
import {
  buildWireFromTables,
  defaultRepertoireExtrasRow,
  parseRepertoireWire,
  repertoireExtrasFromWire,
  serializeRepertoireWire,
} from './repertoireWire';

describe('parseRepertoireWire', () => {
  it('parses valid payload', () => {
    const extras = defaultRepertoireExtrasRow(new Date().toISOString());
    const wire = buildWireFromTables([], [], extras);
    const round = parseRepertoireWire(serializeRepertoireWire(wire));
    expect(round.songs).toEqual([]);
    expect(round.performances).toEqual([]);
    expect(round.venueCatalog).toEqual([]);
    expect(round.milestoneTemplate).toEqual([]);
  });

  it('round-trips tableUi preferences', () => {
    const iso = new Date().toISOString();
    const extras = {
      ...defaultRepertoireExtrasRow(iso),
      tableUi: {
        repertoire: {
          columnVisibility: { artist: false },
          columnOrder: ['title', 'artist', 'venues'],
          sorting: [{ id: 'title', desc: true }],
        },
        performances: {
          columnVisibility: { venue: false },
          sorting: [{ id: 'date', desc: false }],
        },
      },
    };
    const wire = buildWireFromTables([], [], extras);
    const round = parseRepertoireWire(serializeRepertoireWire(wire));
    expect(round.tableUi).toEqual(extras.tableUi);
  });

  it('round-trips repertoireSavedSearches', () => {
    const iso = new Date().toISOString();
    const normalizedFilters = normalizeSavedSearchFilterValues({ tags: ['rock'] });
    const extras = {
      ...defaultRepertoireExtrasRow(iso),
      repertoireSavedSearches: [
        {
          id: 'ss1',
          name: 'Set A',
          updatedAt: iso,
          searchQuery: 'hello',
          visibleFieldIds: ['performed'],
          filterValues: { tags: ['rock'] },
          spotifyPlaylistId: 'pl1',
          playlistImportTags: ['rock'],
        },
      ],
    };
    const wire = buildWireFromTables([], [], extras);
    const round = parseRepertoireWire(serializeRepertoireWire(wire));
    expect(round.repertoireSavedSearches).toEqual([
      {
        id: 'ss1',
        name: 'Set A',
        updatedAt: iso,
        searchQuery: 'hello',
        visibleFieldIds: ['performed'],
        filterValues: normalizedFilters,
        spotifyPlaylistId: 'pl1',
        playlistImportTags: ['rock'],
      },
    ]);
    const row = repertoireExtrasFromWire(round);
    expect(row.repertoireSavedSearches).toEqual(round.repertoireSavedSearches);
  });

  it('round-trips excludedFieldIds for saved searches', () => {
    const iso = new Date().toISOString();
    const extras = {
      ...defaultRepertoireExtrasRow(iso),
      repertoireSavedSearches: [
        {
          id: 'ss1',
          name: 'Not at Martuni\'s',
          updatedAt: iso,
          searchQuery: '',
          visibleFieldIds: ['performed', 'venue'],
          filterValues: { performed: ['with'], venue: ['martunis'] },
          excludedFieldIds: ['venue'],
        },
      ],
    };
    const wire = buildWireFromTables([], [], extras);
    const round = parseRepertoireWire(serializeRepertoireWire(wire));
    expect(round.repertoireSavedSearches?.[0]?.excludedFieldIds).toEqual(['venue']);
  });

  it('drops excludedFieldIds entries that do not support exclude', () => {
    const iso = new Date().toISOString();
    const extras = {
      ...defaultRepertoireExtrasRow(iso),
      repertoireSavedSearches: [
        {
          id: 'ss1',
          name: 'Bad ids',
          updatedAt: iso,
          searchQuery: '',
          visibleFieldIds: ['venue'],
          filterValues: { venue: ['x'] },
          excludedFieldIds: ['venue', 'performed', 'milestoneDoneMin'],
        },
      ],
    };
    const wire = buildWireFromTables([], [], extras);
    const round = parseRepertoireWire(serializeRepertoireWire(wire));
    expect(round.repertoireSavedSearches?.[0]?.excludedFieldIds).toEqual(['venue']);
  });

  it('rejects invalid', () => {
    expect(() => parseRepertoireWire('{}')).toThrow();
  });
});

it('a file that older code has written keeps every name and value, and only gets `saves`', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const filterValues = normalizeSavedSearchFilterValues({ venue: ['Pub'] });
  const written = {
    version: 1,
    exportedAt: at,
    songs: [{ id: 's1', title: 'Song', artist: 'A', journalMarkdown: '', createdAt: at, updatedAt: at, fromLaterCode: 1 }],
    performances: [{ id: 'p1', songId: 's1', date: '2026-01-01', venueTag: 'Pub', createdAt: at, updatedAt: at }],
    venueCatalog: ['Pub'],
    milestoneTemplate: [{ id: 'm1', label: 'Memorized', sortOrder: 0 }],
    ownerDisplayName: 'Name',
    currentlyLearningSpotifyPlaylistId: 'playlist',
    lastSyncedLearningPlaylistTrackIds: ['track'],
    repertoireSpotifySyncPerformedOnly: true,
    repertoireSavedSearches: [
      { id: 'q1', name: 'Pub', updatedAt: at, searchQuery: '', visibleFieldIds: ['venue'], filterValues },
    ],
    tableUi: { repertoire: { sorting: [{ id: 'title', desc: true }] } },
    driveUploadFolderOverrides: { charts: 'folder' },
    driveUploadFolderOverrideLabels: { charts: 'My charts' },
    driveContentIndex: { hash: { driveFileId: 'f', mediaFileId: 'm', name: 'Chart', sampleLabels: ['Song'] } },
    deletedExerciseRunIds: ['run'],
    deletedSongIds: { s2: at },
    deletedPerformanceIds: { p2: at },
    deletedOriginalIds: { o1: at },
  };
  const file = parseRepertoireWire(JSON.stringify(written));
  const settings = repertoireExtrasFromWire(file);
  const sent = { ...buildWireFromTables(file.songs, file.performances, settings), exportedAt: at, saves: { laptop: 3 } };

  expect(JSON.parse(serializeRepertoireWire(sent))).toEqual({ ...written, saves: { laptop: 3 } });
  expect(parseRepertoireWire(serializeRepertoireWire(sent)).saves).toEqual({ laptop: 3 });
});

describe('song/performance delete tombstones (P0-1, clocked)', () => {
  it('round-trips the id -> deletedAt tombstone maps through the wire', () => {
    const iso = '2025-06-01T00:00:00.000Z';
    const extras = {
      ...defaultRepertoireExtrasRow(iso),
      deletedSongIds: { s1: iso, s2: iso },
      deletedPerformanceIds: { p9: iso },
      // Originals sync through their own shard layout, but their tombstones ride the repertoire
      // extras row — so they have to survive this round trip or a delete never reaches a peer.
      deletedOriginalIds: { o3: iso },
    };
    const round = parseRepertoireWire(serializeRepertoireWire(buildWireFromTables([], [], extras)));
    expect(round.deletedSongIds).toEqual({ s1: iso, s2: iso });
    expect(round.deletedPerformanceIds).toEqual({ p9: iso });
    expect(round.deletedOriginalIds).toEqual({ o3: iso });
  });

  it('migrates a legacy id-only array wire to the clock map (deletedAt = exportedAt)', () => {
    const wire = parseRepertoireWire(
      JSON.stringify({
        version: 1,
        exportedAt: '2025-06-01T00:00:00.000Z',
        songs: [],
        performances: [],
        deletedSongIds: ['x'],
        deletedPerformanceIds: ['y'],
      }),
    );
    const row = repertoireExtrasFromWire(wire);
    expect(row.deletedSongIds).toEqual({ x: '2025-06-01T00:00:00.000Z' });
    expect(row.deletedPerformanceIds).toEqual({ y: '2025-06-01T00:00:00.000Z' });
  });

  it('drops blank ids on parse', () => {
    const wire = parseRepertoireWire(
      JSON.stringify({
        version: 1,
        exportedAt: '2025-06-01T00:00:00.000Z',
        songs: [],
        performances: [],
        deletedSongIds: ['', '  ', 'ok'],
      }),
    );
    expect(Object.keys(wire.deletedSongIds ?? {})).toEqual(['ok']);
  });
});
