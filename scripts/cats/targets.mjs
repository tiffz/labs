#!/usr/bin/env node
/**
 * Prints the pacing targets in GAME_DESIGN.md for today's game and for the set of rules to build, as pass or fail.
 *
 *   node targets.mjs          about two minutes
 *   node targets.mjs quick    fewer runs, rough numbers
 *
 * Needs only ./sim.mjs, which copies the numbers of src/cats/overhaul (commit 39fac31a) and has every rule behind a switch.
 */
import { PEOPLE, play, withRules, economy, goalChoices, strictlyNew, gaps, clock } from './sim.mjs';

/** The set to build: item 8 of the work list. */
const NOT_YET_DRAWN = 'nobody';
export const BUILD = {
  // chapters
  unlockLevel: 3, lines: 'early', dot: true, rejections: 'two', isFirstVisitSafe: true,
  // feeding: a bowl is a tenth of pay, feeders do a third of today's, a fuller home makes each treat worth more
  foodShare: 0.1, foodScale: 1 / 3, comfort: 0.03,
  // goals: no traps, the same merits, about a minute each
  without: ['upgrades', 'save'], isSamePay: true, flat: 60, workTime: 1.5, homeTime: 2, handInWork: 3, ownPace: 75,
  catGoals: [['pets', 0], ['feather', 6], ['nose', 0], ['cheeks', 0], ['feather', 8], ['pets', 0], ['nose', 0], ['feather', 10], ['cheeks', 0], ['pets', 0], ['feather', 12]],
  // no goal names the nose or the cheeks until the player's hand has found them
  hidden: true,
  // the last goal comes with the ninth job and waits on the goal card (a person takes it after 15 seconds)
  last: 'career', lastMinutes: 3, lastCounts: 'earned', lastNotice: 15, ninthPays: false,
  // merits
  rows: { petting: 0.25, pouncing: 0.6, room: 0.2, food: 0.12, pay: 0.07 },
  // the shop sells bowls, boxes, both feeders and a bed
  shelf: { automatic_dispenser: 'software_developer', heated_bed: 'librarian', window_perch: NOT_YET_DRAWN, cat_tree: NOT_YET_DRAWN, catnip_garden: NOT_YET_DRAWN },
};

const like = (person, changes) => Object.assign(Object.create(person), changes);
const { idler, ...four } = PEOPLE;
/** Five who stay and play. The slow hand taps once in two seconds. */
const ACTIVE = { ...four, slow: like(PEOPLE.phone, { label: 'Slow hand', touches: { pets: 0.5, cheeks: 0.5, nose: 0.5 }, burst: [1000, 0.1] }) };
const EVERYONE = { ...ACTIVE, idler };

const isQuick = process.argv[2] === 'quick';
const seeds = (n) => Array.from({ length: isQuick ? Math.min(3, n) : n }, (_, i) => i + 1);
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)];
const at = (run, type, name) => run.events.find((e) => e.type === type && (name === undefined || e.name === name))?.t ?? Infinity;
const ending = (run) => at(run, 'finished');
const lastGoal = (run) => at(run, 'goal', 'treats');
const runs = (person, n) => seeds(n).map((seed) => play(person, { seed, minutes: 240 }));
const time = (person, n = 9) => middle(runs(person, n).map(ending));

/** Copies the game at every form, plays each of the three goals to its end, and compares. */
function goalSpreads(person, seed) {
  const spreads = [];
  play(like(person, { onGoal(s) {
    const offered = goalChoices(s.g);
    if (offered.length < 2) return;
    const seconds = offered.map((goal) => {
      const steered = like(person, { onGoal: undefined, picks: 0, pick(goals, t) { return this.picks++ === 0 ? goals.find(({ kind }) => kind === goal.kind) ?? goals[0] : person.pick.call(person, goals, t); } });
      const done = play(steered, { from: { ...s, hand: { ...s.hand, doing: null, looking: true } }, minutes: 20, until: (t) => t.g.story.goal.done && !t.g.story.open });
      return Math.min(1200, Math.max(1, (done.events.find(({ type }) => type === 'goal-done')?.t ?? Infinity) - s.t));
    });
    spreads.push(Math.max(...seconds) / Math.min(...seconds));
  } }), { seed, minutes: 120, until: (s) => s.g.story.goal.kind === 'treats' });
  return spreads;
}

/** The share of promotions that lift home love by a hundredth or more, once you own a bowl. */
function usefulPromotions(person, n) {
  let all = 0, useful = 0;
  for (const seed of seeds(n)) {
    let seen = null;
    play(like(person, { next(s, e) {
      const act = person.next.call(this, s, e);
      if (act?.what === 'promote' && s.g.thingQuantities.ceramic_bowl) {
        const step = `${act.arg} ${s.g.jobLevels[act.arg]}`;
        if (step !== seen) {
          seen = step;
          const after = economy({ ...s.g, jobLevels: { ...s.g.jobLevels, [act.arg]: s.g.jobLevels[act.arg] + 1 } });
          all++;
          if (after.lovePerSecond / economy(s.g).lovePerSecond >= 1.01) useful++;
        }
      }
      return act;
    } }), { seed, minutes: 240, until: (s) => s.g.story.goal.kind === 'treats' });
  }
  return [useful, all];
}

