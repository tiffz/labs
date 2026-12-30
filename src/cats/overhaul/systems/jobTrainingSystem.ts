import { jobData } from '../data/jobData';
import { isTrying } from '../game/tries';

/** Love for one point of experience at the bottom of each career. Later careers ask for more. */
const LOVE_PER_EXPERIENCE: { [jobId: string]: number } = {
  box_factory: 6,
  software_developer: 12,
  librarian: 30,
  chef: 80,
  artist: 300,
  detective: 700,
  scientist: 1900,
  astronaut: 6000,
  entrepreneur: 13000,
};

/** Rounded to a price you can remember. */
const toNeatPrice = (amount: number) => {
  const step = 5 * 10 ** Math.max(0, Math.floor(Math.log10(amount)) - 1);
  return Math.max(5, Math.round(amount / step) * step);
};

/**
 * A proposal, see `TRY.md`: no step costs more than about this many times the one before. Today some
 * cost five to seven times, and testers would quit at the second in a row.
 */
const STEEPEST = isTrying('steps') ? 4 : Infinity;

/**
 * What a promotion costs in love, or null at the top of a career.
 *
 * Experience grows more expensive with its square. An exponential here once put the top half of
 * every career out of reach for good.
 */
export function getPromotionCost(jobId: string, level: number): number | null {
  const job = jobData.find(({ id }) => id === jobId);
  if (!job || level < 1 || level >= job.levels.length) return null;
  const upTo = (experience: number) => (1 + experience / 10) ** 3;
  const from = level === 1 ? 0 : job.levels[level - 1].experienceRequired;
  const to = job.levels[level].experienceRequired;
  const price = toNeatPrice(
    (LOVE_PER_EXPERIENCE[jobId] * 10 * (upTo(to) - upTo(from))) / 3
  );
  const before = STEEPEST === Infinity ? null : getPromotionCost(jobId, level - 1);
  return before === null ? price : Math.min(price, toNeatPrice(before * STEEPEST));
}
