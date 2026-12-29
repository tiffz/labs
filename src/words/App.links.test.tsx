// @vitest-environment jsdom
/**
 * A song lives in its link, so a link that opens as another song has lost someone's work. These run
 * the whole app, because the losses came from hooks that were each right by themselves.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SongSection } from '../shared/music/songSections';
import { LabsUndoProvider } from '../shared/undo/LabsUndoContext';
import { cancelPendingHistoryUpdates, flushPendingHistoryUpdates } from '../shared/utils/urlHistory';
import App from './App';
import { loadProsodyDictionary } from './utils/prosodyDictionary';
import { decodeBase64UrlUtf8, encodeBase64UrlUtf8 } from './utils/urlStateCodec';
import { DEFAULT_SECTIONS } from './utils/wordsAppDefaults';

// jsdom cannot draw a score. The downloads that wait for one need to hear that it is there.
vi.mock('./components/LyricScore', async () => {
  const { useEffect } = await import('react');
  return {
    default: function DrawnScore({ onDrawn }: { onDrawn?: () => void }) {
      useEffect(() => onDrawn?.(), [onDrawn]);
      return null;
    },
  };
});
// The default sound downloads ~2 MB of piano samples, and jsdom has no Web Audio to decode them.
const preloadedSounds = vi.hoisted(() => [] as string[]);
vi.mock('../shared/hooks/useSampledPianoPreload', () => ({
  useSampledPianoPreload: (sound: string) => void preloadedSounds.push(sound),
}));

const DEFAULT_LYRICS = DEFAULT_SECTIONS.map((section) => section.lyrics);
const FIRST_44_TEMPLATE = DEFAULT_SECTIONS[0].templateNotation;
/** The default song's rhythm, as links to it have carried it since songs had sections. */
const DEFAULT_RHYTHM =
  'T-K-TD---T---K-_|T---D---T-__T-K-|T--_____________|________________|T--KD-T-D--KD-T-|T--_____________|T-T--D__D-__D-T-|-DK-____________';
const EDITED = 'Happy river running home';
/** What a meter change by hand puts in every section. */
const FIRST_68_TEMPLATE = 'D-----D-----';

const section = (overrides: Partial<SongSection>): SongSection => ({
  ...DEFAULT_SECTIONS[0],
  id: 'shared-verse',
  lyrics: 'Tomorrow the guitar will record',
  chordProgressionInput: 'C-G',
  ...overrides,
});
const encodeSong = (sections: SongSection[], songKey = 'C') =>
  encodeBase64UrlUtf8(JSON.stringify({ sections, songKey }));

const SONG_44 = encodeSong([section({ templateNotation: 'D-D-__T-D---T---' })]);
const TEMPLATES_68 = ['D--T--D-T-T-', 'D-T-T-D--T--'];
const SONG_68 = encodeSong([
  section({ templateNotation: TEMPLATES_68[0] }),
  section({ id: 'shared-chorus', type: 'chorus', templateNotation: TEMPLATES_68[1] }),
]);

function open(link: string) {
  window.history.pushState({}, '', `/words/${link}`);
  render(
    <LabsUndoProvider>
      <App />
    </LabsUndoProvider>
  );
}

const param = (name: string) => {
  act(() => flushPendingHistoryUpdates());
  return new URLSearchParams(window.location.search).get(name);
};
const decoded = (name: string) => {
  const value = param(name);
  return value === null ? null : decodeBase64UrlUtf8(value);
};
const address = () => {
  act(() => flushPendingHistoryUpdates());
  return window.location.search;
};
const savedSections = () =>
  (JSON.parse(decoded('song') ?? '{"sections":[]}') as { sections: SongSection[] }).sections;
const templates = () => savedSections().map((saved) => saved.templateNotation);

