/** A place on a thing where the cat can be. Drawn in the thing's own units, with y growing upward. */
export interface Spot {
  /** `in`: the front of the thing covers the cat's lower half. `by`: on the floor, just behind it. */
  use: 'in' | 'on' | 'by';
  x: number;
  /** Where the bottom of the cat rests. */
  y: number;
  /** Good enough to sleep in. */
  sleep?: boolean;
}
