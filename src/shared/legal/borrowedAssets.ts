/**
 * Where every sound, video, 3D model and font in this repo came from. `borrowedAssets.test.ts` fails
 * for a file that is not here, so nobody has to remember later.
 *
 * To add one: read the license at its source, add a row, and credit it on
 * `public/legal/credits.html`. Credit it even when the license does not ask.
 */
export type BorrowedAsset = {
  /** Repo paths, or the start of the address for files another site hosts. A folder ends in `/`. */
  paths: string[];
  source: string;
  license: string;
} & (
  | {
      status: 'credited';
      /** Words that must appear on the credits page. */
      credit: string;
    }
  | { status: 'ours' }
  | {
      /** The source or license is not settled. Say what would settle it. Do not add new ones. */
      status: 'unresolved';
      todo: string;
    }
);

export const BORROWED_ASSETS: BorrowedAsset[] = [
  {
    paths: ['https://tonejs.github.io/audio/salamander/'],
    source: 'https://sfzinstruments.github.io/pianos/salamander',
    license: 'CC BY 3.0',
    status: 'credited',
    credit: 'Salamander Grand Piano by Alexander Holm',
  },
  {
    paths: ['dum', 'tak', 'ka', 'slap1', 'slap2', 'slap3'].map(
      (stroke) => `src/drums/assets/sounds/${stroke}.wav`
    ),
    source: 'https://www.amirschoolofmusic.com/',
    license: 'Given by the player for use in these apps',
    status: 'credited',
    credit: 'Amir Etemadzadeh of the Amir School of Music',
  },
  {
    paths: ['public/muscle/models/'],
    source: 'https://github.com/Z-Anatomy/Models-of-human-anatomy',
    license: 'CC BY-SA 4.0',
    status: 'credited',
    credit: 'Z-Anatomy',
  },
  {
    paths: ['src/shared/ui/icons/material-symbols-labs.woff2'],
    source: 'https://github.com/google/material-design-icons',
    license: 'Apache 2.0',
    status: 'credited',
    credit: 'Material Symbols by Google',
  },
  {
    paths: ['src/drums/assets/sounds/click.mp3'],
    source:
      'Unknown. Maybe https://pixabay.com/sound-effects/film-special-effects-metronome-85688/',
    license: 'Unknown',
    status: 'unresolved',
    todo: 'Compare it with the Pixabay file, or replace it with a click made here.',
  },
  {
    paths: ['src/drums/assets/sounds/domestic-living-room.mp4'],
    source: 'https://www.openair.hosted.york.ac.uk/',
    license: 'Unknown. Each OpenAIR contributor picks one.',
    status: 'unresolved',
    todo: "Read the license on the recording's own page and credit it, or use the generated reverb.",
  },
  {
    paths: ['public/count/voice/'],
    source:
      'The macOS system voice, through scripts/generate-pulse-voice-pack.mjs',
    license:
      'Apple macOS license, which seems to rule out sharing system voices in public',
    status: 'unresolved',
    todo: 'Record a person, or generate the pack with a voice whose license allows sharing.',
  },
];
