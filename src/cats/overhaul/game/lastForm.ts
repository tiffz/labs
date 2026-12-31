import { thingsData } from '../data/thingsData';
import { REVIEWS_BEFORE_LAST } from '../story/goals';
import { newStory } from '../story/progress';
import { BEATS } from '../story/script';
import { buy } from './items';
import { newGame } from './newGame';
import { isFromLastForm, loadGame } from './save';
import { isTrying } from './tries';
import type { GameState } from './types';

/** There the last goal comes with the ninth job. */
const RULES_JOBS = { scientist: 3, astronaut: 3, entrepreneur: 1 };

/** A game at its last form, as one of the made-up players in `test/players.ts` left it. */
export function lastForm(): GameState {
  const owned: Record<string, number> = {
    ceramic_bowl: 6,
    cardboard_box: 14,
    slow_feeder: 5,
    window_perch: 4,
    cat_tree: 4,
    catnip_garden: 4,
    automatic_dispenser: 4,
    heated_bed: 4,
  };
  const jobLevels = { box_factory: 13, software_developer: 8, librarian: 7, chef: 7, artist: 5, detective: 4, ...(isTrying('rules') && RULES_JOBS) };
  let seed = 0;
  let game: GameState = { ...newGame(), treats: Number.MAX_VALUE };
  for (const { id } of thingsData)
    for (let i = 0; i < (owned[id] ?? 0); i++) game = buy(game, id, ++seed);
  return {
    ...game,
    love: 1_291_745,
    treats: 10_153_375,
    unlockedJobs: Object.keys(jobLevels),
    jobLevels,
    catHas: ['by ceramic_bowl', 'home', 'in cardboard_box', 'feather', 'cat bed', 'couch', 'counter', 'sleep', 'waited'],
    spentMerits: {
      love_per_pet_multiplier: 10,
      love_per_pounce_multiplier: 10,
      furniture_love_multiplier: 5,
      feeding_effect_multiplier: 3,
      job_treats_multiplier: 3,
    },
    specialActions: { noseClicks: 134, earClicks: 115, cheekPets: 148, happyJumps: 0 },
    story: {
      ...newStory(),
      pets: 1977,
      plays: 36,
      merits: 163,
      told: BEATS.map(({ id }) => id),
      reviews: REVIEWS_BEFORE_LAST,
      goal: { kind: 'treats', from: 0, count: 1e7, reward: 45, done: true },
      open: 'ending',
    },
  };
}

/** The game to open, if there is one. */
export const loadStart = (): GameState | null => loadGame() ?? (isFromLastForm ? lastForm() : null);
