const UNITS = [
  [1e15, 'Q'],
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
] as const;

const format = (amount: number, round: (n: number) => number) => {
  const unit = UNITS.find(([size]) => amount >= size);
  if (!unit) return round(amount).toLocaleString('en-US');
  const [size, letter] = unit;
  return `${(round((amount / size) * 100) / 100).toLocaleString('en-US')}${letter}`;
};

/** What you have. Rounds down, so it never shows a price you cannot pay yet. Stays short, so nothing around it moves. */
export const formatAmount = (amount: number) => format(amount, Math.floor);

/** What something costs. Rounds up, for the same reason. */
export const formatPrice = (amount: number) => format(amount, Math.ceil);
