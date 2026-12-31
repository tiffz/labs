/** One measure of a grand staff: its notes, how VexFlow spaces them, and how much room they take. */
import { Dot, Formatter, StaveNote, Voice } from 'vexflow/core';
import type { ChordProgressionState } from '../types';
import { midiToPitchStringForKey } from '../../shared/music/scoreTypes';
import type { generateStyledChordNotes } from './chordStyling';

function notesToStaveNote(
  notes: number[],
  duration: string,
  clef: 'bass' | 'treble',
  key: string
): StaveNote {
  if (notes.length === 0) {
    const restPitch = clef === 'bass' ? 'd/3' : 'b/4';
    const restDuration = duration.includes('r') ? duration : duration + 'r';
    const staveNote = new StaveNote({
      keys: [restPitch],
      duration: restDuration,
      clef: clef,
    });
    return staveNote;
  }
  
  const pitches = notes.map((midiNote) => midiToPitchStringForKey(midiNote, key));
  const isDotted = duration.includes('d') && !duration.includes('r');
  
  const staveNote = new StaveNote({
    keys: pitches,
    duration: duration,
    clef: clef,
    autoStem: false,
  });

  const normalizedDuration = duration.replace('r', '').replace('d', '');
  const isWholeNote = normalizedDuration === 'w';
  const isLikelyBeamed = normalizedDuration === '8' || normalizedDuration === '16';
  if (!isWholeNote && !isLikelyBeamed) {
    staveNote.setStemDirection(clef === 'treble' ? 1 : -1);
  }
  
  if (isDotted) {
    Dot.buildAndAttach([staveNote], { all: true });
  }
  
  return staveNote;
}

/** The top of a drawn note, with its stem and beam. A chord's name goes above it. */
export function noteTopY(note: StaveNote): number {
  const headY = note.getBoundingBox().getY();
  return note.isRest() || !note.hasStem() ? headY : Math.min(headY, note.getStemExtents().topY);
}

type StyledChord = ReturnType<typeof generateStyledChordNotes>;

export function buildMeasure(
  styledChord: StyledChord,
  { key, timeSignature }: Pick<ChordProgressionState, 'key' | 'timeSignature'>
) {
  const trebleNotes = styledChord.trebleNotes.map((group) =>
    notesToStaveNote(group.notes, group.duration, 'treble', key)
  );
  const bassNotes = styledChord.bassNotes.map((group) =>
    notesToStaveNote(group.notes, group.duration, 'bass', key)
  );
  const toVoice = (notes: StaveNote[]) =>
    new Voice({ numBeats: timeSignature.numerator, beatValue: timeSignature.denominator })
      .setStrict(true)
      .addTickables(notes);
  return {
    trebleNotes,
    bassNotes,
    trebleVoice: toVoice(trebleNotes),
    bassVoice: toVoice(bassNotes),
  };
}

export function formatMeasure({ trebleVoice, bassVoice }: ReturnType<typeof buildMeasure>, width: number) {
  // One joinVoices per staff. Joined together, VexFlow takes the two staves for one, sees the notes
  // collide, and moves the bass note to the right of the chord it sounds with.
  new Formatter()
    .joinVoices([trebleVoice])
    .joinVoices([bassVoice])
    .format([trebleVoice, bassVoice], width);
}

/** How far the notes really reach. VexFlow runs past the width it is given when they do not fit. */
export function notesWidth({ trebleNotes, bassNotes }: ReturnType<typeof buildMeasure>): number {
  return Math.max(
    ...[...trebleNotes, ...bassNotes].map((note) => {
      const context = note.checkTickContext();
      return context.getX() + context.getWidth();
    })
  );
}
