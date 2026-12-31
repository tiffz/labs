import type { StoryProgress } from "../story/types";
import type { GlobalGameState } from "./GameState";
import type { OwnedItem } from "./items";

export interface GameState extends GlobalGameState {
  /** Every box and bowl you own, with its own look and place. */
  items: OwnedItem[];
  /** Things from a proposal that is switched off, kept as they were. */
  setAside?: OwnedItem[];
  /** What the cat has done with your things, such as `in cardboard_box`. */
  catHas: string[];
  story: StoryProgress;
  /** All your pay so far. Only `?try=rules` counts it. */
  treatsEarned?: number;
  unlockedJobs: string[];
  jobLevels: { [key: string]: number };
  jobExperience: { [key: string]: number };
  jobInterviews: { [key: string]: JobInterviewState };
  thingQuantities: { [key: string]: number };
  earnedMerits: string[];
  // New merit upgrade system
  spentMerits: { [upgradeId: string]: number }; // Track merit points spent on each upgrade
  // Award tracking system for special interactions
  earnedAwards: string[]; // List of earned award IDs
  awardProgress: { [awardId: string]: number }; // Track progress for awards requiring multiple actions
  specialActions: {
    noseClicks: number;
    earClicks: number;
    cheekPets: number;
    happyJumps: number;
  };
}

export interface JobInterviewState {
  hasOffer: boolean; // Whether player has received a job offer
  lastRejectionReason?: string; // Last rejection message to display
  rejections?: number; // Rejections so far, so bad luck cannot last forever
} 