const lyricFields = () => [
  ...document.querySelectorAll<HTMLTextAreaElement>('.words-section-textarea'),
];
const lyrics = () => lyricFields().map((field) => field.value);
const meter = () => screen.getByLabelText<HTMLSelectElement>('meter');
const typeLyrics = (text: string) => {
  fireEvent.change(lyricFields()[0], { target: { value: text } });
  address();
};
const pickMeter = (value: string) => {
  fireEvent.change(meter(), { target: { value } });
  address();
};
const styleButton = (name: 'Natural' | 'Groove') => {
  if (!screen.queryByRole('dialog', { name: 'Generation settings' })) {
    fireEvent.click(screen.getByRole('button', { name: 'Generation settings' }));
  }
  return screen.getByRole('button', { name });
};
const styleShown = () =>
  styleButton('Natural').getAttribute('aria-pressed') === 'true' ? 'Natural' : 'Groove';

async function travel(direction: 'back' | 'forward') {
  const arrived = new Promise((resolve) =>
    window.addEventListener('popstate', resolve, { once: true })
  );
  await act(async () => {
    window.history[direction]();
    await arrived;
  });
  address();
}

// Without it the app logs that it cannot start its audio.
vi.mock('../shared/audio/platform/hooks/useLookAheadBackingBeat', () => ({
  useLookAheadBackingBeat: () => undefined,
}));

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  cancelPendingHistoryUpdates();
});

describe('a song in 6/8', () => {
  it('opens from its link with the templates it was saved with', () => {
    open(`?song=${SONG_68}&time=6/8`);
    expect(templates()).toEqual(TEMPLATES_68);
    expect(meter().value).toBe('6/8');
    expect(param('song')).toBe(SONG_68);
  });

  it('gets the first 6/8 template in every section when the meter is changed by hand', () => {
    open(`?song=${SONG_44}`);
    pickMeter('6/8');
    expect(templates()).toEqual([FIRST_68_TEMPLATE]);
  });

  it('comes back with its own templates after its meter was changed by hand', async () => {
    open(`?song=${SONG_68}&time=6/8`);
    pickMeter('4/4');
    expect(templates()).toEqual([FIRST_44_TEMPLATE, FIRST_44_TEMPLATE]);
    await travel('back');
    expect(meter().value).toBe('6/8');
    expect(templates()).toEqual(TEMPLATES_68);
  });
});

describe('the Back button', () => {
  it('takes one step for a run of typing, and another after a pause', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    open('');
    address();
    const type = (text: string) => {
      for (let end = 1; end <= text.length; end += 1) {
        now += 300;
        typeLyrics(text.slice(0, end));
      }
    };
    const entries = window.history.length;
    type('river');
    now += 2000;
    type('ocean');
    expect(window.history.length).toBe(entries + 2);
    await travel('back');
    expect(lyrics()[0]).toBe('river');
    await travel('back');
    expect(lyrics()).toEqual(DEFAULT_LYRICS);
  });

  it('goes from an edited song to the default song, and Forward returns the edit', async () => {
    open('');
    address();
    typeLyrics(EDITED);
    const edited = address();
    await travel('back');
    expect(lyrics()).toEqual(DEFAULT_LYRICS);
    await travel('forward');
    expect(lyrics()).toEqual([EDITED, DEFAULT_LYRICS[1]]);
    expect(address()).toBe(edited);
  });

  it('restores the default song in an entry that holds only its rhythm', async () => {
    const rhythm = 'D---T---K---T---|D-T-D-T-D-T-D-T-';
    const link = `?pat64=${encodeBase64UrlUtf8(rhythm)}`;
    open(link);
    typeLyrics(EDITED);
    expect(decoded('pat64')).not.toBe(rhythm);
    await travel('back');
    expect(lyrics()).toEqual(DEFAULT_LYRICS);
    expect(address()).toBe(link);
  });

  it('restores the meter of an entry that leaves it out because it is 4/4', async () => {
    open(`?song=${SONG_44}`);
    const link = address();
    pickMeter('6/8');
    await travel('back');
    expect(meter().value).toBe('4/4');
    expect(address()).toBe(link);
  });

  it('restores the metronome of an entry that leaves it out because it is on', async () => {
    open('');
    address();
    const metronome = () => document.querySelector('.words-metronome-toggle')!;
    fireEvent.click(metronome());
    expect(param('met')).toBe('0');
    expect(metronome().classList).not.toContain('is-on');
    await travel('back');
    expect(metronome().classList).toContain('is-on');
  });

  it('returns to a change that was undone by hand', async () => {
    open('');
    address();
    const metronome = () => document.querySelector('.words-metronome-toggle')!;
    fireEvent.click(metronome());
    expect(param('met')).toBe('0');
    fireEvent.click(metronome());
    expect(param('met')).toBeNull();
    await travel('back');
    expect(metronome().classList).not.toContain('is-on');
  });

  it('keeps the song it opened when that is edited at once', async () => {
    open('');
    address();
    typeLyrics(EDITED);
    await travel('back');
    // The rhythm of a space is the same, so only the song changes in the address.
    typeLyrics(`${DEFAULT_LYRICS[0]} `);
    await travel('back');
    expect(lyrics()).toEqual(DEFAULT_LYRICS);
  });

  it.each([
    ['lyrics only', `?l=${encodeBase64UrlUtf8('Ocean wind')}`],
    ['a key only', '?ckey=D'],
    ['a meter only', '?time=6/8'],
  ])('keeps the edit ahead of it after a link with %s', async (_format, link) => {
    open(link);
    const opened = lyrics();
    const entries = window.history.length;
    address();
    // Rewriting the link in today's format is no step of the user's.
    expect(window.history.length).toBe(entries);
    typeLyrics(EDITED);
    await travel('back');
    expect(lyrics()).toEqual(opened);
    await travel('forward');
    expect(lyrics()[0]).toBe(EDITED);
  });
});

