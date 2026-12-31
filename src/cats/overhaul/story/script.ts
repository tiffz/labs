/**
 * Meets Expectations: every word of the story.
 *
 * You are the human, and you want your cat to love you. The joke: you treat the cat as your boss, and
 * your boss does not care what you do. You leave a form on the floor and it steps on "Meets
 * expectations", every time. You take that to heart and set yourself a new goal.
 *
 * **Never explain any of this on screen.** The form and the goals are the joke. Never write what a
 * thing the cat did "means" either, because players take the game's word for it. (The owner, on
 * "probably hungry.": "I just assume the game is telling me that the cat is hungry.")
 *
 * The cat is an ordinary cat. It never acts like a boss, works, talks or explains itself. Real work
 * never rates you: the owner found that it "muddies" the story.
 *
 * Voice: a few plain words. Say what happened and stop. Never explain the joke, and never say what
 * the screen already shows.
 *
 * Never say you did something you did not do. Words come from the cat, the room, or what you just
 * clicked. `script.test.ts` holds the rules a test can hold.
 */
import { isTrying } from '../game/tries';
import type { GameState } from '../game/types';
import { goalLabel } from './goals';

export const RATINGS = [
  'Strongly exceeds expectations',
  'Exceeds expectations',
  'Meets expectations',
  'Partly meets expectations',
  'Does not meet expectations',
] as const;

export interface Review {
  title: string;
  /** The goal you just reached. */
  report: string;
  /** The first box on the form. You leave it blank until the end. */
  expectations: null;
  rating: (typeof RATINGS)[number];
  comment: string;
}

/** A line that waits for something to happen in the game. */
export interface Beat {
  id: string;
  when: (game: GameState) => boolean;
  say?: string[];
  /** The cat did it, so the line must say what you can see and no more. */
  sweet?: true;
}

const pets = (count: number) => (game: GameState) => game.story.pets >= count;
/**
 * A proposal, see `TRY.md`: the next job opens at level 3, so each job tells its lines on its first
 * levels. From the level a line has today to the one it moves to.
 */
const EARLIER: Record<string, Record<number, number>> = isTrying('rules')
  ? {
      box_factory: { 3: 2, 4: 3, 6: 4, 9: 6, 13: 9 },
      software_developer: { 3: 2, 5: 3, 7: 4 },
      librarian: { 3: 2, 6: 3 },
      chef: { 4: 2, 6: 3 },
      artist: { 4: 2, 6: 3 },
      detective: { 3: 2, 5: 3 },
      scientist: { 4: 3 },
    }
  : {};
/** What a promotion sets off. */
const STEPS = new Set<Beat['when']>();
const level = (job: string, at: number): Beat['when'] => {
  const isThere = (game: GameState) => (game.jobLevels[job] ?? 0) >= (EARLIER[job]?.[at] ?? at);
  STEPS.add(isThere);
  return isThere;
};
const owns =
  (thing: string, count = 1) =>
  (game: GameState) =>
    (game.thingQuantities[thing] ?? 0) >= count;
/** The cat did it, by its own choice. */
const has = (what: string) => (game: GameState) => game.catHas.includes(what);
/** You touched it there, or made it hop. */
const did = (what: keyof GameState['specialActions'], count: number) => (game: GameState) =>
  game.specialActions[what] >= count;
const treats = (count: number) => (game: GameState) => game.treats >= count;

/** Nice things the cat does. Every one is something you can see. */
const SWEET: Beat[] = (
  [
    ['purr', pets(10), 'it starts to purr.'],
    ['lean', pets(40), 'the cat leans into your hand.'],
    ['blink', pets(150), 'a slow blink.'],
    ['nose', did('noseClicks', 1), 'the cat lets you touch its nose.'],
    ['ear', did('earClicks', 3), 'an ear turns to you.'],
    ['cheek', did('cheekPets', 5), 'the cat pushes its cheek at you.'],
    ['feather', has('feather'), 'the cat plays with you.'],
    ['sleep', has('sleep'), 'the cat falls asleep near you.'],
    ['waited', has('waited'), 'the cat was waiting for you.'],
    ['back', has('home'), 'the cat comes back to you.'],
    ['bowl', has('by ceramic_bowl'), 'crunch.'],
    ['box', has('in cardboard_box'), 'the cat gets in the box.'],
    ['on-box', has('on cardboard_box'), 'the cat sits on the box.'],
    ['in-bed', has('cat bed'), 'somebody is in it.'],
    ['couch', has('couch'), 'that was your spot.'],
    ['counter', has('counter'), 'the cat is not allowed up there.'],
  ] as const
).map(([id, when, ...say]) => ({ id, when, say: [...say], sweet: true }));

