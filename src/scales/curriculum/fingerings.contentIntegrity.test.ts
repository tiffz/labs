import { describe, expect, it } from 'vitest';
import { generateScoreForExercise } from './scoreGenerator';
import { TIERS } from './tiers';
import type { ExerciseDefinition, ExerciseKind } from './types';

/**
 * Every printed fingering, checked against published fingering tables read on 2026-12-29.
 *
 * BAY  Baylor Piano Basics, https://openbooks.library.baylor.edu/pianobasics/
 * MAN  Manookian, Scales, Arpeggios and Cadences, https://imslp.org (PMLP196865)
 * LCM  London College of Music, https://lcme.uwl.ac.uk/media/41tdqqrc/lcme-piano-technical-work.pdf
 * MIA  Univ. of Miami, https://www.cs.miami.edu/home/burt/music/finger-charts.html
 * STA  Stanford, https://music.stanford.edu/sites/music/files/media/file/pianoprofexaminfo.pdf
 * HAN  Hanon, The Virtuoso Pianist part II, nos. 39 and 41, https://archive.org (scan)
 * SPE  Spero, https://composition.gregspero.com/lessons/a3/
 * KEL  Kelley, https://robertkelleyphd.com/home/arpfing.htm (arpeggio cycles) and scalfing.htm
 * MFD  Mansfield, https://commonwealthu.edu/documents/music-piano-handout-new-students-mansfield
 *
 * Books differ, so a cell can hold several fingerings and any of them passes. Digits run from the
 * lowest note to the highest.
 */
type Family = 'major' | 'natural' | 'harmonic' | 'melodic';
type Hand = 'right' | 'left';

/**
 * One octave as printed, then the finger printed on the middle tonic of two octaves. Repeating
 * the first octave from that finger gives the printed two-octave form.
 */
type Scale = [oneOctave: string, middleTonic: string];

const RH_WHITE: Scale[] = [['12312345', '1']];
const LH_WHITE: Scale[] = [['54321321', '1']];
const RH_F: Scale[] = [['12341234', '1']];
const LH_B: Scale[] = [['43214321', '1']];

const MINORS: Family[] = ['natural', 'harmonic', 'melodic'];
const forAll = (families: Family[], key: string, right: Scale[], left: Scale[]) =>
  families.map((family) => [`${key} ${family}`, { right, left }] as const);

const SCALES: Record<string, Record<Hand, Scale[]>> = Object.fromEntries([
  // Majors: BAY, MAN.
  ...['C', 'G', 'D', 'A', 'E'].flatMap((key) => forAll(['major'], key, RH_WHITE, LH_WHITE)),
  ...forAll(['major'], 'B', RH_WHITE, LH_B),
  ...forAll(['major'], 'F', RH_F, LH_WHITE),
  ...forAll(['major'], 'Bb', [['41231234', '4'], ['21231234', '4']], [['32143213', '3']]),
  ...forAll(['major'], 'Eb', [['31234123', '3'], ['21234123', '3']], [['32143213', '3']]),
  ...forAll(['major'], 'Ab', [['34123123', '3'], ['23123123', '3']], [['32143213', '3']]),
  ...forAll(['major'], 'Db', [['23123412', '2']], [['32143213', '3']]),
  ...forAll(['major'], 'F#', [['23412312', '2']], [['43213214', '4']]),
  // Minors: natural from MAN and SPE, harmonic from BAY and MAN, melodic from LCM and SPE.
  ...['A', 'E', 'D', 'G', 'C'].flatMap((key) => forAll(MINORS, key, RH_WHITE, LH_WHITE)),
  ...forAll(MINORS, 'B', RH_WHITE, LH_B),
  ...forAll(MINORS, 'F', RH_F, LH_WHITE),
  ...forAll(MINORS, 'Bb', [['41231234', '4'], ['21231234', '4']], [['21321432', '2']]),
  ...forAll(MINORS, 'Eb', [['31234123', '3'], ['21234123', '3']], [['21432132', '2']]),
  ...forAll(['natural'], 'Ab', [['34123123', '3']], [['32132143', '3'], ['32143213', '3']]),
  ...forAll(['harmonic', 'melodic'], 'Ab', [['34123123', '3'], ['23123123', '3']], [['32143213', '3']]),
]);

