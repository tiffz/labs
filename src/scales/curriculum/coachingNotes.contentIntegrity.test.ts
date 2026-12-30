import { describe, expect, it } from 'vitest';
import { generateScoreForExercise } from './scoreGenerator';
import { TIERS } from './tiers';
import type { ExerciseDefinition } from './types';

/**
 * Facts stated in the coaching notes: how many sharps or flats, which note is raised, which notes
 * are in the chord, which finger starts, where the thumb goes, and which key is the relative.
 *
 * Notes and key facts are worked out here from the step pattern and one letter per degree. Fingers
 * are read off the printed score, which `fingerings.contentIntegrity.test.ts` holds to published
 * tables, so a note cannot tell the learner one finger while the score shows another.
 */
const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'];

const mod12 = (n: number) => ((n % 12) + 12) % 12;
const pitchClass = (note: string) =>
  mod12(NATURAL[LETTERS.indexOf(note[0]!)]! + (note[1] === '#' ? 1 : note[1] === 'b' ? -1 : 0));

/** Seven note names from the tonic, one letter each. */
function spell(tonic: string, steps: number[]): string[] {
  return steps.map((step, i) => {
    const letter = (LETTERS.indexOf(tonic[0]!) + i) % 7;
    const shift = mod12(pitchClass(tonic) + step - NATURAL[letter]! + 6) - 6;
    return LETTERS[letter]! + (shift < 0 ? 'b' : '#').repeat(Math.abs(shift));
  });
}

const isMinor = (ex: ExerciseDefinition) => ex.kind.includes('minor');
const naturalScale = (ex: ExerciseDefinition) => spell(ex.key, isMinor(ex) ? MINOR : MAJOR);

type Hand = 'right' | 'left';

/** One octave going up, as printed: which finger plays which note. */
function printed(ex: ExerciseDefinition, hand: Hand): { finger: number; note: string }[] {
  const stage = ex.stages.find((s) => s.octaves === 1 && (s.hand === hand || s.hand === 'both'))!;
  const score = generateScoreForExercise({
    exerciseId: ex.id,
    stageId: stage.id,
    key: ex.key,
    kind: ex.kind,
    hand: stage.hand,
    bpm: stage.bpm,
    useMetronome: stage.useMetronome,
    subdivision: stage.subdivision,
    clickMode: stage.clickMode ?? 'beat',
    mutePlayback: stage.mutePlayback,
    octaves: 1,
    purpose: 'new',
  })!;
  const notes = score.parts
    .find((p) => p.hand === hand)!
    .measures.flatMap((m) => m.notes)
    .filter((n) => !n.rest);
  return notes
    .slice(0, (notes.length + 1) / 2)
    .map((n) => ({ finger: n.finger!, note: n.spelling![0]!.split('/')[0]! }));
}

const fingers = (ex: ExerciseDefinition, hand: Hand) => printed(ex, hand).map((n) => n.finger).join('-');
const ALL_EXERCISES = TIERS.flatMap((t) => t.exercises);
const cMajor = ALL_EXERCISES.find((ex) => ex.id === 'C-major-scale')!;

interface Note {
  id: string;
  ex: ExerciseDefinition;
  hands: Hand[];
  text: string;
}

const NOTES: Note[] = TIERS.flatMap((t) => t.exercises).flatMap((ex): Note[] => {
  const g = ex.guidance;
  if (!g) return [];
  if (typeof g === 'string') return [{ id: ex.id, ex, hands: ['right', 'left'], text: g }];
  return (['right', 'left', 'both'] as const).flatMap((hand) => {
    const text = g[hand];
    return text ? [{ id: `${ex.id} ${hand}`, ex, hands: hand === 'both' ? ['right', 'left'] : [hand], text }] : [];
  });
}).map((n) => ({ ...n, text: n.text.replaceAll('\u266F', '#').replaceAll('\u266D', 'b') }));

type Claim = [claimed: string, actual: string];
const NOTE = '[A-G][#b]?';

