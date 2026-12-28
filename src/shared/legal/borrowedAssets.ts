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
    // Byte for byte the DomesticLivingRoom.m4a in github.com/andigamesandmusic/Reverb.js. The license
    // is from a saved copy of openairlib.net/auralizationdb/content/domestic-living-room, in
    // github.com/bsnacks000/Impulse-Response-DB-WebCrawler. Reverb.js records the same one.
    paths: ['src/drums/assets/sounds/domestic-living-room.mp4'],
    source: 'https://www.openair.hosted.york.ac.uk/',
    license: 'Public domain (Creative Commons)',
    status: 'credited',
    credit: 'Domestic Living Room from OpenAIR',
  },
  {
    paths: ['public/count/voice/joe/'],
    source: 'https://github.com/OHF-Voice/voice-datasets',
    license: 'CC0',
    status: 'credited',
    credit: 'Joe, a voice made with Piper',
  },
];
