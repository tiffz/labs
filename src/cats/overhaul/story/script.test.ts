import { describe, expect, it } from 'vitest';
import { newGame } from '../game/newGame';
import { gameAwards } from '../data/awardData';
import { jobData } from '../data/jobData';
import { meritUpgradeData } from '../data/meritUpgradeData';
import { allMilestones } from '../data/milestoneData';
import { thingsData } from '../data/thingsData';
import {
  AFTER_CAT_REVIEW,
  AFTER_ENDING,
  AMBIENT,
  BEATS,
  LAST_REVIEW,
  PROMOTIONS,
  catReview,
} from './script';

/** Every string anywhere inside some game data. */
const textIn = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : value && typeof value === 'object'
      ? Object.values(value).flatMap(textIn)
      : [];

const lines = textIn([
  [...BEATS, ...PROMOTIONS].map(({ say }) => say),
  AFTER_CAT_REVIEW,
  AFTER_ENDING,
  LAST_REVIEW,
  AMBIENT,
]);
const everything = [
  ...lines,
  ...textIn([
      gameAwards,
    jobData,
    meritUpgradeData,
    allMilestones,
    thingsData,
  ]),
];

/** The player has hands. */
const PLAYER_IS_A_CAT =
  /\byour (own )?(paws?|claws?|whiskers?|tail|fur|purr|natural (curiosity|instincts?))\b|whiskers precision|renaissance cat|no cat has gone/i;
/** The cat has no job, no money and no company. */
const CAT_HAS_A_JOB =
  /\b(your|the) cat (now )?(owns|controls|runs|earns|works|manages|demands|expects|hires|could start|has become|has (a job|their own))\b/i;

// The owner has fixed this mix-up more than once.
describe('who is who', () => {
  it('never makes the player a cat', () => {
    expect(everything.filter((text) => PLAYER_IS_A_CAT.test(text))).toEqual([]);
  });

  it('never gives the cat a job', () => {
    expect(everything.filter((text) => CAT_HAS_A_JOB.test(text))).toEqual([]);
  });

  it('would have caught the lines that shipped before', () => {
    for (const text of [
      'Use your paws to write code and catch bugs.',
      'Use your natural curiosity and stealth to solve mysteries.',
      'Renaissance Cat',
    ])
      expect(text).toMatch(PLAYER_IS_A_CAT);
    for (const text of [
      'Your cat has become the neighborhood treat mogul!',
      'Your cat owns the entire treat supply chain.',
      'Your cat could start their own treat corporation.',
      'Your cat controls the global treat economy.',
      'Executive level achieved! Your cat demands a corner office.',
      'Your cat expects a company car and premium health benefits.',
      'Your cat now has their own Wikipedia page.',
    ])
      expect(text).toMatch(CAT_HAS_A_JOB);
  });

  it('never lets the cat speak', () => {
    expect(
      lines.filter((text) =>
        /the cat (says|asks|answers|tells|explains)/.test(text)
      )
    ).toEqual([]);
  });
});

// The owner found an earlier draft wordy, with lines that explained their own jokes.
describe('the voice', () => {
  it('keeps every line to a few words', () => {
    expect(lines.filter((line) => line.split(' ').length > 9)).toEqual([]);
  });

  // "whats up with 'you buy a lint roller'? I didn't buy anything?" (the owner)
  it('never says you did something you did not do', () => {
    // "The cat comes back to you" is the cat's doing. "You ..." is a claim about the player.
    expect(
      lines.filter(
        (line) => /(^|[.,;] |and |then )you \w/.test(line)
      )
    ).toEqual(['you have a cat.', 'you got the job.']);
  });

  it('never stops to explain', () => {
    expect(
      lines.filter((line) => /\b(because|so that|which means)\b/.test(line))
    ).toEqual([]);
  });

  it('uses no em dashes', () => {
    expect(
      lines.filter((line) => line.includes(String.fromCharCode(8212)))
    ).toEqual([]);
  });
});

// The whole joke, and the ending, rest on this.
it('the cat only ever says "Meets expectations", and never says what they were', () => {
  for (let reviews = 0; reviews < 20; reviews++) {
    const game = { ...newGame(), jobLevels: { box_factory: 3 } };
    const review = catReview({ ...game, story: { ...game.story, reviews } });
    expect(review.rating).toBe('Meets expectations');
    expect(review.expectations).toBeNull();
    expect(review.report).toBe('Make a good impression. Done.');
  }
});

// The owner, on "probably hungry.": "I just assume the game is telling me that the cat is hungry."
it('says what the cat did, and never what it means', () => {
  for (const { id, say = [] } of BEATS.filter(({ sweet }) => sweet))
    expect(say, id).toHaveLength(1);
  expect(lines.filter((line) => /\b(probably|maybe)\b/.test(line))).toEqual([]);
});

// The owner: work reviews "muddy what the story is trying to say".
it('nobody at work ever rates you', () => {
  expect(everything.filter((text) => /annual review|exceeds expectations/i.test(text))).toEqual([]);
});
