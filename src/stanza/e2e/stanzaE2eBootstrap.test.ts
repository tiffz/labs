// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { stanzaDb } from '../db/stanzaDb';
import { readStanzaLastSelectedSongId } from '../db/stanzaLastSelectedSong';
import { installStanzaE2eHooks } from './stanzaE2eBootstrap';

installStanzaE2eHooks();
const seeds = Object.entries(window.__stanzaE2e!) as Array<
  [string, (options: object) => Promise<string>]
>;

describe('songs seeded for browser tests', () => {
  beforeEach(async () => {
    localStorage.clear();
    await stanzaDb.songs.clear();
  });

  it.each(seeds)(
    '%s adds a song without marking it to reopen',
    async (_name, seed) => {
      const id = await seed({ semitones: 2, durationSec: 1 });
      expect(await stanzaDb.songs.get(id)).toBeDefined();
      expect(readStanzaLastSelectedSongId()).toBeNull();
    }
  );
});
