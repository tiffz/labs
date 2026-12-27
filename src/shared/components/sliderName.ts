/** A slider shows no text of its own, so a screen reader needs a name. The types insist on one. */
export type SliderName =
  | { 'aria-label': string }
  | { 'aria-labelledby': string };
