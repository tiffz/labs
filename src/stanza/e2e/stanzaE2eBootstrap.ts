import {
  stanzaDb,
  type StanzaSong,
  type StanzaStemTrack,
} from '../db/stanzaDb';
import { writeStanzaLastSelectedSongId } from '../db/stanzaLastSelectedSong';

export const STANZA_E2E_STEM_SONG_ID = '__stanza_e2e_stems__';
export const STANZA_E2E_STEM_SONG_TITLE = 'E2E Stems Song';

export const STANZA_E2E_PRACTICE_RAIL_SONG_ID = '__stanza_e2e_practice_rail__';
export const STANZA_E2E_PRACTICE_RAIL_SONG_TITLE = 'E2E Practice Rail Song';

/** ~mono 8kHz 8-bit PCM WAV — decodes in Chromium for playback smoke tests. */
export function createMinimalWavBlobForStanzaE2e(durationSec = 0.05): Blob {
  const sampleRate = 8000;
  const duration = Math.max(0.05, durationSec);
  const numSamples = Math.floor(sampleRate * duration);
  const numChannels = 1;
  const bitsPerSample = 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  let offset = 0;
  const writeStr = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset++, s.charCodeAt(i));
    }
  };
  writeStr('RIFF');
  view.setUint32(offset, 36 + dataSize, true);
  offset += 4;
  writeStr('WAVE');
  writeStr('fmt ');
  view.setUint32(offset, 16, true);
  offset += 4;
  view.setUint16(offset, 1, true);
  offset += 2;
  view.setUint16(offset, numChannels, true);
  offset += 2;
  view.setUint32(offset, sampleRate, true);
  offset += 4;
  view.setUint32(offset, byteRate, true);
  offset += 4;
  view.setUint16(offset, blockAlign, true);
  offset += 2;
  view.setUint16(offset, bitsPerSample, true);
  offset += 2;
  writeStr('data');
  view.setUint32(offset, dataSize, true);
  offset += 4;
  for (let i = 0; i < numSamples; i++) {
    view.setUint8(offset++, 128);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

async function buildE2eSongWithPracticeRail(): Promise<StanzaSong> {
  const primary = createMinimalWavBlobForStanzaE2e();
  return {
    id: STANZA_E2E_PRACTICE_RAIL_SONG_ID,
    ytId: null,
    title: STANZA_E2E_PRACTICE_RAIL_SONG_TITLE,
    markers: [],
    stats: {},
    updatedAt: Date.now(),
    localAudioBlob: primary,
    localOriginalKey: 'F minor',
    localTransposeSemitones: -1,
  };
}

/**
 * Long enough to be seen playing. At the 0.05 s default the clip played and ended between two of the
 * smoke's polls on a production build, which failed it for a reason unrelated to blob URLs (#344).
 */
const STANZA_E2E_STEM_SONG_SEC = 3;

async function buildE2eSongWithStems(): Promise<StanzaSong> {
  const primary = createMinimalWavBlobForStanzaE2e(STANZA_E2E_STEM_SONG_SEC);
  const buf = await primary.arrayBuffer();
  const stemA: StanzaStemTrack = {
    id: '__stanza_e2e_stem_a__',
    label: 'E2E stem A',
    localBlob: new Blob([buf], { type: 'audio/wav' }),
    gain: 1,
    muted: false,
  };
  const stemB: StanzaStemTrack = {
    id: '__stanza_e2e_stem_b__',
    label: 'E2E stem B',
    localBlob: new Blob([buf], { type: 'audio/wav' }),
    gain: 1,
    muted: false,
  };
  return {
    id: STANZA_E2E_STEM_SONG_ID,
    ytId: null,
    title: STANZA_E2E_STEM_SONG_TITLE,
    markers: [],
    stats: {},
    updatedAt: Date.now(),
    localAudioBlob: primary,
    stems: [stemA, stemB],
  };
}

async function buildE2eSongWithDrumsPlayback(): Promise<StanzaSong> {
  const primary = createMinimalWavBlobForStanzaE2e(4);
  return {
    id: '__stanza_e2e_drums__',
    ytId: null,
    title: 'E2E Drums Song',
    markers: [],
    stats: {},
    updatedAt: Date.now(),
    localAudioBlob: primary,
    drumsEnabled: true,
    drumPattern: 'D---D---D---D---',
  };
}

export const STANZA_E2E_LOOP_SONG_ID = '__stanza_e2e_loop__';
export const STANZA_E2E_LOOP_SONG_TITLE = 'E2E Loop Song';

export const STANZA_E2E_PLAYTHROUGH_SONG_ID = '__stanza_e2e_playthrough__';
export const STANZA_E2E_PLAYTHROUGH_SONG_TITLE = 'E2E Playthrough Song';

async function buildE2eSongWithLoopPlayback(): Promise<StanzaSong> {
  const primary = createMinimalWavBlobForStanzaE2e(2.5);
  return {
    id: STANZA_E2E_LOOP_SONG_ID,
    ytId: null,
    title: STANZA_E2E_LOOP_SONG_TITLE,
    markers: [],
    stats: {},
    updatedAt: Date.now(),
    localAudioBlob: primary,
  };
}

export const STANZA_E2E_SOAK_SONG_ID = '__stanza_e2e_soak__';
export const STANZA_E2E_SOAK_SONG_TITLE = 'E2E Soak Song';

/**
 * Loop fixture for the leak soak — with the metronome AND drums switched on.
 *
 * The soak used to reuse {@link buildE2eSongWithLoopPlayback}, a bare audio row with no metronome,
 * no drums and no stems. Both AudioContext leaks it existed to catch lived in the metronome and
 * the drum scheduler, so 20 loop wraps never executed a line of the leaking code and the spec
 * stayed green through the crash the owner reported. A soak fixture has to enable the features
 * whose per-repeat allocation it is measuring.
 *
 * `metronomeSongCalibration` is required, not decorative: the drum scheduler and the click track
 * both no-op on an uncalibrated song, so without it `drumsEnabled` alone still schedules nothing.
 */
async function buildE2eSongWithSoakPlayback(): Promise<StanzaSong> {
  const primary = createMinimalWavBlobForStanzaE2e(2.5);
  return {
    id: STANZA_E2E_SOAK_SONG_ID,
    ytId: null,
    title: STANZA_E2E_SOAK_SONG_TITLE,
    markers: [],
    stats: {},
    updatedAt: Date.now(),
    localAudioBlob: primary,
    metronomeEnabled: true,
    metronomeSongCalibration: { bpm: 120, anchorMediaTime: 0, source: 'tap' },
    drumsEnabled: true,
    drumPattern: 'D---D---D---D---',
  };
}

export const STANZA_E2E_SECTION_BEATS_SONG_ID = '__stanza_e2e_section_beats__';
export const STANZA_E2E_SECTION_BEATS_SONG_TITLE = 'E2E Section Beats Song';

/**
 * The soak fixture's grid (120 BPM from 0, metronome and drums on) with sections that start on a
 * beat: Verse spans beats 4-8 (2-4 s). Looping it puts the next section's beat 1 exactly on the
 * loop end, and playing from it puts a beat exactly on the start position. Both used to go wrong
 * there (CUJ-005).
 */
async function buildE2eSongWithSectionBeats(): Promise<StanzaSong> {
  return {
    ...(await buildE2eSongWithSoakPlayback()),
    id: STANZA_E2E_SECTION_BEATS_SONG_ID,
    title: STANZA_E2E_SECTION_BEATS_SONG_TITLE,
    localAudioBlob: createMinimalWavBlobForStanzaE2e(8),
    markers: [
      { id: 'e2e_intro', time: 0, label: 'Intro' },
      { id: 'e2e_verse', time: 2, label: 'Verse' },
      { id: 'e2e_chorus', time: 4, label: 'Chorus' },
      { id: 'e2e_outro', time: 6, label: 'Outro' },
    ],
  };
}

export const STANZA_E2E_YOUTUBE_BEATS_SONG_TITLE = 'E2E YouTube Beats Song';

/** The section-beats song on YouTube, for a spec that stands in for the player. */
async function buildE2eSongWithYoutubeBeats(): Promise<StanzaSong> {
  return {
    ...(await buildE2eSongWithSectionBeats()),
    localAudioBlob: undefined,
    localMediaFingerprint: undefined,
    id: '__stanza_e2e_youtube_beats__',
    ytId: 'e2eYtBeats0',
    title: STANZA_E2E_YOUTUBE_BEATS_SONG_TITLE,
  };
}

/** ~3s local WAV for play-through / premature-metadata e2e. */
async function buildE2eSongWithPlaythrough(): Promise<StanzaSong> {
  const durationSec = 3;
  const primary = createMinimalWavBlobForStanzaE2e(durationSec);
  return {
    id: STANZA_E2E_PLAYTHROUGH_SONG_ID,
    ytId: null,
    title: STANZA_E2E_PLAYTHROUGH_SONG_TITLE,
    markers: [],
    stats: {},
    updatedAt: Date.now(),
    localAudioBlob: primary,
    localMediaFingerprint: `${primary.size}:${durationSec.toFixed(2)}`,
  };
}

export const STANZA_E2E_DUAL_SOURCE_SONG_ID = '__stanza_e2e_dual_source__';
export const STANZA_E2E_DUAL_SOURCE_SONG_TITLE = 'E2E Dual Source Song';

/**
 * YouTube song with an uploaded practice file — exercises the practice-source
 * switch. The yt id is syntactically valid but never loaded (source starts local).
 */
async function buildE2eSongWithDualSources(): Promise<StanzaSong> {
  const durationSec = 3;
  const primary = createMinimalWavBlobForStanzaE2e(durationSec);
  return {
    id: STANZA_E2E_DUAL_SOURCE_SONG_ID,
    ytId: 'e2eDualSrc0',
    title: STANZA_E2E_DUAL_SOURCE_SONG_TITLE,
    markers: [],
    stats: {},
    updatedAt: Date.now(),
    localAudioBlob: primary,
    practiceSource: 'local',
    localMediaFingerprint: `${primary.size}:${durationSec.toFixed(2)}`,
  };
}

export const STANZA_E2E_TRANSPOSED_SONG_ID = '__stanza_e2e_transposed__';
export const STANZA_E2E_TRANSPOSED_SONG_TITLE = 'E2E Transposed Song';
/** A burst of noise starts on each beat: 120 BPM from 0. */
export const STANZA_E2E_TRANSPOSED_BEAT_SEC = 0.5;

/** Silence with a 40 ms decaying burst of noise on every beat, so a recording can be timed. */
export async function createBeatWavBlob(durationSec: number): Promise<Blob> {
  const silent = createMinimalWavBlobForStanzaE2e(durationSec);
  const bytes = new Uint8Array(await silent.arrayBuffer());
  const sampleRate = 8000;
  let seed = 1;
  for (
    let beat = 0;
    beat < durationSec - 0.1;
    beat += STANZA_E2E_TRANSPOSED_BEAT_SEC
  ) {
    for (let i = 0; i < 320; i++) {
      seed = (seed * 16807) % 2147483647;
      const noise = (seed / 2147483647) * 2 - 1;
      bytes[44 + Math.round(beat * sampleRate) + i] =
        128 + Math.round(noise * 110 * Math.exp(-i / 80));
    }
  }
  return new Blob([bytes], { type: 'audio/wav' });
}

export type StanzaE2eTransposedSongOptions = {
  semitones: number;
  durationSec: number;
  stems?: number;
};

async function buildE2eTransposedSong({
  semitones,
  durationSec,
  stems = 0,
}: StanzaE2eTransposedSongOptions): Promise<StanzaSong> {
  const beats = await createBeatWavBlob(durationSec);
  return {
    id: STANZA_E2E_TRANSPOSED_SONG_ID,
    ytId: null,
    title: STANZA_E2E_TRANSPOSED_SONG_TITLE,
    markers: [],
    stats: {},
    updatedAt: Date.now(),
    localAudioBlob: beats,
    localTransposeSemitones: semitones,
    stems: Array.from({ length: stems }, (_, i) => ({
      id: `__stanza_e2e_transposed_stem_${i}__`,
      label: `E2E beat stem ${i + 1}`,
      localBlob: beats,
      gain: 0.5,
      muted: false,
    })),
  };
}

export type StanzaE2eWindowHooks = {
  seedTransposedSong: (
    options: StanzaE2eTransposedSongOptions
  ) => Promise<string>;
  seedSongWithStems: () => Promise<string>;
  seedSongWithDrumsPlayback: () => Promise<string>;
  seedSongWithLoopPlayback: () => Promise<string>;
  seedSongWithSoakPlayback: () => Promise<string>;
  seedSongWithSectionBeats: () => Promise<string>;
  seedSongWithYoutubeBeats: () => Promise<string>;
  seedSongWithPlaythrough: () => Promise<string>;
  seedSongWithPracticeRail: () => Promise<string>;
  seedSongWithDualSources: () => Promise<string>;
};

declare global {
  interface Window {
    __stanzaE2e?: StanzaE2eWindowHooks;
  }
}

/**
 * Installs `window.__stanzaE2e` for Playwright. Loaded from [`main.tsx`](../main.tsx) when
 * `localStorage.STANZA_E2E_HOOKS === '1'` (set by the e2e spec via `addInitScript`) in a bundle built with the e2e hooks (`LABS_E2E_HOOKS_COMPILED_IN`).
 */
export function installStanzaE2eHooks(): void {
  window.__stanzaE2e = {
    async seedSongWithStems() {
      const row = await buildE2eSongWithStems();
      await stanzaDb.songs.put(row);
      writeStanzaLastSelectedSongId(row.id);
      return row.id;
    },
    async seedSongWithDrumsPlayback() {
      const row = await buildE2eSongWithDrumsPlayback();
      await stanzaDb.songs.put(row);
      writeStanzaLastSelectedSongId(row.id);
      return row.id;
    },
    async seedSongWithLoopPlayback() {
      const row = await buildE2eSongWithLoopPlayback();
      await stanzaDb.songs.put(row);
      writeStanzaLastSelectedSongId(row.id);
      return row.id;
    },
    async seedSongWithSoakPlayback() {
      const row = await buildE2eSongWithSoakPlayback();
      await stanzaDb.songs.put(row);
      writeStanzaLastSelectedSongId(row.id);
      return row.id;
    },
    async seedSongWithSectionBeats() {
      const row = await buildE2eSongWithSectionBeats();
      await stanzaDb.songs.put(row);
      writeStanzaLastSelectedSongId(row.id);
      return row.id;
    },
    async seedSongWithYoutubeBeats() {
      const row = await buildE2eSongWithYoutubeBeats();
      await stanzaDb.songs.put(row);
      writeStanzaLastSelectedSongId(row.id);
      return row.id;
    },
    async seedSongWithPlaythrough() {
      const row = await buildE2eSongWithPlaythrough();
      await stanzaDb.songs.put(row);
      writeStanzaLastSelectedSongId(row.id);
      return row.id;
    },
    async seedSongWithPracticeRail() {
      const row = await buildE2eSongWithPracticeRail();
      await stanzaDb.songs.put(row);
      writeStanzaLastSelectedSongId(row.id);
      return row.id;
    },
    async seedTransposedSong(options) {
      const row = await buildE2eTransposedSong(options);
      await stanzaDb.songs.put(row);
      writeStanzaLastSelectedSongId(row.id);
      return row.id;
    },
    async seedSongWithDualSources() {
      const row = await buildE2eSongWithDualSources();
      await stanzaDb.songs.put(row);
      writeStanzaLastSelectedSongId(row.id);
      return row.id;
    },
  };
}