/** The promotions that say nothing even so, by the level you reach. */
const QUIET_STEPS: Record<string, Record<number, string>> = {
  box_factory: {
    5: 'four flaps. one coordinator.',
    7: 'the flaps have a mission statement.',
    8: 'enthusiasm is in the contract now.',
    10: 'a parking space, marked in tape.',
    11: 'the strategy fits in one box.',
    12: 'the new chair is cardboard.',
    13: 'one box, for your desk things.',
  },
  software_developer: {
    5: 'the door has a sign.',
    6: 'the sign got longer.',
    7: 'two doors, to fit the sign.',
    8: 'the printer is still broken.',
  },
  librarian: {
    4: 'the books came in boxes. the boxes stayed.',
    5: 'cats have their own number.',
    6: 'the computer is overdue too.',
    7: 'all knowledge is due back tuesday.',
  },
  chef: {
    4: 'today, onions. tomorrow, onions.',
    5: 'the hat is very tall.',
    6: 'order up. it is tuna.',
    7: 'a frozen dinner, with your face.',
    8: 'a tire company called.',
  },
  artist: {
    4: 'the client wants the circle bigger.',
    5: 'the mood board is all black.',
    6: 'the second circle took a week.',
    7: 'next, a flying machine.',
  },
  detective: {
    4: 'the new case: one broken vase.',
    5: 'exhibit b is the other sock.',
    6: 'the suspect was asleep all day.',
    7: 'case closed. the folder will not close.',
  },
  scientist: {
    2: 'the other group is asleep too.',
    4: 'gravity, tested with a glass.',
    5: 'more funding. it is mostly string.',
    6: 'the lab coat was white once.',
    7: 'the medal hangs very low.',
  },
  astronaut: {
    2: 'the pen floats off the table.',
    4: 'dinner is at six, earth time.',
    5: 'sixteen sunrises a day. sixteen breakfasts.',
    6: 'mars is red. no mice there either.',
    7: 'the galaxy has no couch.',
  },
  entrepreneur: {
    2: "the office is somebody's garage.",
    4: 'every pitch is a cat app.',
    5: 'the big idea is a bowl.',
    6: 'the handshakes are very long.',
    7: 'the economy is fish shaped.',
  },
};
export const PROMOTIONS: Beat[] = Object.entries(QUIET_STEPS).flatMap(([job, steps]) =>
  Object.entries(steps).map(([at, line]) => ({
    id: `${job} ${at}`,
    // Not `level`: a save from before a line was written would hear them all at once.
    when: ({ jobLevels }) => jobLevels[job] === Number(at),
    say: [line],
  }))
);

