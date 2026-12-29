/** A staff in a box this wide or less fills it. In a wider box a short rhythm keeps its own size. */
export const FILL_STAFF_MAX_WIDTH_PX = 480;

/** Squeezed further than this, sixteenths touch. The line keeps its size and scrolls. */
const TIGHTEST_SCALE = 0.85;

/**
 * Measure widths that make each line exactly as wide as the room it has, so every line ends at the
 * same edge. Repeat signs (`fixed`) keep their width.
 */
export function fitStaffLines(
  widths: readonly number[],
  lines: readonly (readonly number[])[],
  room: number,
  isFixed: (measureIndex: number) => boolean
): number[] {
  const fitted = [...widths];
  for (const line of lines) {
    const sum = (indices: readonly number[]) =>
      indices.reduce((total, index) => total + widths[index], 0);
    const elastic = line.filter((index) => !isFixed(index));
    const scale = (room - (sum(line) - sum(elastic))) / sum(elastic);
    if (elastic.length === 0 || scale < TIGHTEST_SCALE) continue;
    for (const index of elastic) fitted[index] = widths[index] * scale;
  }
  return fitted;
}
