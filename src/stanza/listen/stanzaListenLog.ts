/**
 * How listening went, on this device only: the beta's evidence for tuning the pass mark.
 *
 * Holds no audio, title or link, and nothing sends it. Read it with `__stanzaListenLog()`.
 * Keep it out of Drive backup and the song row: it describes the detector, not the user's work.
 */
import type { StanzaListenProblem } from './StanzaListenPanel';

const KEY = 'stanza:listen-log:v1';
const MOST = 50;

interface StanzaListenNote {
  songId: string;
  at: string;
  bpm?: number;
  score?: number;
  problem?: StanzaListenProblem;
  /** In order: 'yes', a fix, or either with 'later-' when checked late in the song. */
  answers: string[];
}

function read(): StanzaListenNote[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? (saved as StanzaListenNote[]) : [];
  } catch {
    return [];
  }
}

function write(notes: StanzaListenNote[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(notes.slice(-MOST)));
  } catch {
    // Full or blocked storage: practice matters more than the notes.
  }
}

export function noteListen(note: Omit<StanzaListenNote, 'at' | 'answers'>) {
  write([...read(), { ...note, at: new Date().toISOString(), answers: [] }]);
}

/** Files the answer under the song's latest listen that found a tempo. */
export function noteBeatAnswer(songId: string, answer: string) {
  const notes = read();
  const latest = notes
    .filter((n) => n.songId === songId && n.bpm != null)
    .pop();
  if (!latest) return;
  latest.answers.push(answer);
  write(notes);
}

/** Short enough to paste in a message. Songs are numbered, not named. */
export function stanzaListenReport(): string {
  const songs: string[] = [];
  const lines = read().map((n) => {
    if (!songs.includes(n.songId)) songs.push(n.songId);
    const found =
      n.bpm == null
        ? `no tempo (${n.problem ?? 'unknown'})`
        : `${n.bpm} BPM, score ${n.score?.toFixed(2) ?? '?'}: ${n.answers.join(', ') || 'no answer'}`;
    return `${n.at.slice(0, 10)} song ${songs.indexOf(n.songId) + 1}: ${found}`;
  });
  return lines.join('\n') || 'No listens yet.';
}