// Four ways to spend time with the cat, with the same head for buying.
const hand = (free) => like(PEOPLE.optimiser, { look: 5, touches: { pets: 4, cheeks: 3, nose: 2 }, catches: 4, free(s) { const { goal } = s.g.story; return !goal.done && ['nose', 'cheeks', 'feather'].includes(goal.kind) ? goal.kind : free(s.t); } });
const HANDS = {
  pets: hand((t) => (t % 24 < 20 ? 'pets' : 'watch')),
  feather: hand((t) => (t > 40 && t % 60 < 45 ? 'feather' : 'pets')),
  half: hand((t) => (t % 24 < 10 ? 'pets' : 'watch')),
  'looks in': hand((t) => (t < 45 || t % 60 < 4 ? 'pets' : 'watch')),
};
const ROWS = ['petting', 'pouncing', 'room', 'food', 'pay'];
const twice = (n) => `${n.toFixed(2)} times`;

export function measure(rules) {
  return withRules(rules, () => {
    const active = Object.values(ACTIVE).map((person) => runs(person, 25));
    const every = active.flat();
    const longest = (run, until) => gaps(strictlyNew(run.events), 0, until)[0].seconds;
    const forms = (run) => run.events.filter(({ type }) => type === 'review').map(({ t }) => t);
    const visits = Math.max(...runs(idler, 25).map((run) => longest(run, lastGoal(run))));
    const promotions = Object.values(EVERYONE).map((person) => usefulPromotions(person, 5)).reduce(([a, b], [c, d]) => [a + c, b + d]);
    const spread = middle(Object.values(ACTIVE).flatMap((person) => seeds(3).flatMap((seed) => goalSpreads(person, seed))));
    const hands = Object.values(HANDS).map((person) => time(person));
    const merits = Object.values(HANDS).map((person) => { const t = ROWS.map((row) => time(like(person, { merits: (name) => name === row }), 7)); const [best, next] = [...t].sort((a, b) => a - b); return { best: ROWS[t.indexOf(best)], next: next / best }; });
    const both = time(PEOPLE.optimiser);
    // Today the food-only shopper "never ends": they hold a box goal and refuse to buy a box. That is this shopper's habit, not a fault in the game.
    const shops = [(t) => t.kind !== 'room', (t) => t.kind !== 'food'].map((shop) => time(like(PEOPLE.optimiser, { shop })));
    const stuck = Object.values(PEOPLE).flatMap((person) => runs(like(person, { habit: 'top' }), 20)).filter((run) => ending(run) === Infinity);
    const ends = active.map((list) => middle(list.map(ending)));
    const worst = (f) => Math.max(...every.map(f));
    const opening = [worst((r) => at(r, 'hire', 'box_factory')), worst((r) => r.samples.find((s) => s.lovePerSecond > 0)?.t ?? Infinity), worst((r) => at(r, 'review'))];
    const quiet = worst((r) => longest(r, lastGoal(r)));
    const between = worst((r) => Math.max(...forms(r).map((t, i, all) => t - (all[i - 1] ?? 0))));
    const jobs = Math.min(...every.map((r) => Object.keys(r.s.g.jobLevels).length));
    const last = worst((r) => ending(r) - lastGoal(r));
    const useful = promotions[0] / promotions[1];
    const next = Math.max(...merits.map((m) => m.next));
    const isMixed = new Set(merits.map((m) => m.best)).size > 1;
    return [
      ['Hired; love without petting; first form', '0:30; 1:15; 3:00', opening.map(clock).join('; '), opening[0] < 30 && opening[1] < 75 && opening[2] < 180],
      ['Longest stretch with nothing new, before the last goal', '2:00', clock(quiet), quiet <= 120],
      ['The same for someone who looks in one minute in six', '6:00', clock(visits), visits <= 360],
      ['Longest wait between two forms', '5:00', clock(between), between <= 300],
      ['Promotions that lift home love by 1% or more', '8 in 10', `${Math.round(100 * useful)} in 100`, useful >= 0.8],
      ['Slowest goal on a form, against the quickest', '2.5 times', twice(spread), spread <= 2.5],
      ['Four ways to treat the cat, slowest against quickest', '1.5 times', twice(Math.max(...hands) / Math.min(...hands)), Math.max(...hands) / Math.min(...hands) <= 1.5],
      ['Buying only food, or only furniture, against both', '1.5 times', shops.map((t) => (t === Infinity ? 'never ends' : twice(t / both))).join('; '), Math.max(...shops) / both <= 1.5],
      ['Best merit row', 'not one for all; next within 10%', `${merits.map((m) => m.best).join(', ')}; ${Math.round(100 * (next - 1))}%`, isMixed && next <= 1.1],
      ['Jobs met before the ending', '9', String(jobs), jobs === 9],
      ['Last goal', '4:00', clock(last), last <= 240],
      ['Presses the first lit button and never finishes', '0 in 100', `${stuck.length} in ${(isQuick ? 3 : 20) * 5}`, stuck.length === 0],
      ['Ending', "Tiff's call", `${clock(Math.min(...ends))} to ${clock(Math.max(...ends))}`, null],
    ];
  });
}

if (process.argv[1].endsWith('targets.mjs')) {
  const [today, build] = [measure({}), measure(BUILD)];
  const mark = (ok) => (ok === null ? '' : ok ? ' (pass)' : ' (FAIL)');
  console.log('| Check | Target | Today | Tried |\n| --- | --- | --- | --- |');
  today.forEach(([check, target, now, ok], i) => console.log(`| ${check} | ${target} | ${now}${mark(ok)} | ${build[i][2]}${mark(build[i][3])} |`));
}