describe('the address of the default song', () => {
  it('is clean', () => {
    open('');
    expect(address()).toBe('');
  });

  it('holds only what differs from the default', () => {
    open('?bpm=130');
    expect(address()).toBe('?bpm=130');
  });

  it('drops the rhythm that earlier versions put there, and still opens with it', () => {
    open(`?pat64=${encodeBase64UrlUtf8(DEFAULT_RHYTHM)}`);
    expect(lyrics()).toEqual(DEFAULT_LYRICS);
    expect(address()).toBe('?style=groove');
    expect(styleShown()).toBe('Groove');
  });
});

/** Links hold lyrics, not rhythms, so a link that changes style changes someone's song. */
describe('the rhythm style of a link', () => {
  const lyricsOnly = `l=${encodeBase64UrlUtf8(EDITED)}`;

  it.each([
    ['a song', `?song=${SONG_44}`],
    ['lyrics', `?${lyricsOnly}`],
    ['settings', `?gs=${encodeBase64UrlUtf8(JSON.stringify({ v: 2, m: 37, sa: 1, wa: 2 }))}`],
    ['a rhythm', '?pat=D---T---K---T---'],
    ['only a tempo', '?bpm=130'],
    ['only a meter', '?time=6/8'],
  ])('is Groove when the link holds %s from before styles', (_format, link) => {
    open(link);
    expect(styleShown()).toBe('Groove');
    expect(param('style')).toBeNull();
  });

  it('is Natural for a new song, and stays so once the song is edited and opened again', () => {
    open('');
    expect(styleShown()).toBe('Natural');
    typeLyrics(DEFAULT_LYRICS[1]);
    expect(param('style')).toBe('natural');
    const link = address();
    const rhythm = decoded('pat64');
    cleanup();
    open(link);
    expect(styleShown()).toBe('Natural');
    expect(decoded('pat64')).toBe(rhythm);
    expect(address()).toBe(link);
  });

  it('is Natural for a visitor whose address holds only other sites’ params', () => {
    open('?utm_source=mail');
    expect(styleShown()).toBe('Natural');
  });

  it('is kept when Groove is chosen for a new song, and Back undoes it', async () => {
    open('');
    address();
    fireEvent.click(styleButton('Groove'));
    expect(address()).toBe('?style=groove');
    await travel('back');
    expect(styleShown()).toBe('Natural');
  });

  it('can change to Natural on an old song, and the song’s own groove rules come back with Groove', () => {
    const link = `?song=${SONG_44}&gs=${encodeBase64UrlUtf8(JSON.stringify({ v: 2, m: 37, sa: 1, wa: 2 }))}`;
    open(link);
    fireEvent.click(styleButton('Natural'));
    const settings = param('gs');
    const natural = decoded('pat64');
    fireEvent.click(styleButton('Groove'));
    expect(param('gs')).toBe(settings);
    expect(param('style')).toBeNull();
    expect(decoded('pat64')).not.toBe(natural);
  });
});

