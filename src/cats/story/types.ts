/** A goal you set yourself after a review. */
export type GoalKind =
  | 'first'
  | 'promotions'
  | 'job'
  | 'pets'
  | 'feather'
  | 'nose'
  | 'cheeks'
  | 'things'
  | 'boxes'
  | 'upgrades'
  | 'save'
  | 'treats';

export interface Goal {
  kind: GoalKind;
  /** Where the count stood when you chose it. */
  from: number;
  count: number;
  /** Merits for reaching it. */
  reward: number;
  /** Reached and paid. It stays reached, even if you sell a box. */
  done: boolean;
}

/** `ending` is the last form, where you fill in box 1. */
export type OpenReview = 'cat' | 'ending';

export interface StoryProgress {
  /** Every time you touched the cat. */
  pets: number;
  /** Beats already told, by id. */
  told: string[];
  /** Oldest first. */
  log: string[];
  /** Lines ever told. The log forgets old ones, and this gives each line a lasting number. */
  said: number;
  /** Reviews the cat has given you. */
  reviews: number;
  /** Times the cat caught the feather. */
  plays: number;
  goal: Goal;
  /** Merits earned by reaching goals, on top of the milestones. */
  merits: number;
  /** You filled in box 1. There is nothing left to prove. */
  finished: boolean;
  /** The form on screen, if any. */
  open: OpenReview | null;
}
