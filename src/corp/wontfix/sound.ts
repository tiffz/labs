/** Small synthesized sounds, so there are no audio files to load or license. Silent until the first press. */
import type { Game, Stamp } from './game';

const MUTE_KEY = 'corp-wontfix-muted';
type Note = [
  frequency: number,
  start: number,
  length: number,
  type?: OscillatorType,
  slideTo?: number,
];

const NOTES: Partial<Record<Stamp, Note[]>> = {
  reassigned: [
    [220, 0, 0.07, 'square', 440],
    [660, 0.08, 0.09, 'square'],
  ],
  wontfix: [[180, 0, 0.18, 'sawtooth', 720]],
  launched: [[140, 0, 0.28, 'sawtooth', 980]],
  later: [[180, 0, 0.1, 'triangle', 300]],
  wall: [[110, 0, 0.09, 'square', 60]],
  duplicate: [
    [330, 0, 0.06, 'square'],
    [330, 0.08, 0.06, 'square'],
  ],
  fixed: [
    [392, 0, 0.07, 'square'],
    [523, 0.07, 0.07, 'square'],
    [784, 0.14, 0.13, 'square'],
  ],
  attended: [
    [330, 0, 0.12, 'triangle', 220],
    [220, 0.12, 0.2, 'triangle', 150],
  ],
  replied: [
    [880, 0, 0.05, 'sine'],
    [880, 0.08, 0.05, 'sine'],
    [880, 0.16, 0.05, 'sine'],
  ],
  approved: [
    [523, 0, 0.09, 'square'],
    [659, 0.09, 0.09, 'square'],
    [784, 0.18, 0.09, 'square'],
    [1047, 0.27, 0.22, 'square'],
  ],
  more: [
    [523, 0, 0.09, 'square'],
    [659, 0.09, 0.09, 'square'],
    [466, 0.2, 0.25, 'square', 330],
  ],
  muted: [[500, 0, 0.09, 'sine', 200]],
  returned: [
    [440, 0, 0.1, 'square', 330],
    [330, 0.12, 0.16, 'square', 220],
  ],
  bounced: [[300, 0, 0.12, 'square', 180]],
  left: [
    [392, 0, 0.12, 'triangle'],
    [330, 0.13, 0.12, 'triangle'],
    [262, 0.26, 0.3, 'triangle'],
  ],
  grew: [[160, 0, 0.2, 'sawtooth', 240]],
  hit: [[150, 0, 0.14, 'sawtooth', 50]],
  energy: [
    [523, 0, 0.06, 'sine'],
    [784, 0.06, 0.1, 'sine'],
  ],
  found: [
    [659, 0, 0.06, 'square'],
    [988, 0.06, 0.1, 'square'],
  ],
};
const DING: Note[] = [
  [1319, 0, 0.5, 'sine'],
  [1047, 0.28, 0.8, 'sine'],
];
const HOME: Note[] = [
  [392, 0, 0.2, 'triangle'],
  [330, 0.2, 0.2, 'triangle'],
  [294, 0.4, 0.2, 'triangle'],
  [262, 0.6, 0.5, 'triangle'],
];
/** Sixteen notes of elevator music, which is all anyone ever hears. */
const MUZAK: Note[] = [
  392, 494, 587, 494, 440, 523, 659, 523, 392, 494, 587, 740, 659, 587, 494,
  440,
].map((frequency, i) => [frequency, 0.9 + i * 0.24, 0.2, 'sine']);

export function createSound() {
  let context: AudioContext | null = null;
  let playing: OscillatorNode[] = [];
  let muted = false;
  try {
    muted = window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    // Storage is blocked. Sound just starts on.
  }

  const play = (notes: Note[], volume: number) => {
    if (muted || !context) return;
    const now = context.currentTime;
    for (const [frequency, start, length, type = 'square', slideTo] of notes) {
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.type = type;
      tone.frequency.setValueAtTime(frequency, now + start);
      if (slideTo)
        tone.frequency.exponentialRampToValueAtTime(
          slideTo,
          now + start + length
        );
      gain.gain.setValueAtTime(volume, now + start);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + length);
      tone.connect(gain).connect(context.destination);
      tone.start(now + start);
      tone.stop(now + start + length);
      playing.push(tone);
    }
  };
  const hush = () => {
    for (const tone of playing) tone.disconnect();
    playing = [];
  };

  return {
    /** Browsers only allow sound after a press, so call this from one. */
    wake() {
      if (muted) return;
      context ??= new AudioContext();
      if (context.state === 'suspended') void context.resume();
    },
    turn(before: Game, after: Game) {
      playing = playing.slice(-40);
      if (after.phase !== before.phase) {
        if (after.phase === 'lift') play([...DING, ...MUZAK], 0.05);
        else if (after.phase === 'shipped')
          play([...(NOTES.approved ?? []), ...DING], 0.06);
        else if (after.phase === 'home') play(HOME, 0.06);
        return;
      }
      for (const { stamp } of after.events.slice(0, 3))
        play(NOTES[stamp] ?? [], 0.05);
      if (
        after.events.length === 0 &&
        (after.player.x !== before.player.x ||
          after.player.y !== before.player.y)
      )
        play([[after.turn % 2 ? 95 : 85, 0, 0.03, 'triangle']], 0.05);
    },
    hush,
    get muted() {
      return muted;
    },
    toggle() {
      muted = !muted;
      hush();
      try {
        window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
      } catch {
        // Storage is blocked. The choice lasts until the page closes.
      }
      return muted;
    },
    close() {
      hush();
      void context?.close();
      context = null;
    },
  };
}
export type Sound = ReturnType<typeof createSound>;