/** One- and two-octave arpeggios as printed. */
type Arpeggio = { one: string[]; two: string[] };

const RH_WHITE_ARP: Arpeggio = { one: ['1235'], two: ['1231235'] };
/** Finger 4 or 3 on the third is a matter of taste; both are in print for these roots. */
const LH_EITHER: Arpeggio = { one: ['5421', '5321'], two: ['5421421', '5321321'] };
const LH_FOUR: Arpeggio = { one: ['5421'], two: ['5421421'] };
const LH_THREE: Arpeggio = { one: ['5321'], two: ['5321321'] };
/** Thumbs go on the white keys. A one-octave form can also be a plain hand span (MAN). */
const RH_BLACK: Arpeggio = { one: ['2124', '4124', '1235'], two: ['2124124', '4124124', '3124124'] };
const LH_BLACK_MAJOR: Arpeggio = { one: ['2142', '5321'], two: ['2142142', '3142142'] };
const LH_BLACK_MINOR: Arpeggio = { one: ['2142', '5421'], two: ['2142142'] };

const ARPEGGIOS: Record<string, Record<Hand, Arpeggio>> = {
  // BAY, MIA: 5421. LCM, MFD: 5321.
  'C major': { right: RH_WHITE_ARP, left: LH_EITHER },
  'G major': { right: RH_WHITE_ARP, left: LH_EITHER },
  'F major': { right: RH_WHITE_ARP, left: LH_EITHER },
  // BAY, MIA, MAN, LCM.
  'D major': { right: RH_WHITE_ARP, left: LH_THREE },
  'A major': { right: RH_WHITE_ARP, left: LH_THREE },
  'E major': { right: RH_WHITE_ARP, left: LH_THREE },
  'B major': { right: RH_WHITE_ARP, left: LH_THREE },
  'A minor': { right: RH_WHITE_ARP, left: LH_FOUR },
  'B minor': { right: RH_WHITE_ARP, left: LH_FOUR },
  // BAY, MIA: 5421. LCM (D, E, C) and MAN (G, C, F): 5321.
  'D minor': { right: RH_WHITE_ARP, left: LH_EITHER },
  'E minor': { right: RH_WHITE_ARP, left: LH_EITHER },
  'G minor': { right: RH_WHITE_ARP, left: LH_EITHER },
  'C minor': { right: RH_WHITE_ARP, left: LH_EITHER },
  'F minor': { right: RH_WHITE_ARP, left: LH_EITHER },
  // Black-key roots: BAY, MIA, MAN, LCM; one octave from KEL and MAN.
  'Db major': { right: RH_BLACK, left: LH_BLACK_MAJOR },
  'Ab major': { right: RH_BLACK, left: LH_BLACK_MAJOR },
  'Eb major': { right: RH_BLACK, left: LH_BLACK_MAJOR },
  'Ab minor': { right: RH_BLACK, left: LH_BLACK_MINOR },
  'Bb major': {
    right: RH_BLACK,
    left: { one: ['3213', '3212', '2142', '5321'], two: ['3213213', '3213212', '2142142'] },
  },
  'Bb minor': {
    right: { one: ['2312', '1235'], two: ['2312312'] },
    left: { one: ['3213', '3212', '5421'], two: ['3213213', '3213212'] },
  },
  // All black keys, so the thumb has no white key to go to.
  'F# major': { right: RH_WHITE_ARP, left: LH_EITHER },
  'Eb minor': { right: RH_WHITE_ARP, left: LH_FOUR },
};

const SCALE_FAMILY: Partial<Record<ExerciseKind, Family>> = {
  'major-scale': 'major',
  'natural-minor-scale': 'natural',
  'harmonic-minor-scale': 'harmonic',
  'melodic-minor-scale': 'melodic',
};