describe('a link that cannot be read', () => {
  it.each([
    ['song', `?song=${SONG_44.slice(0, 80)}&bpm=120`],
    ['settings part', `?gs=${encodeBase64UrlUtf8('{"v":3,"r"')}`],
  ])('keeps its address when the %s in it is cut short, and an entry to return to', async (_part, link) => {
    open(link);
    expect(lyrics()).toEqual(DEFAULT_LYRICS);
    expect(address()).toBe(link);
    typeLyrics(EDITED);
    expect(address()).not.toBe(link);
    await travel('back');
    expect(address()).toBe(link);
  });
});

/** Each row is what the link opened as before `readWordsLink` existed. */
describe('a link in an older format', () => {
  const templates44 = ['D-T-__T-D---T---', 'D--KD-T-D--KD-T-'];
  const happy = `l=${encodeBase64UrlUtf8(EDITED)}`;

  it.each([
    ['lyrics', `?${happy}`, EDITED, templates44, '4/4'],
    ['lyrics and a meter', `?${happy}&time=6/8`, EDITED, [FIRST_68_TEMPLATE, FIRST_68_TEMPLATE], '6/8'],
    ['a meter', '?time=6/8', DEFAULT_LYRICS[0], [FIRST_68_TEMPLATE, FIRST_68_TEMPLATE], '6/8'],
  ])('that holds %s opens the same song', (_format, link, firstLyrics, expected, expectedMeter) => {
    open(link);
    expect(lyrics()).toEqual([firstLyrics, DEFAULT_LYRICS[1]]);
    expect(templates()).toEqual(expected);
    expect(meter().value).toBe(expectedMeter);
  });

  it('that holds a plain rhythm keeps it', () => {
    open('?pat=D---T---K---T---');
    expect(lyrics()).toEqual(DEFAULT_LYRICS);
    expect(decoded('pat64')).toBe('D---T---K---T---');
  });

  it.each([
    ['version 2', { v: 2, m: 37, sa: 1, wa: 2 }, 'D-K-TK---T---K-_|D---T---D-__T-K-'],
    ['slider', { adventurousness: 50, dottedBias: 40, alignWordStartsToBeats: 80 }, 'D-TK__TKD---____|D-TK__TKD---____'],
  ])('that holds %s settings makes the same rhythm', (_format, settings, rhythm) => {
    open(`?gs=${encodeBase64UrlUtf8(JSON.stringify(settings))}`);
    expect(decoded('pat64')?.split('|').slice(0, 2).join('|')).toBe(rhythm);
  });
});

describe('the sampled piano download', () => {
  it('starts for the default sound once the score has drawn', async () => {
    preloadedSounds.length = 0;
    open('');
    expect(preloadedSounds).not.toContain('piano-sampled');
    await waitFor(() => expect(preloadedSounds.at(-1)).toBe('piano-sampled'));
  });

  it('never starts for a link that names the synth', async () => {
    preloadedSounds.length = 0;
    open('?csnd=piano');
    // The piano's turn comes after the dictionary.
    await act(async () => loadProsodyDictionary());
    expect(preloadedSounds.length).toBeGreaterThan(0);
    expect(preloadedSounds).not.toContain('piano-sampled');
  });
});
