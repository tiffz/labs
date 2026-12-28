/** One thing said, by the company, with what Kevin says about it. */

/**
 * `rank` decides what the player reads when several things happen in one turn. Only the top line
 * shows Kevin's reply, so anything that teaches a rule must outrank flavor.
 */
export type Line = { text: string; kevin?: string; rank?: Rank };
type Rank = 0 | 1 | 2 | 3 | 4;