function publishedFingerings(ex: ExerciseDefinition, hand: Hand, octaves: number): string[] {
  // Five fingers on five notes in a row: BAY, five-finger patterns.
  if (ex.kind === 'pentascale-major') return [hand === 'right' ? '12345' : '54321'];
  if (ex.kind === 'arpeggio-major' || ex.kind === 'arpeggio-minor') {
    const cell = ARPEGGIOS[`${ex.key} ${ex.kind.slice('arpeggio-'.length)}`]?.[hand];
    return (octaves === 1 ? cell?.one : cell?.two) ?? [];
  }
  const cell = SCALES[`${ex.key} ${SCALE_FAMILY[ex.kind]}`]?.[hand] ?? [];
  return cell.map(([one, middle]) => (octaves === 1 ? one : one.slice(0, 7) + middle + one.slice(1)));
}

/** Fingers printed on the way up. */
function printedFingering(ex: ExerciseDefinition, hand: Hand, octaves: number): string {
  const stage = ex.stages.find((s) => s.octaves === octaves && (s.hand === hand || s.hand === 'both'))!;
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
    octaves: stage.octaves,
    purpose: 'new',
  })!;
  const notes = score.parts
    .find((p) => p.hand === hand)!
    .measures.flatMap((m) => m.notes)
    .filter((n) => !n.rest);
  return notes
    .slice(0, (notes.length + 1) / 2)
    .map((n) => n.finger)
    .join('');
}

/**
 * Fingerings that no table above prints, kept as they are until the owner decides. A fix has to
 * delete its line; a new mismatch fails.
 */
const OPEN_QUESTIONS: Record<string, string> = {
  // The tables use 4 on the third here; a handout (MFD) says some books use 3.
  'A-arpeggio-minor left 1': '5321',
  'A-arpeggio-minor left 2': '5321321',
  'B-arpeggio-minor left 1': '5321',
  'B-arpeggio-minor left 2': '5321321',
  // The natural-minor fingering, reused. The tables change it when 6 and 7 are raised, but
  // `scales.ts` holds one scale fingering per key.
  'Ab-harmonic-minor-scale left 1': '32132143',
  'Ab-harmonic-minor-scale left 2': '321321432132143',
  'Ab-melodic-minor-scale left 1': '32132143',
  'Ab-melodic-minor-scale left 2': '321321432132143',
};

const cases = TIERS.flatMap((tier) => tier.exercises).flatMap((ex) =>
  (['right', 'left'] as const).flatMap((hand) =>
    [1, 2]
      .filter((octaves) => ex.stages.some((s) => s.octaves === octaves))
      .map((octaves) => ({ id: `${ex.id} ${hand} ${octaves}`, ex, hand, octaves })),
  ),
);

describe('fingerings match a published table', () => {
  it('covers every exercise, hand and octave count', () => {
    expect(cases).toHaveLength(266);
    expect(cases.filter((c) => publishedFingerings(c.ex, c.hand, c.octaves).length === 0)).toEqual([]);
  });

  it('prints a published fingering', () => {
    const wrong = cases.flatMap(({ id, ex, hand, octaves }) => {
      const printed = printedFingering(ex, hand, octaves);
      const published = publishedFingerings(ex, hand, octaves);
      return published.includes(printed) || OPEN_QUESTIONS[id] === printed
        ? []
        : [`${id}: ${printed}, published ${published.join(' or ')}`];
    });
    expect(wrong).toEqual([]);
  });

  it('keeps no settled question open', () => {
    const settled = cases
      .filter((c) => c.id in OPEN_QUESTIONS)
      .filter((c) => publishedFingerings(c.ex, c.hand, c.octaves).includes(OPEN_QUESTIONS[c.id]!));
    expect(settled.map((c) => c.id)).toEqual([]);
    expect(Object.keys(OPEN_QUESTIONS).filter((id) => !cases.some((c) => c.id === id))).toEqual([]);
  });
});
