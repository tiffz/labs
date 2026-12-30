import { syllable } from './placement';
import type { NoteResult, TakeScore } from './scoring/scoreTake';
import type { Tune } from './types';

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

function place(tune: Tune, result: NoteResult): string {
  const note = tune.notes[result.noteIndex]!;
  const name = syllable(note.fromDo ?? 0) ?? 'A note';
  const bar = Math.floor(note.startBeat / tune.beatsPerBar) + 1;
  return `${name[0]!.toUpperCase()}${name.slice(1)} in bar ${bar}`;
}

/** One headline, and at most 2 things to work on. More than that is noise after a 10-second tune. */
export function describeTake(score: TakeScore, tune: Tune): { headline: string; details: string[] } {
  const heard = score.notes.filter((n) => n.verdict !== 'unheard').length;
  if (heard < score.total / 2) {
    return { headline: "We couldn't hear you well", details: ['Move closer to the mic, or sing a little louder.'] };
  }
  if (score.shiftedBy !== null) {
    const semitones = Math.max(1, Math.round(Math.abs(score.shiftedBy)));
    // Any octave counts, so a big miss could be from above or below. Do not guess which.
    if (semitones > 3) {
      return { headline: 'Right tune, wrong starting note', details: ['Hear the key again, then start from its do.'] };
    }
    const way = score.shiftedBy < 0 ? 'low' : 'high';
    return {
      headline: 'Right tune, wrong starting note',
      details: [`It all sat about ${plural(semitones, 'semitone')} too ${way}. Hear the key again first.`],
    };
  }
  const details = [
    ...score.notes
      .filter((n) => n.verdict === 'low' || n.verdict === 'high')
      .map((n) => `${place(tune, n)} was too ${n.verdict}.`),
    ...score.notes
      .filter((n) => n.verdict === 'right' && (n.timing === 'early' || n.timing === 'late'))
      .map((n) => `${place(tune, n)} came in ${n.timing}.`),
    ...score.notes.filter((n) => n.verdict === 'unheard').map((n) => `We couldn't hear ${place(tune, n).replace(/^./, (c) => c.toLowerCase())}.`),
  ];
  return {
    headline: score.right === score.total ? 'Every note right' : `${score.right} of ${plural(score.total, 'note')} right`,
    details: details.slice(0, 2),
  };
}
