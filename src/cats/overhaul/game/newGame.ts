import { newStory } from '../story/progress';
import { isTrying } from './tries';
import type { GameState } from './types';

export const newGame = (): GameState => ({
  love: 0,
  treats: 0,
  unlockedJobs: ['box_factory'],
  jobLevels: {},
  jobExperience: {},
  jobInterviews: {},
  thingQuantities: {},
  items: [],
  catHas: [],
  earnedMerits: [],
  spentMerits: {},
  earnedAwards: [],
  awardProgress: {},
  specialActions: { noseClicks: 0, earClicks: 0, cheekPets: 0, happyJumps: 0 },
  story: newStory(),
  ...(isTrying('rules') && { treatsEarned: 0 }),
});