/** Every checkable statement in a note, paired with what theory or the printed score says. */
function claimsIn({ ex, hands, text }: Note): Claim[] {
  const claims: Claim[] = [];
  const each = (pattern: string, claim: (m: RegExpMatchArray) => Claim[] | undefined) => {
    for (const m of text.matchAll(new RegExp(pattern, 'gi'))) claims.push(...(claim(m) ?? []));
  };
  const scale = naturalScale(ex);
  const marks = scale.filter((n) => n.length > 1);

  each('\\b(one|two|three|four|five|six|seven) (sharp|flat)s?\\b(?: \\(([^)]*)\\))?', (m) => {
    const sign = m[2]!.toLowerCase() === 'sharp' ? '#' : 'b';
    const count = marks.filter((n) => n[1] === sign).length;
    const named = m[3]?.split(', ').sort().join();
    return [
      [`${m[1]!.toLowerCase()} ${m[2]}`, `${NUMBER_WORDS[count]!.toLowerCase()} ${m[2]}`],
      ...(named ? [[named, [...marks].sort().join()] as Claim] : []),
    ];
  });
  each(`raised 7 \\((${NOTE})(?: natural)?\\)`, (m) => [
    [m[1]!, spell(ex.key, [0, 2, 3, 5, 7, 8, 11])[6]!],
    ['harmonic-minor-scale', ex.kind],
  ]);
  each(`raised 6-7(?:[^.;(]*\\((${NOTE}), (${NOTE})( natural)?\\))?`, (m) => {
    const raised = spell(ex.key, [0, 2, 3, 5, 7, 9, 11]).slice(5);
    return [
      ['melodic-minor-scale', ex.kind],
      ...(m[1] ? [[`${m[1]}, ${m[2]}`, raised.join(', ')] as Claim] : []),
    ];
  });
  each(`\\b(${NOTE}(?:-${NOTE}){2,})(?![\\w#-])`, (m) => {
    const notes = m[1]!.split('-');
    const want = notes.length === 3 ? [scale[0], scale[2], scale[4]] : scale.slice(0, 5);
    return [[notes.join('-'), want.join('-')]];
  });
  each(`\\brelative (?:of |major )?(${NOTE}) major|same notes as (${NOTE}) major`, (m) => {
    const other = spell((m[1] ?? m[2])!, MAJOR);
    return [[[...other].sort().join(), [...scale].sort().join()]];
  });
  each(`(${NOTE}) (parallel|relative) major`, (m) => [
    [m[1]!, m[2]!.toLowerCase() === 'parallel' ? ex.key : scale[2]!],
  ]);
  each('\\b(RH|LH)(?: starts)?(?: is)? on (thumb|[1-5])\\b', (m) => {
    const hand = m[1]!.toUpperCase() === 'RH' ? 'right' : 'left';
    return [[m[2] === 'thumb' ? '1' : m[2]!, String(printed(ex, hand)[0]!.finger)]];
  });
  each('\\bends on ([1-5]) at top', (m) => [[m[1]!, String(printed(ex, hands[0]!).at(-1)!.finger)]]);
  each(`\\bthumb on (?:2nd note )?(${NOTE})\\b`, (m) => [
    [m[1]!, printed(ex, hands[0]!).find((n) => n.finger === 1)?.note ?? 'no note'],
  ]);
  each(`\\bthumbs only on (${NOTE}) and (${NOTE})`, (m) => [
    [
      [m[1], m[2]].sort().join(),
      printed(ex, hands[0]!).filter((n) => n.finger === 1).map((n) => n.note).sort().join(),
    ],
  ]);
  each(`finger ([1-5]) on (${NOTE})`, (m) => [
    [m[2]!, printed(ex, 'right').find((n) => n.finger === Number(m[1]))?.note ?? 'no note'],
  ]);
  each('\\b(1-2-3-5|5-3-2-1)\\b', (m) => [[m[1]!, fingers(ex, m[1] === '1-2-3-5' ? 'right' : 'left')]]);
  each('\\b(RH|LH) ([15])-([15])\\b(?!-)', (m) => {
    const play = printed(ex, m[1]!.toUpperCase() === 'RH' ? 'right' : 'left');
    return [[`${m[2]}-${m[3]}`, `${play[0]!.finger}-${play.at(-1)!.finger}`]];
  });
  // Where the thumb lands partway up the scale.
  each(`(?:tucks under|thumb-under after) 3 on (${NOTE})`, (m) => [
    [m[1]!, printed(ex, hands[0]!).slice(1, -1).find((n) => n.finger === 1)?.note ?? 'no note'],
  ]);
  each('matches F-major fingering', () => [
    [fingers(TIERS.flatMap((t) => t.exercises).find((e) => e.id === 'F-major-scale')!, 'left'), fingers(ex, 'left')],
  ]);
  // "Same shape" compares the hand's outline, not its fingers, so only these wordings count.
  each(`(?:fingered like|same(?: (?:fingering(?: frame)?|frame))? as) (${NOTE}) (major|natural minor)`, (m) => {
    const id = `${m[1]!}-${m[2]!.toLowerCase().replace(' ', '-')}-scale`;
    const other = ALL_EXERCISES.find((e) => e.id === id);
    return hands.map((h): Claim => [`${h} ${other ? fingers(other, h) : `no ${id}`}`, `${h} ${fingers(ex, h)}`]);
  });
  each('standard C-major fingering|(?<!RH )\\bC-major fingering|same fingering as C major|standard RH fingering', (m) =>
    (m[0].includes('RH') ? (['right'] as Hand[]) : hands).map((h): Claim => [
      `${h} ${fingers(cMajor, h)}`,
      `${h} ${fingers(ex, h)}`,
    ]),
  );
  return claims;
}

/** Advice or comparisons with no single fact to test. They do not count as checked. */
const NO_TESTABLE_FACT = [
  'C-major-scale both',
  'F-major-scale left',
  'D-melodic-minor-scale',
  'Bb-natural-minor-scale left',
];

const wrong = NOTES.flatMap((n) =>
  claimsIn(n)
    .filter(([claimed, actual]) => claimed !== actual)
    .map(([claimed, actual]) => `${n.id}: says ${claimed}, is ${actual}`),
);

describe('coaching notes state true facts', () => {
  it('finds the notes and the facts in them', () => {
    expect(NOTES).toHaveLength(89);
    expect(NOTES.filter((n) => claimsIn(n).length === 0).map((n) => n.id)).toEqual(NO_TESTABLE_FACT);
  });

  it('agrees with the key and the printed score', () => {
    expect(wrong).toEqual([]);
  });

  it.each([
    ['Ab-melodic-minor-scale', '(F, G natural)', '(Fb, Gb)'],
    ['B-natural-minor-scale', 'Fingered like B major', 'Fingered like C major'],
  ])('rejects %s when it says a false thing', (id, truth, lie) => {
    const note = NOTES.find((n) => n.ex.id === id && n.text.includes(truth))!;
    const bad = (n: Note) => claimsIn(n).filter(([claimed, actual]) => claimed !== actual);
    expect(bad(note)).toEqual([]);
    expect(bad({ ...note, text: note.text.replace(truth, lie) })).not.toEqual([]);
  });
});