export const BEATS: Beat[] = [
  ...(isTrying('rules') ? PROMOTIONS : []),
  { id: 'cat', when: () => true, say: ['you have a cat.'] },
  ...SWEET,
  { id: 'allowed', when: pets(1), say: ['soft.'] },
  { id: 'hired', when: level('box_factory', 1), say: ['you got the job.'] },
  {
    id: 'pocket',
    when: (game) => level('box_factory', 1)(game) && treats(6)(game),
    say: ['the cat can smell the treats.'],
  },
  { id: 'folds', when: level('box_factory', 3), say: ['there is tape on your sleeve.'] },
  { id: 'cake', when: level('box_factory', 4), say: ['there is cake. it has tape on it.'] },
  {
    id: 'cardboard',
    when: level('box_factory', 6),
    say: ['everything smells like cardboard.'],
  },
  {
    id: 'badge',
    when: level('box_factory', 9),
    say: ['there is a plaque. it came in a box.'],
  },
  {
    id: 'last-box',
    when: level('box_factory', 13),
    say: ['they named a box after you.'],
  },

  { id: 'bowls', when: owns('ceramic_bowl', 5), say: ['five bowls. one cat.'] },
  { id: 'slow', when: owns('slow_feeder'), say: ['dinner takes longer now.'] },
  {
    id: 'dispenser',
    when: owns('automatic_dispenser'),
    say: ['whirr. the cat knows that sound.'],
  },
  {
    id: 'boxes',
    when: owns('cardboard_box', 5),
    say: ['more cardboard than cat.'],
  },
  { id: 'perch', when: owns('window_perch'), say: ['somewhere, a bird.'] },
  { id: 'tree', when: owns('cat_tree'), say: ['the cat prefers the box it came in.'] },
  {
    id: 'catnip',
    when: isTrying('things') ? has('by catnip_garden') : owns('catnip_garden'),
    say: ['the cat has seen things.'],
  },
  { id: 'bed', when: owns('heated_bed'), say: ['the bed is warm. nobody is in it.'] },
  { id: 'drawer', when: treats(500), say: ['that is a lot of treats.'] },
  { id: 'car', when: treats(5000), say: ['there are treats in the couch.'] },
  { id: 'no-car', when: treats(50000), say: ['the couch is mostly treats.'] },

  {
    id: 'hiring',
    when: (game) => game.unlockedJobs.includes('software_developer'),
    say: ['a software company is hiring.'],
  },
  {
    id: 'keyboard',
    when: level('software_developer', 1),
    say: ['there is hair in the keyboard.'],
  },
  { id: 'semicolon', when: level('software_developer', 3), say: ['it was a semicolon.'] },
  { id: 'meetings', when: level('software_developer', 5), say: ['a meeting about meetings.'] },
  { id: 'corner', when: level('software_developer', 7), say: ['a corner office. no boxes in it.'] },

  { id: 'library', when: level('librarian', 1), say: ['there are forty books about cats.'] },
  { id: 'disagree', when: level('librarian', 3), say: ['the books disagree.'] },
  { id: 'overdue', when: level('librarian', 6), say: ['one book is overdue. there is hair in it.'] },

  { id: 'tuna', when: level('chef', 1), say: ['everything smells like tuna.'] },
  { id: 'soup', when: level('chef', 4), say: ['a hair in the soup. black.'] },
  { id: 'critic', when: level('chef', 6), say: ['the critic cried.'] },

  { id: 'sketch', when: level('artist', 1), say: ['one black circle. two ears.'] },
  { id: 'portraits', when: level('artist', 4), say: ['forty portraits. one model.'] },
  { id: 'museum', when: level('artist', 6), say: ['a museum wants the black circle.'] },

  { id: 'case', when: level('detective', 1), say: ['the first case is a missing sock.'] },
  { id: 'sock', when: level('detective', 3), say: ['the sock was under the bed.'] },
  { id: 'suspect', when: level('detective', 5), say: ['the suspect has whiskers.'] },

  { id: 'control', when: level('scientist', 1), say: ['the control group is asleep.'] },
  { id: 'results', when: level('scientist', 4), say: ['the results have hair on them.'] },

  { id: 'space', when: level('astronaut', 1), say: ['it is quiet up there.'] },
  { id: 'moon', when: level('astronaut', 3), say: ['no mice on the moon.'] },

  { id: 'mogul', when: level('entrepreneur', 1), say: ['a treat factory is for sale.'] },
  { id: 'price', when: level('entrepreneur', 3), say: ['treats are up nine percent.'] },
];

const PROMOTION_LINES = new Set([...PROMOTIONS, ...BEATS.filter(({ when }) => STEPS.has(when))].flatMap(({ say = [] }) => say));
/** You just pressed the button for this line, so it shows at once. */
export const isPromotionLine = (line: string) => PROMOTION_LINES.has(line);

/** One for each review, so the form never looks worn out. The last goes back to the first. */
const COMMENTS = [
  '(some hair)',
  '(more hair)',
  '(a tooth mark)',
  '(warm)',
  '(one corner is missing)',
  '(damp)',
  '(slept on)',
  '(a crumb)',
  '(folded, badly)',
  '(a whisker)',
  '(under the couch)',
  '(chewed)',
  '(half of it)',
  '(in the bowl)',
];

/** Only what you hand in and the comment change. */
export const catReview = (game: GameState): Review => ({
  title: 'Performance review: you',
  report: `${goalLabel(game.story.goal)}. Done.`,
  expectations: null,
  rating: 'Meets expectations',
  comment: COMMENTS[game.story.reviews % COMMENTS.length],
});

/** Said after each review from the cat. After these run out, you put the form away in silence. */
export const AFTER_CAT_REVIEW: string[][] = [
  ['meets.'],
  ['the same paw.'],
  ['the paw prints match.'],
  ['line 1 is still blank.'],
  ['it is consistent, at least.'],
];

/** Box 1, once you finally fill it in. */
export const EXPECTATIONS = ['comes home.', 'has hands.', 'sits down.'];
/** Said when you put the last form away. */
export const AFTER_ENDING = ['all of it, since day one.', 'the cat is still here.'];
/** Said when you get up again (`?try=ending`). */
export const LAST_REVIEW = ['that was the last review.', 'the shop stays open.'];

/** Small things you notice in passing. */
export const AMBIENT = {
  petting: [
    'a purr.',
    'the cat leans in.',
    'slow blink.',
    'warm.',
    'hair on your sleeve.',
  ],
  noseClick: ['boop.', 'whiskers twitch.', 'the cat looks at your finger.'],
  earClick: ['an ear flicks.', 'right behind the ear.'],
  cheekPet: ['the cat leans on your hand.', 'a louder purr.'],
  pouncing: ['a wiggle.', 'the eyes go wide.'],
  caught: ['got it.', 'the feather is fine.'],
  happy: ['a small hop.', 'tail up.'],
} satisfies Record<string, string[]>;

export type AmbientId = keyof typeof AMBIENT;
