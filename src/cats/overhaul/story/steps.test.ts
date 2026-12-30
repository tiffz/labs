// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

/** The game as it loads at an address. */
async function open(address: string) {
  window.history.replaceState(null, '', address);
  vi.resetModules();
  const [script, prices, jobs, start, progress] = await Promise.all([
    import('./script'),
    import('../systems/jobTrainingSystem'),
    import('../data/jobData'),
    import('../game/newGame'),
    import('./progress'),
  ]);
  const costs = jobs.jobData.map(({ id, levels }) =>
    levels.slice(1).map((_, i) => prices.getPromotionCost(id, i + 1)!)
  );
  return { ...script, ...jobs, ...start, ...progress, costs };
}

const TODAY = '/cats/overhaul/';
const PROPOSAL = '/cats/overhaul/?try=steps';

it('is the same game as ever without the address: same prices, same lines', async () => {
  const { costs, BEATS } = await open(TODAY);
  const all = JSON.stringify([costs, BEATS.map(({ id, say }) => [id, say])]);
  // Taken from the game as it was before the proposal. Change it only when the game itself changes.
  expect(createHash('sha256').update(all).digest('hex').slice(0, 16)).toBe(
    'dc51a21795202f5a'
  );
});

describe('smaller steps, and a word at each (?try=steps)', () => {
  it('never asks for much more than four times the last promotion, nor more than today', async () => {
    const today = (await open(TODAY)).costs;
    const { costs } = await open(PROPOSAL);
    costs.forEach((career, job) =>
      career.forEach((cost, i) => {
        expect(cost).toBeLessThanOrEqual(today[job][i]);
        // Prices are rounded to one you can remember.
        if (i > 0) {
          expect(cost / career[i - 1]).toBeLessThanOrEqual(4.3);
          expect(cost).toBeGreaterThan(career[i - 1]);
        }
      })
    );
  });

  it('says something new at every promotion, and nothing twice', async () => {
    const { jobData, newGame, tellStory, BEATS } = await open(PROPOSAL);
    const lines = BEATS.flatMap(({ say = [] }) => say);
    expect(new Set(lines).size).toBe(lines.length);
    for (const { id, levels } of jobData) {
      let game = tellStory({ ...newGame(), jobLevels: { [id]: 1 } });
      for (let level = 2; level <= levels.length; level++) {
        const next = tellStory({ ...game, jobLevels: { [id]: level } });
        expect(next.story.said - game.story.said, `${id} ${level}`).toBe(1);
        game = next;
      }
    }
  });

  it('does not tell an old save every line it missed', async () => {
    const off = await open(TODAY);
    const jobLevels = Object.fromEntries(
      off.jobData.map(({ id, levels }) => [id, levels.length])
    );
    const saved = off.tellStory({ ...off.newGame(), jobLevels });
    const { tellStory, jobData } = await open(PROPOSAL);
    expect(tellStory(saved).story.said - saved.story.said).toBeLessThanOrEqual(
      jobData.length
    );
  });
});
