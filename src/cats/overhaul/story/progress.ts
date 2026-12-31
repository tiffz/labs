import type { GameState } from '../game/types';
import { isTrying } from '../game/tries';
import {
  FIRST_GOAL,
  goalChoices,
  goalProgress,
  isBeyondCounting,
  isLastGoalDone,
  isLastGoalNext,
} from './goals';
import {
  AFTER_CAT_REVIEW,
  AFTER_ENDING,
  BEATS,
  catReview,
  type Review,
} from './script';
import type { Goal, StoryProgress } from './types';

const MAX_LOG = 60;

export const newStory = (): StoryProgress => ({
  pets: 0,
  told: [],
  log: [],
  said: 0,
  reviews: 0,
  plays: 0,
  finished: false,
  goal: FIRST_GOAL,
  merits: 0,
  open: null,
});

const patch = (game: GameState, story: Partial<StoryProgress>): GameState => ({
  ...game,
  story: { ...game.story, ...story },
});

export const say = (game: GameState, lines: string[]): GameState =>
  patch(game, {
    log: [...game.story.log, ...lines].slice(-MAX_LOG),
    said: game.story.said + lines.length,
  });

export const countPet = (game: GameState): GameState =>
  patch(game, { pets: game.story.pets + 1 });

export const countPlay = (game: GameState): GameState =>
  patch(game, { plays: game.story.plays + 1 });

/** Remembers what the cat has done, for the story. */
export const noteCat = (game: GameState, what: string): GameState =>
  game.catHas.includes(what) ? game : { ...game, catHas: [...game.catHas, what] };

/** Reaching a goal pays at once. */
function payGoal(game: GameState): GameState {
  const { goal, merits } = game.story;
  if (!isRevealed.goal(game) || goal.done || goalProgress(game) < goal.count) return game;
  return patch(game, { goal: { ...goal, done: true }, merits: merits + goal.reward });
}

/** Tells every beat that is due. Returns the same object when nothing is. A form holds the rest back. */
export function tellStory(game: GameState): GameState {
  let next = game;
  for (const { id, when, say: lines = [] } of BEATS) {
    if (next.story.open) break;
    if (next.story.told.includes(id) || !when(next)) continue;
    next = say(patch(next, { told: [...next.story.told, id] }), lines);
  }
  return payGoal(next);
}

/** Parts of the game that stay out of sight until you need them. */
export const isRevealed = {
  things: (game: GameState) => Object.keys(game.jobLevels).length > 0,
  goal: (game: GameState) => Object.keys(game.jobLevels).length > 0,
  merits: (game: GameState) =>
    isRevealed.goal(game) && (game.earnedMerits.length > 0 || game.story.merits > 0),
};

export const canAskCat = (game: GameState) =>
  isRevealed.goal(game) &&
  !game.story.open &&
  !game.story.finished &&
  game.story.goal.done;

export const askCat = (game: GameState): GameState =>
  canAskCat(game) ? patch(game, { open: isLastGoalDone(game) ? 'ending' : 'cat' }) : game;

/** The last goal waits on the goal card, and you take it when you like. Only in `?try=rules`. */
export const lastGoalOnOffer = (game: GameState): Goal | null => {
  const { goal, open, finished } = game.story;
  if (open || finished || goal.done || isBeyondCounting(goal) || !isLastGoalNext(game)) return null;
  const [last] = goalChoices(game);
  return isBeyondCounting(last) ? last : null;
};

export const takeLastGoal = (game: GameState): GameState => {
  const goal = lastGoalOnOffer(game);
  return goal ? patch(game, { goal }) : game;
};

export const openReview = (game: GameState): Review | null =>
  game.story.open === null ? null : catReview(game);

/** You put the last form away. */
export function finish(game: GameState): GameState {
  if (game.story.open !== 'ending') return game;
  const ended = patch(game, { open: null, finished: true });
  return isTrying('ending') ? tell(ended, SAT_DOWN) : say(ended, AFTER_ENDING);
}

/** Kept among the told beats, so a save works with the proposal and without it. */
const SAT_DOWN = 'sat down';
const CAT_STAYED = 'the cat stayed';
const tell = (game: GameState, id: string) => patch(game, { told: [...game.story.told, id] });

/** You sat down, and the cat has not come yet. Reloading starts the wait again. */
export const isSittingDown = ({ story: { told } }: GameState) =>
  told.includes(SAT_DOWN) && !told.includes(CAT_STAYED);

/** The cat came by itself. That was the ending. */
export const catStayed = (game: GameState): GameState =>
  isSittingDown(game) ? say(tell(game, CAT_STAYED), AFTER_ENDING.slice(-1)) : game;

/** You set yourself a goal, and put the form away. */
export function chooseGoal(game: GameState, goal: Goal): GameState {
  const { open, reviews } = game.story;
  if (open !== 'cat') return game;
  return say(
    patch(game, { open: null, reviews: reviews + 1, goal }),
    AFTER_CAT_REVIEW[reviews] ?? []
  );
}
