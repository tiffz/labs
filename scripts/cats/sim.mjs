#!/usr/bin/env node
/**
 * Cat Clicker overhaul: a simulator of the economy and the loop. Plain node, no imports, no repo.
 *
 *   node cats-sim.mjs                     when each person reaches what (medians of nine runs)
 *   node cats-sim.mjs timeline eager 1    everything that happens to one player, in order (person, luck)
 *   node cats-sim.mjs tables              every table, as markdown (about a minute)
 *   node cats-sim.mjs robot               the repo's own pacing-test player, and what it misses
 *   node cats-sim.mjs json                every run's events, for other scripts
 *
 * People: eager, explorer, idler, optimiser, phone.
 *
 * Numbers are copied from src/cats/overhaul at commit 39fac31a. "jobData:20" means data/jobData.ts,
 * line 20. `cats-sim-work/check.mjs` feeds the same states to the repo's real functions and to these.
 */

// ------------------------------------------------------------------------------------------------
// 1. Numbers
// ------------------------------------------------------------------------------------------------

/** data/jobData.ts: [title, treats a second, experience]. In unlock order, useGameStateManager:17-27. */
export const JOBS = {
  box_factory: { name: 'Box Factory', levels: [ // jobData:20-32
    ['Box Intern', 1, 3], ['Box Folder', 2, 5], ['Box Tape Specialist', 3, 12], ['Cardboard Quality Inspector', 5, 22],
    ['Flap Coordinator', 7, 35], ['Senior Box Inspector', 11, 52], ['Head of Flaps', 16, 75], ['Chief Box Enthusiast', 23, 105],
    ['Manager of Corners', 32, 145], ['VP of Tape', 45, 200], ['Director of Global Box Strategy', 65, 275],
    ['Chief Cardboard Officer', 95, 375], ['Box Emeritus', 140, 500]] },
  software_developer: { name: 'Software Developer', levels: [ // jobData:40-47
    ['Junior Keyboard Presser', 3, 0], ['Bug Catcher', 12, 15], ['String Theorist', 30, 35], ['Lead Architect', 80, 70],
    ['Principal Engineer', 200, 120], ['Senior Principal Engineer', 480, 180], ['Distinguished Engineer', 1100, 260],
    ['Chief Technology Officer', 2400, 360]] },
  librarian: { name: 'Librarian', levels: [ // jobData:55-65
    ['Book Duster', 15, 0], ['Page Turner', 45, 20], ['Lead Shusher', 120, 45], ['Head of the Cardboard Box Section', 350, 80],
    ['Director of Dewey Decimal Disturbance', 900, 140], ['Chief Information Officer', 2200, 220], ['Master of All Knowledge', 5000, 320]] },
  chef: { name: 'Professional Chef', levels: [ // jobData:73-80
    ['Dish Washer', 25, 0], ['Prep Cook', 85, 25], ['Line Cook', 250, 50], ['Sous Chef', 650, 90], ['Head Chef', 1500, 150],
    ['Executive Chef', 3200, 230], ['Celebrity Chef', 6800, 340], ['Michelin Star Master', 14000, 480]] },
  artist: { name: 'Artist', levels: [ // jobData:88-94
    ['Sketch Pad Owner', 40, 0], ['Junior Illustrator', 140, 30], ['Graphic Designer', 420, 60], ['Art Director', 1100, 110],
    ['Creative Director', 2600, 180], ['Master Artist', 5500, 280], ['Renaissance Human', 11000, 420]] },
  detective: { name: 'Detective', levels: [ // jobData:102-108
    ['Assistant Snooper', 60, 0], ['Evidence Collector', 220, 35], ['Case Investigator', 650, 75], ['Senior Detective', 1700, 130],
    ['Private Investigator', 4000, 210], ['Master Detective', 8500, 320], ['Legendary Sleuth', 17000, 460]] },
  scientist: { name: 'Scientist', levels: [ // jobData:116-122
    ['Lab Assistant', 90, 0], ['Research Associate', 340, 40], ['Project Scientist', 1000, 85], ['Senior Researcher', 2700, 150],
    ['Principal Scientist', 6200, 240], ['Lead Researcher', 13000, 360], ['Nobel Prize Winner', 26000, 520]] },
  astronaut: { name: 'Astronaut', levels: [ // jobData:130-136
    ['Space Cadet', 130, 0], ['Mission Specialist', 520, 45], ['Pilot Astronaut', 1600, 95], ['Mission Commander', 4200, 170],
    ['Space Station Captain', 9500, 270], ['Interplanetary Explorer', 20000, 400], ['Galactic Pioneer', 40000, 580]] },
  entrepreneur: { name: 'Entrepreneur', levels: [ // jobData:144-150
    ['Intern Entrepreneur', 200, 0], ['Startup Founder', 800, 50], ['Series A CEO', 2500, 110], ['Venture Capitalist', 6500, 190],
    ['Industry Disruptor', 15000, 300], ['Global Business Leader', 32000, 450], ['Economic Visionary', 65000, 650]] },
};
export const JOB_ORDER = Object.keys(JOBS);
/**
 * Single numbers to change in a trial, to see what causes what. These are the game's own values.
 * `withRules({ unlockLevel: 3 }, () => play(...))` puts them back afterwards.
 */
export const RULES = {
  unlockLevel: 5, // the next job unlocks at this level of the one before: useGameStateManager:43
  everyTreat: 1e7, // "Own every treat on Earth": goals.ts:42
  petShare: 0.25, // a touch is worth this many seconds of home love, before the x2 for a rested cat: lovePerInteractionSystem:9
  bowlTimes: 8, // each bowl costs this many times the last: thingsData:16-128
  isUpgradeCountSafe: false, // trial: "Buy N merit upgrades" is also done once you cannot pay for another
  without: [], // trial: goals that never go on the form
  minShare: 0, // trial: with a bowl, the cat eats at least this share of your pay
  addShare: 0, // trial: on top of what its bowls hold, the cat eats this share of your pay
  bowlShare: 0, // trial: each bowl adds this share of your pay
  lines: 'now', // trial: 'early' moves each career's lines to its first levels
  rejections: 'dice', // trial: 'two' for exactly two, then hired
  shelf: null, // trial: which career brings each thing to the shop
  dot: false, // trial: a dot on any job whose next step you can pay for
  last: 'count', // trial: 'career' offers the last goal once you hold the ninth job
  lastMinutes: 6, // trial: how many minutes of your own pay the last goal takes
  lastJob: 'entrepreneur',
  lastCounts: 'held', // trial: 'earned' counts what comes in, so shopping cannot set the last goal back
  ninthPays: false, // trial: getting the ninth job finishes the goal you have
  countShare: 1, // trial: the counts of the goals with the cat
  stroll: false, // trial: after the paw, the cat goes somewhere it has not used
  purr: null, // trial: [taps a second a pause is worth, seconds it saves up]
  foodShare: 0, // director: each bowl lets the cat eat this share of your pay, instead of a fixed appetite
  mostShare: 0.5,
  foodScale: 1, // director: feeders and dispensers do this much of what they do now
  workTime: 1, // director: promotions are sized to this many times the usual seconds of love
  homeTime: 1, // director: things and boxes are sized to this many times the usual seconds of pay
  handInWork: 0, // director: also count this many pets a second when sizing promotions
  flat: 0, // director: every goal is sized to this many seconds, whatever the form number (0: today's 60 + 40 a form)
  isSamePay: false, // director: every goal on a form pays the same merits
  isVisits: false, // director: three of the big tap counts ask the cat to use its things instead
  swapAfter: 0, // director: a person puts a goal down after this many seconds with less than half done
  isTwoStepCard: false, // director: the job card shows the newest job's step and the cheapest other
  isFirstVisitSafe: false, // director: a pet never cancels the first visit to a new thing
  hidden: false, // director: no goal names a place your hand has not found
  prices: null, // director: first prices, by thing
  lastNotice: 0, // director: with the ninth job the last goal waits on the goal card; a person takes it after this many seconds
  catGoals: null, // director: another list of goals with the cat
  comfort: 0, // director: each point of room love also makes every treat the cat eats worth this share more
  rows: null, // director: what a level of each merit row adds
  ownPace: 0, // director: goals that count pets ask for this many seconds at the pace you have been petting
};
export function withRules(changes, run) {
  const before = { ...RULES };
  Object.assign(RULES, changes);
  try { return run(); } finally { Object.assign(RULES, before); }
}

/** jobTrainingSystem:4-14 */
export const LOVE_PER_EXPERIENCE = {
  box_factory: 6, software_developer: 12, librarian: 30, chef: 80, artist: 300, detective: 700, scientist: 1900, astronaut: 6000,
  entrepreneur: 13000,
};

/** interviewSystem:36-73: [love for each try, chance]. */
export const INTERVIEWS = {
  box_factory: [5, 1], software_developer: [150, 0.3], librarian: [600, 0.25], chef: [2500, 0.22], artist: [8000, 0.2],
  detective: [25000, 0.18], scientist: [80000, 0.15], astronaut: [250000, 0.12], entrepreneur: [800000, 0.1],
};

/** thingsData:16-116: in shop order. `extra`: each one after the first makes all of them this much better. */
export const THINGS = [
  { id: 'ceramic_bowl', name: 'Bowl', kind: 'bowl', price: 15, times: 8, extra: 1.8, effect: 1 },
  { id: 'slow_feeder', name: 'Slow Feeder', kind: 'food', price: 50, times: 12, extra: 1.8, effect: 1 },
  { id: 'automatic_dispenser', name: 'Treat Dispenser', kind: 'food', price: 200, times: 12, extra: 1.8, effect: 2 },
  { id: 'cardboard_box', name: 'Cardboard Box', kind: 'room', price: 25, times: 2.2, extra: 1.25, effect: 1 },
  { id: 'cat_tree', name: 'Cat Tree', kind: 'room', price: 100, times: 12, extra: 1.8, effect: 2 },
  { id: 'heated_bed', name: 'Heated Bed', kind: 'room', price: 300, times: 12, extra: 1.8, effect: 5 },
  { id: 'window_perch', name: 'Window Perch', kind: 'room', price: 75, times: 12, extra: 1.8, effect: 1.5 },
  { id: 'catnip_garden', name: 'Catnip Garden', kind: 'room', price: 150, times: 12, extra: 1.8, effect: 3 },
];
const THING = Object.fromEntries(THINGS.map((thing) => [thing.id, thing]));
/** The room draws every box and bowl, and one bed. furniture/room.ts:123-131, App.tsx:328-332 */
const isDrawn = (id, count) => id === 'cardboard_box' || id === 'ceramic_bowl' || (id === 'heated_bed' && count === 1);

/** meritUpgradeData:10-52: what each level adds. Ten levels each; level n costs n merits (:54-57). */
export const MERITS = [
  { id: 'love_per_pet_multiplier', name: 'petting', adds: 0.2 },
  { id: 'love_per_pounce_multiplier', name: 'pouncing', adds: 0.25 },
  { id: 'furniture_love_multiplier', name: 'room', adds: 0.15 },
  { id: 'feeding_effect_multiplier', name: 'food', adds: 0.12 },
  { id: 'job_treats_multiplier', name: 'pay', adds: 0.1 },
];
const MERIT_LEVELS = 10;

/** milestoneData:26-241: one merit each. Love and treats count what you hold now, not what you ever made. */
export const MILESTONES = [
  ...[1, 2, 3, 4, 5, 6].map((n) => [`love_${10 ** n}`, (g) => g.love >= 10 ** n]),
  ...[1, 2, 3, 4, 5, 6].map((n) => [`treats_${10 ** n}`, (g) => g.treats >= 10 ** n]),
  ['first_job', (g) => (g.jobLevels.box_factory ?? 0) > 0],
  ['first_promotion', (g) => topLevel(g) >= 2],
  ['job_level_5', (g) => topLevel(g) >= 5],
  ['job_level_10', (g) => topLevel(g) >= 10],
  ['job_level_13', (g) => topLevel(g) >= 13],
  ['first_food_bowl', (g) => (g.thingQuantities.ceramic_bowl ?? 0) > 0],
  ['first_box', (g) => (g.thingQuantities.cardboard_box ?? 0) > 0],
];
const topLevel = (g) => Math.max(0, ...Object.values(g.jobLevels));

/** lovePerInteractionSystem:52 */
const RESTED = 2;

/** goals.ts:40-44 */
export const REVIEWS_BEFORE_LAST = 14;
const FIRST_GOAL = { kind: 'first', from: 0, count: 60, reward: 1, done: false };
/** goals.ts:134-146 */
const WITH_THE_CAT = [
  ['pets', 100], ['feather', 6], ['nose', 20], ['cheeks', 40], ['feather', 12], ['pets', 200], ['nose', 50], ['feather', 20],
  ['cheeks', 100], ['pets', 300], ['feather', 30],
];

/** StoryCaption:4-8, useStory:13-14 */
/** director: three of the big tap counts ask the cat to use its things instead. */
const WITH_VISITS = [
  ['pets', 100], ['feather', 6], ['nose', 20], ['visits', 2], ['feather', 12], ['cheeks', 60], ['visits', 3], ['feather', 20],
  ['nose', 50], ['visits', 4], ['feather', 30],
];
const READ_S = 2.4;
const MAX_WAITING = 1;
const QUIET_AFTER_STORY = 15;
const QUIET_AFTER_AMBIENT = 45;

/** script.ts:207-213, :180-195, :221-235 */
const AFTER_CAT_REVIEW = ['meets.', 'the same paw.', 'the paw prints match.', 'line 1 is still blank.', 'it is consistent, at least.'];
const AFTER_ENDING = ['all of it, since day one.', 'the cat is still here.'];
const COMMENTS = [
  '(some hair)', '(more hair)', '(a tooth mark)', '(warm)', '(one corner is missing)', '(damp)', '(slept on)', '(a crumb)',
  '(folded, badly)', '(a whisker)', '(under the couch)', '(chewed)', '(half of it)', '(in the bowl)',
];
const AMBIENT = {
  petting: ['a purr.', 'the cat leans in.', 'slow blink.', 'warm.', 'hair on your sleeve.'],
  noseClick: ['boop.', 'whiskers twitch.', 'the cat looks at your finger.'],
  earClick: ['an ear flicks.', 'right behind the ear.'],
  cheekPet: ['the cat leans on your hand.', 'a louder purr.'],
  pouncing: ['a wiggle.', 'the eyes go wide.'],
  caught: ['got it.', 'the feather is fine.'],
  happy: ['a small hop.', 'tail up.'],
};
// cheekPet and happy can never show: both log an ordinary pet first, which takes the 45 quiet seconds
// (CatInteractionManager:276, :309, :432-441; useStory:39-40).

/** script.ts:66-177: [id, when, line], in the order the game checks them. */
const pets = (n) => (g) => g.story.pets >= n;
const level = (job, n) => (g) => (g.jobLevels[job] ?? 0) >= (RULES.lines === 'early' ? EARLY_LEVELS[job][NOW_LEVELS[job].indexOf(n)] ?? n : n);
const owns = (thing, n = 1) => (g) => (g.thingQuantities[thing] ?? 0) >= n;
const has = (what) => (g) => g.catHas.includes(what);
const did = (what, n) => (g) => g.specialActions[what] >= n;
const holds = (n) => (g) => g.treats >= n;
const NOW_LEVELS = { box_factory: [1, 3, 4, 6, 9, 13], software_developer: [1, 3, 5, 7], librarian: [1, 3, 6], chef: [1, 4, 6], artist: [1, 4, 6], detective: [1, 3, 5], scientist: [1, 4], astronaut: [1, 3], entrepreneur: [1, 3] };
const EARLY_LEVELS = { box_factory: [1, 2, 3, 4, 6, 9], software_developer: [1, 2, 3, 4], librarian: [1, 2, 3], chef: [1, 2, 3], artist: [1, 2, 3], detective: [1, 2, 3], scientist: [1, 3], astronaut: [1, 3], entrepreneur: [1, 3] };
export const BEATS = [
  ['cat', () => true, 'you have a cat.'],
  ['purr', pets(10), 'it starts to purr.'],
  ['lean', pets(40), 'the cat leans into your hand.'],
  ['blink', pets(150), 'a slow blink.'],
  ['nose', did('noseClicks', 1), 'the cat lets you touch its nose.'],
  ['ear', did('earClicks', 3), 'an ear turns to you.'],
  ['cheek', did('cheekPets', 5), 'the cat pushes its cheek at you.'],
  ['feather', has('feather'), 'the cat plays with you.'],
  ['sleep', has('sleep'), 'the cat falls asleep near you.'],
  ['waited', has('waited'), 'the cat was waiting for you.'],
  ['back', has('home'), 'the cat comes back to you.'],
  ['bowl', has('by ceramic_bowl'), 'crunch.'],
  ['box', has('in cardboard_box'), 'the cat gets in the box.'],
  ['on-box', has('on cardboard_box'), 'the cat sits on the box.'],
  ['in-bed', has('cat bed'), 'somebody is in it.'],
  ['couch', has('couch'), 'that was your spot.'],
  ['counter', has('counter'), 'the cat is not allowed up there.'],
  ['allowed', pets(1), 'soft.'],
  ['hired', level('box_factory', 1), 'you got the job.'],
  ['pocket', (g) => level('box_factory', 1)(g) && holds(6)(g), 'the cat can smell the treats.'],
  ['folds', level('box_factory', 3), 'there is tape on your sleeve.'],
  ['cake', level('box_factory', 4), 'there is cake. it has tape on it.'],
  ['cardboard', level('box_factory', 6), 'everything smells like cardboard.'],
  ['badge', level('box_factory', 9), 'there is a plaque. it came in a box.'],
  ['last-box', level('box_factory', 13), 'they named a box after you.'],
  ['bowls', owns('ceramic_bowl', 5), 'five bowls. one cat.'],
  ['slow', owns('slow_feeder'), 'dinner takes longer now.'],
  ['dispenser', owns('automatic_dispenser'), 'whirr. the cat knows that sound.'],
  ['boxes', owns('cardboard_box', 5), 'more cardboard than cat.'],
  ['perch', owns('window_perch'), 'somewhere, a bird.'],
  ['tree', owns('cat_tree'), 'the cat prefers the box it came in.'],
  ['catnip', owns('catnip_garden'), 'the cat has seen things.'],
  ['bed', owns('heated_bed'), 'the bed is warm. nobody is in it.'],
  ['drawer', holds(500), 'that is a lot of treats.'],
  ['car', holds(5000), 'there are treats in the couch.'],
  ['no-car', holds(50000), 'the couch is mostly treats.'],
  ['hiring', (g) => g.unlockedJobs.includes('software_developer'), 'a software company is hiring.'],
  ['keyboard', level('software_developer', 1), 'there is hair in the keyboard.'],
  ['semicolon', level('software_developer', 3), 'it was a semicolon.'],
  ['meetings', level('software_developer', 5), 'a meeting about meetings.'],
  ['corner', level('software_developer', 7), 'a corner office. no boxes in it.'],
  ['library', level('librarian', 1), 'there are forty books about cats.'],
  ['disagree', level('librarian', 3), 'the books disagree.'],
  ['overdue', level('librarian', 6), 'one book is overdue. there is hair in it.'],
  ['tuna', level('chef', 1), 'everything smells like tuna.'],
  ['soup', level('chef', 4), 'a hair in the soup. black.'],
  ['critic', level('chef', 6), 'the critic cried.'],
  ['sketch', level('artist', 1), 'one black circle. two ears.'],
  ['portraits', level('artist', 4), 'forty portraits. one model.'],
  ['museum', level('artist', 6), 'a museum wants the black circle.'],
  ['case', level('detective', 1), 'the first case is a missing sock.'],
  ['sock', level('detective', 3), 'the sock was under the bed.'],
  ['suspect', level('detective', 5), 'the suspect has whiskers.'],
  ['control', level('scientist', 1), 'the control group is asleep.'],
  ['results', level('scientist', 4), 'the results have hair on them.'],
  ['space', level('astronaut', 1), 'it is quiet up there.'],
  ['moon', level('astronaut', 3), 'no mice on the moon.'],
  ['mogul', level('entrepreneur', 1), 'a treat factory is for sale.'],
  ['price', level('entrepreneur', 3), 'treats are up nine percent.'],
];
/** Lines that come from a job, for "how many promotions say something". */
const JOB_LINES = Object.fromEntries(
  [['box_factory', [1, 3, 4, 6, 9, 13]], ['software_developer', [1, 3, 5, 7]], ['librarian', [1, 3, 6]], ['chef', [1, 4, 6]],
    ['artist', [1, 4, 6]], ['detective', [1, 3, 5]], ['scientist', [1, 4]], ['astronaut', [1, 3]], ['entrepreneur', [1, 3]]]
);

/** CatChoiceSystem:12-31, useSleep:35-39. Seconds. */
const REST = [22, 40];
const STAY = [12, 22];
const LOOK = [4, 7];
const PETTED = 7;
const CURIOUS = 0.9;
/** Not a number in the code: about how long the cat takes to cross to a thing. */
const WALK = 2.5;
const LIKES = { in: 5, on: 3, by: 1 };
/** Measured by rolling the repo's real kit 20,000 times (cats-sim-work/kit-odds.mjs). The first box is always `in` (items.ts:36). */
const BOX_USES = [['in', 0.124], ['on', 0.284], ['by', 0.592]];

// ------------------------------------------------------------------------------------------------
// 2. Rules
// ------------------------------------------------------------------------------------------------

export const newGame = () => ({
  love: 0, treats: 0, unlockedJobs: ['box_factory'], jobLevels: {}, jobInterviews: {}, thingQuantities: {}, catHas: [],
  earnedMerits: [], spentMerits: {}, specialActions: { noseClicks: 0, earClicks: 0, cheekPets: 0, happyJumps: 0 },
  story: { pets: 0, told: [], log: [], said: 0, reviews: 0, plays: 0, finished: false, goal: FIRST_GOAL, merits: 0, open: null },
});

/** jobTrainingSystem:17-37 */
const toNeatPrice = (amount) => {
  const step = 5 * 10 ** Math.max(0, Math.floor(Math.log10(amount)) - 1);
  return Math.max(5, Math.round(amount / step) * step);
};
const costs = {};
export function withPrices(changes, run) {
  const before = { ...LOVE_PER_EXPERIENCE };
  Object.assign(LOVE_PER_EXPERIENCE, changes);
  for (const key of Object.keys(costs)) delete costs[key];
  try { return run(); } finally { Object.assign(LOVE_PER_EXPERIENCE, before); for (const key of Object.keys(costs)) delete costs[key]; }
}
export function promotionCost(id, at) {
  const { levels } = JOBS[id];
  if (at < 1 || at >= levels.length) return null;
  return (costs[`${id}${at}`] ??= (() => {
    const upTo = (experience) => (1 + experience / 10) ** 3;
    const from = at === 1 ? 0 : levels[at - 1][2];
    return toNeatPrice((LOVE_PER_EXPERIENCE[id] * 10 * (upTo(levels[at][2]) - upTo(from))) / 3);
  })());
}

/** thingsData:118-124 */
export const thingPrice = (thing, owned) => Math.floor((RULES.prices?.[thing.id] ?? thing.price) * (thing.kind === 'bowl' ? RULES.bowlTimes : thing.times) ** owned);
export const thingEffect = (thing, count) => (count > 0 ? thing.effect * count * thing.extra ** (count - 1) : 0);

export const meritLevel = (g, name) => g.spentMerits[MERITS.find((m) => m.name === name).id] ?? 0;
const boost = (g, name) => 1 + (RULES.rows?.[name] ?? MERITS.find((m) => m.name === name).adds) * meritLevel(g, name);
/** meritUpgradeData:80-88 */
export const meritPoints = (g) =>
  Math.max(0, g.earnedMerits.length + g.story.merits - Object.values(g.spentMerits).reduce((sum, n) => sum + (n * (n + 1)) / 2, 0));

/** GameEconomyService:43-116, and what one touch pays (lovePerInteractionSystem:11-49). */
export function economy(g) {
  const pay = boost(g, 'pay') * JOB_ORDER.reduce((sum, id) => sum + (g.jobLevels[id] ? JOBS[id].levels[g.jobLevels[id] - 1][1] : 0), 0);
  const total = (kind) => THINGS.reduce((sum, thing) => sum + (thing.kind === kind ? thingEffect(thing, g.thingQuantities[thing.id] ?? 0) : 0), 0);
  const appetite = total('bowl');
  const perTreat = boost(g, 'food') * (1 + RULES.foodScale * total('food')) * (1 + RULES.comfort * boost(g, 'room') * total('room'));
  const auto = boost(g, 'room') * total('room');
  const bowls = g.thingQuantities.ceramic_bowl ?? 0;
  const eaten = RULES.foodShare ? Math.min(pay * RULES.mostShare, bowls ? Math.max(Math.min(1, pay / 2), pay * RULES.foodShare * bowls) : 0) : Math.min(pay / 2, Math.max(appetite, appetite > 0 ? RULES.minShare * pay : 0) + (appetite > 0 ? RULES.addShare * pay : 0) + RULES.bowlShare * (g.thingQuantities.ceramic_bowl ?? 0) * pay);
  const lovePerSecond = auto + eaten * perTreat;
  const base = 1 + Math.floor(lovePerSecond * RULES.petShare);
  return {
    pay, appetite, perTreat, auto, eaten, lovePerSecond, base,
    isCatFull: RULES.foodShare ? bowls * RULES.foodShare >= RULES.mostShare : eaten >= pay / 2,
    pet: Math.round(base * RESTED * boost(g, 'petting')),
    nose: Math.round(base * boost(g, 'petting')),
    pounce: Math.round(base * 2 * RESTED * boost(g, 'pouncing')),
  };
}

/** GameEconomyService:121-151 */
export function earn(g, seconds, e = economy(g)) {
  const total = g.treats + e.pay * seconds;
  const eaten = Math.min(total, e.eaten * seconds);
  g.treats = total - eaten;
  g.cameIn = (g.cameIn ?? 0) + e.pay * seconds;
  g.love += eaten * e.perTreat + e.auto * seconds;
}

/** What the shop will sell you now. ThingsPanel:19-39, ThingCard:38 */
export const isOnShelf = (g, id) => !RULES.shelf?.[id] || Boolean(g.jobLevels[RULES.shelf[id]]);
export const offers = (g, e = economy(g)) =>
  THINGS.filter(({ id }) => isOnShelf(g, id)).filter(({ kind }) => (kind === 'bowl' ? !e.isCatFull : kind === 'food' ? (g.thingQuantities.ceramic_bowl ?? 0) > 0 : true)).map((thing) => ({
    ...thing,
    cost: thingPrice(thing, g.thingQuantities[thing.id] ?? 0),
  }));

// Goals: story/goals.ts
const sum = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);
const NOW = { // goals.ts:22-35
  first: (g) => g.story.pets,
  promotions: (g) => sum(g.jobLevels),
  job: (g) => Object.keys(g.jobLevels).length,
  pets: (g) => g.story.pets,
  feather: (g) => g.story.plays,
  nose: (g) => g.specialActions.noseClicks,
  cheeks: (g) => g.specialActions.cheekPets,
  things: (g) => sum(g.thingQuantities),
  boxes: (g) => g.thingQuantities.cardboard_box ?? 0,
  upgrades: (g) => sum(g.spentMerits),
  save: (g) => g.treats,
  treats: (g) => (RULES.lastCounts === 'earned' ? (g.cameIn ?? 0) : g.treats),
  visits: (g) => g.story.visits ?? 0,
};
export const goalProgress = (g, { kind, from, count, done } = g.story.goal) => (done ? count : Math.max(0, Math.min(count, NOW[kind](g) - from)));
const secondsFor = (g) => RULES.flat || 60 + 40 * g.story.reviews; // :56
function countInReach(budget, max, owned, price) { // :59-78
  const counts = { ...owned };
  for (let bought = 0; bought < max; bought++) {
    const [next] = Object.keys(counts)
      .flatMap((id) => { const cost = price(id, counts[id]); return cost === null ? [] : [{ id, cost }]; })
      .sort((a, b) => a.cost - b.cost);
    if (!next || next.cost > budget) return bought;
    budget -= next.cost;
    counts[next.id]++;
  }
  return max;
}
function promotionsInReach(g) { // :84-89
  const left = Object.entries(g.jobLevels).some(([id, at]) => promotionCost(id, at) !== null);
  const e = economy(g);
  const count = countInReach(g.love + (e.lovePerSecond + RULES.handInWork * e.pet) * secondsFor(g) * RULES.workTime, 8, g.jobLevels, promotionCost);
  return left ? Math.max(1, count) : 0;
}
const savings = (g) => { const e = economy(g); return g.treats + (e.pay - e.eaten) * secondsFor(g) * RULES.homeTime; }; // :92-95
const thingsInReach = (g, things, max) => // :98-107
  Math.max(1, countInReach(savings(g), max, Object.fromEntries(things.map(({ id }) => [id, g.thingQuantities[id] ?? 0])), (id, n) => thingPrice(THING[id], n)));
const NOT_BOWLS = THINGS.filter(({ kind }) => kind !== 'bowl');
const neat = (amount) => { const size = 10 ** Math.floor(Math.log10(Math.max(100, amount))); return Math.ceil(amount / size) * size; }; // :113-116
function upgradesInReach(g) { // :119-132
  let points = meritPoints(g);
  const levels = MERITS.map(({ id }) => g.spentMerits[id] ?? 0);
  let count = 0;
  while (count < 3) {
    const next = levels.map((at, i) => [at, i]).filter(([at]) => at < MERIT_LEVELS).sort((a, b) => a[0] - b[0])[0];
    if (!next) return count;
    points -= next[0] + 1;
    if (points < 0) return count;
    levels[next[1]]++;
    count++;
  }
  return count;
}
export function goalChoices(g) { // :149-176
  const { reviews } = g.story;
  const start = (kind, count, effort) => ({
    kind, count, from: kind === 'treats' || kind === 'save' ? 0 : NOW[kind](g), reward: Math.ceil((2 + reviews) * (RULES.isSamePay && kind !== 'treats' ? 1 : effort)), done: false,
  });
  if (RULES.last === 'count' && reviews + 1 >= REVIEWS_BEFORE_LAST) return [start('treats', RULES.everyTreat, 3)];
  if (RULES.last === 'career' && g.jobLevels[RULES.lastJob]) {
    const e = economy(g);
    if (RULES.lastCounts === 'earned') return [{ ...start('treats', Math.max(1, e.pay) * 60 * RULES.lastMinutes, 3), from: g.cameIn ?? 0 }];
    return [start('treats', neat(g.treats + Math.max(1, e.pay - e.eaten) * 60 * RULES.lastMinutes), 3)];
  }
  let list = RULES.catGoals ?? (RULES.isVisits ? WITH_VISITS : WITH_THE_CAT);
  let [withCat, count] = list[reviews % list.length];
  if (RULES.ownPace && withCat !== 'feather' && withCat !== 'visits') count = Math.max(withCat === 'nose' ? 5 : 20, Math.min(300, 5 * Math.round((RULES.ownPace * (g.pace ?? 1) * { pets: 1, cheeks: 0.6, nose: 0.3 }[withCat]) / 5)));
  if (RULES.hidden && ((withCat === 'nose' && !g.specialActions.noseClicks) || (withCat === 'cheeks' && !g.specialActions.cheekPets))) [withCat, count] = ['pets', RULES.ownPace ? Math.max(20, Math.min(300, 5 * Math.round((RULES.ownPace * (g.pace ?? 1)) / 5))) : 100];
  const promotions = promotionsInReach(g);
  const upgrades = upgradesInReach(g);
  const work = g.unlockedJobs.some((id) => !g.jobLevels[id])
    ? start('job', 1, 1)
    : promotions === 0 || (reviews % 3 === 2 && !RULES.without.includes('save')) ? start('save', neat(savings(g)), 1.5) : start('promotions', promotions, 1.5);
  const home = reviews % 3 === 1 && upgrades > 1 && !RULES.without.includes('upgrades')
    ? start('upgrades', upgrades, 0.5)
    : reviews % 3 === 2 ? start('boxes', thingsInReach(g, [THING.cardboard_box], 4), 0.75) : start('things', thingsInReach(g, NOT_BOWLS.filter(({ id }) => isOnShelf(g, id)), 8), 1);
  return [work, start(withCat, RULES.countShare === 1 || withCat === 'feather' ? count : Math.max(5, Math.round((count * RULES.countShare) / 5) * 5), 1), home];
}

/** progress.ts:77-81 */
export const canAsk = (g) => Object.keys(g.jobLevels).length > 0 && !g.story.open && !g.story.finished && g.story.goal.done;
const isMeritsShown = (g) => Object.keys(g.jobLevels).length > 0 && (g.earnedMerits.length > 0 || g.story.merits > 0);

/** The pacing test's luck, pacing.test.ts:173-179. */
export const nextLuck = (state) => (state * 1664525 + 1013904223) % 4294967296;

// ------------------------------------------------------------------------------------------------
// 3. A session. `s` holds everything that changes, so a run can be copied and played on two ways.
// ------------------------------------------------------------------------------------------------

const TICK = 0.1;
const random = (s) => (s.luck = nextLuck(s.luck)) / 4294967296;
const between = (s, [low, high]) => low + random(s) * (high - low);
const note = (s, type, name, more) => s.events.push({ t: s.t, type, name, ...more });

export const newSession = (seed) => ({
  t: 0, n: 0, luck: seed * 7919 + 1, g: newGame(), events: [], untold: BEATS.map((_, i) => i), touched: true,
  caption: { shown: 0, lastAt: -Infinity, seen: [], quietUntil: 0, lastAmbient: '' },
  cat: { plan: { phase: 'rest', left: 30, home: true }, seat: null, last: '', curious: null, noticed: false, things: [] },
  hand: { doing: null, looking: false, nextLook: 0, owed: 0, lastInput: -30, // it starts out asleep (useStory:50)
    wand: false, nextCatch: 0, isPetted: false, clicks: [] },
  mem: {},
});

function say(s, text) {
  s.g.story.log.push(text);
  s.g.story.said++;
  s.caption.quietUntil = Math.max(s.caption.quietUntil, s.t + QUIET_AFTER_STORY); // useStory:27-32
}

/** progress.ts:49-64 */
function tellStory(s) {
  const { g } = s;
  if (!s.g.story.open)
    s.untold = s.untold.filter((i) => {
      const [id, when, line] = BEATS[i];
      if (!when(g)) return true;
      g.story.told.push(id);
      say(s, line);
      return false;
    });
  const { goal } = g.story;
  const isNinth = RULES.ninthPays && Boolean(g.jobLevels[RULES.lastJob]) && goal.kind !== 'treats';
  const isOutOfMerits = isNinth || RULES.isUpgradeCountSafe && goal.kind === 'upgrades' && goalProgress(g) > 0 && !cheapestMerit(g);
  if (Object.keys(g.jobLevels).length > 0 && !goal.done && (goalProgress(g) >= goal.count || isOutOfMerits)) {
    g.story.goal = { ...goal, done: true };
    g.story.merits += goal.reward;
    note(s, 'goal-done', goal.kind, { count: goal.count, reward: goal.reward });
  }
  for (const [id, when] of MILESTONES)
    if (!g.earnedMerits.includes(id) && when(g)) {
      g.earnedMerits.push(id);
      note(s, 'milestone', id);
    }
}

/** useStory:37-47 */
function notice(s, kind) {
  const { caption, g } = s;
  if (!g.story.told.includes('hired') || s.t < caption.quietUntil) return;
  const fresh = AMBIENT[kind].filter((line) => line !== caption.lastAmbient);
  caption.lastAmbient = fresh[Math.floor(random(s) * fresh.length)];
  say(s, caption.lastAmbient);
  caption.quietUntil = s.t + QUIET_AFTER_AMBIENT;
}

/** StoryCaption:28-37: one line at a time, and only the newest may wait. The rest are never shown. */
function showCaption(s, isWatching) {
  const { caption, g } = s;
  if (g.story.open || caption.shown >= g.story.said || s.t < caption.lastAt + READ_S) return;
  caption.shown = Math.max(caption.shown + 1, g.story.said - MAX_WAITING);
  caption.lastAt = s.t;
  const line = g.story.log[caption.shown - 1];
  if (isWatching && !caption.seen.includes(line)) {
    caption.seen.push(line);
    note(s, 'line', line);
  }
}

// The cat's own choices: engine/systems/CatChoiceSystem.ts, with walking times rounded off.
const rest = (s, left = between(s, REST), home = true) => ({ phase: 'rest', left, home });
function noteCat(s, what) {
  if (s.g.story.told.includes('hired') && !s.g.catHas.includes(what)) s.g.catHas.push(what);
}
function placesFor(s) {
  const places = [{ name: 'couch', use: 'on', sleep: true }, { name: 'couch', use: 'on', sleep: true }, { name: 'counter', use: 'on' }];
  if (s.g.thingQuantities.heated_bed) places.push({ name: 'cat bed', use: 'in', sleep: true });
  return [...places, ...s.cat.things];
}
function decide(s, forBed) {
  const { cat } = s;
  if (cat.seat && cat.seat.use !== 'by') { // it hops down first, then walks home (CatChoiceSystem:243-250)
    cat.seat = null;
    return { phase: 'rest', left: 0.8, home: false };
  }
  let next = null;
  const pick = (places) => {
    let left = random(s) * places.reduce((total, { use }) => total + LIKES[use], 0);
    return places.find(({ use }) => (left -= LIKES[use]) < 0) ?? null;
  };
  if (cat.curious) {
    next = cat.curious;
    cat.curious = null;
    cat.noticed = false;
  } else if (forBed) {
    const beds = placesFor(s).filter(({ sleep }) => sleep);
    next = pick(beds.filter(({ name }) => name === 'cat bed')) ?? pick(beds.filter(({ owned }) => owned));
    if (!next) return cat.plan.home ? rest(s) : { phase: 'walk', left: WALK, to: null };
  } else if (cat.plan.home && cat.things.length > 0) next = pick(placesFor(s).filter(({ name }) => name !== cat.last));
  cat.seat = null;
  if (next) {
    cat.last = next.name;
    return { phase: 'walk', left: WALK, to: next };
  }
  return cat.plan.home ? rest(s) : { phase: 'walk', left: WALK, to: null };
}
function moveCat(s) {
  const { cat, hand } = s;
  if (hand.wand) {
    cat.seat = null;
    cat.plan = null;
    hand.isPetted = false;
    return;
  }
  cat.plan ??= rest(s, 1.5, false);
  if (cat.strollTo) { // it finishes the walk and settles, whatever your hand does
    cat.seat = null;
    cat.last = cat.strollTo.name;
    cat.plan = { phase: 'walk', left: WALK, to: cat.strollTo, isSure: true };
    delete cat.strollTo;
    cat.isOut = RULES.stroll === 'and back';
  }
  const idle = s.t - hand.lastInput;
  const isAsleep = idle >= 30;
  if (isAsleep && !s.g.catHas.includes('sleep')) noteCat(s, 'sleep');
  const wait = (left) => { // CatChoiceSystem:186-191
    if (cat.plan.isSure || (RULES.isFirstVisitSafe && cat.plan.to?.isNew && cat.plan.phase === 'walk')) return;
    if (cat.plan.phase === 'walk') {
      if (cat.plan.to) cat.stopped = (cat.stopped ?? 0) + 1;
      cat.plan = rest(s, left, false);
    } else cat.plan = { ...cat.plan, left };
  };
  if (hand.isPetted) wait(cat.curious ? CURIOUS : Math.max(PETTED, cat.plan.left));
  if (cat.curious && !cat.noticed) wait(CURIOUS);
  hand.isPetted = false;
  cat.noticed = Boolean(cat.curious);

  if (cat.plan.phase === 'walk') {
    cat.plan.left -= TICK;
    if (cat.plan.left > 0) return;
    const { to } = cat.plan;
    if (!to) {
      if (cat.last) noteCat(s, 'home');
      cat.plan = rest(s);
      return;
    }
    cat.seat = to;
    s.g.story.visits = (s.g.story.visits ?? 0) + 1;
    to.isNew = false;
    (s.arrivals ??= []).push({ t: s.t, name: to.name });
    noteCat(s, to.name);
    cat.plan = { phase: 'stay', left: between(s, to.use === 'by' ? LOOK : STAY), home: false };
    return;
  }
  if (!isAsleep) cat.plan.left -= TICK;
  const wantsBed = idle >= 20 && !cat.seat?.sleep;
  if (wantsBed || cat.plan.left <= 0) cat.plan = decide(s, wantsBed);
  if (cat.isOut && cat.plan.phase === 'walk' && !cat.plan.to) { cat.plan.isSure = true; cat.isOut = false; }
}

// What a hand can do
const holdsEnough = { buy: (s, id) => s.g.treats >= thingPrice(THING[id], s.g.thingQuantities[id] ?? 0) };
const ACTIONS = {
  /** items.ts:61-73 */
  buy(s, id) {
    if (!holdsEnough.buy(s, id)) return;
    const { g, cat } = s;
    const owned = g.thingQuantities[id] ?? 0;
    const price = thingPrice(THING[id], owned);
    g.treats -= price;
    g.thingQuantities[id] = owned + 1;
    if (id === 'ceramic_bowl' || id === 'cardboard_box') {
      let use = 'by';
      if (id === 'cardboard_box') {
        let left = random(s);
        use = owned === 0 ? 'in' : (BOX_USES.find(([, odds]) => (left -= odds) < 0) ?? ['by'])[0];
      }
      const thing = { name: `${use} ${id}`, use, owned: true, sleep: use === 'in', isNew: true };
      cat.things.push(thing);
      cat.curious = thing;
      cat.noticed = false;
    }
    note(s, 'buy', id, { count: owned + 1, price, isNew: owned === 0, isDrawn: isDrawn(id, owned + 1) });
  },
  /** useGameStateManager:127-143 */
  promote(s, id) {
    const { g } = s;
    const at = g.jobLevels[id];
    const cost = promotionCost(id, at);
    if (cost === null || g.love < cost) return;
    g.love -= cost;
    g.jobLevels[id] = at + 1;
    const next = JOB_ORDER[JOB_ORDER.indexOf(id) + 1];
    if (at + 1 >= RULES.unlockLevel && next && !g.unlockedJobs.includes(next)) {
      g.unlockedJobs.push(next);
      note(s, 'unlock', next);
    }
    note(s, 'promote', id, { level: at + 1, title: JOBS[id].levels[at][0], cost });
  },
  /** interviewSystem:99-124, useGameStateManager:146-170 */
  interview(s, id) {
    const { g } = s;
    const [cost, chance] = INTERVIEWS[id];
    if (g.jobLevels[id] || g.love < cost) return;
    const rejections = g.jobInterviews[id]?.rejections ?? 0;
    const isHired = RULES.rejections === 'two' ? rejections >= 2 : rejections >= 3 || (!(id === 'box_factory' && rejections < 2) && random(s) < chance);
    g.love -= cost;
    if (isHired) {
      g.jobLevels[id] = 1;
      note(s, 'hire', id, { level: 1, title: JOBS[id].levels[0][0], cost, tries: rejections + 1 });
    } else {
      random(s); // which excuse
      g.jobInterviews[id] = { rejections: rejections + 1 };
      note(s, 'reject', id, { cost });
    }
  },
  merit(s, name) {
    const { id } = MERITS.find((merit) => merit.name === name);
    const at = s.g.spentMerits[id] ?? 0;
    if (at >= MERIT_LEVELS || meritPoints(s.g) < at + 1) return;
    s.g.spentMerits[id] = at + 1;
    note(s, 'merit', name, { level: at + 1 });
  },
  ask(s) {
    const { g } = s;
    if (!canAsk(g)) return;
    g.story.open = (RULES.last === 'career' ? g.story.goal.kind === 'treats' : g.story.reviews >= REVIEWS_BEFORE_LAST) ? 'ending' : 'cat';
    note(s, 'review', g.story.open === 'ending' ? 'the last form' : COMMENTS[g.story.reviews % COMMENTS.length], { number: g.story.reviews + 1 });
  },
  goal(s, goal) {
    const { g } = s;
    const { reviews } = g.story;
    // The form works the goals out again while it is open (GamePanel:68-74), so take the same kind as it stands now.
    const now = goalChoices(g).find(({ kind }) => kind === goal.kind) ?? goalChoices(g)[0];
    Object.assign(g.story, { open: null, reviews: reviews + 1, goal: now });
    if (AFTER_CAT_REVIEW[reviews]) say(s, AFTER_CAT_REVIEW[reviews]);
    if (RULES.stroll && !['pets', 'feather', 'nose', 'cheeks'].includes(now.kind)) {
      const places = placesFor(s);
      const fresh = places.filter(({ name }) => !g.catHas.includes(name));
      const to = fresh.length ? fresh[Math.floor(random(s) * fresh.length)] : places.filter(({ name }) => name !== s.cat.last)[0];
      s.cat.strollTo = to;
    }
    note(s, 'goal', now.kind, { count: now.count, reward: now.reward });
  },
  finish(s) {
    Object.assign(s.g.story, { open: null, finished: true });
    AFTER_ENDING.forEach((line) => say(s, line));
    note(s, 'finished', 'the ending');
  },
  wand(s) {
    s.hand.wand = !s.hand.wand;
    s.hand.nextCatch = s.t;
  },
  look() {},
};

/** One touch of the cat. CatInteractionManager:227-428 */
function touch(s, where, e) {
  const { g, hand } = s;
  const wasAsleep = s.t - hand.lastInput >= 30;
  hand.lastInput = s.t;
  if (wasAsleep) return; // it only wakes up (:232-236)
  const saved = RULES.purr ? Math.max(1, RULES.purr[0] * Math.min(RULES.purr[1], s.t - (hand.lastPet ?? s.t))) : 1;
  hand.lastPet = s.t;
  g.love += saved * (where === 'nose' ? e.nose : e.pet);
  g.story.pets++;
  hand.isPetted = true;
  if (where === 'nose') {
    g.specialActions.noseClicks++;
    return notice(s, 'noseClick');
  }
  notice(s, 'petting');
  if (where === 'cheeks') {
    g.specialActions.cheekPets++;
    notice(s, 'cheekPet');
  }
  hand.clicks = [...hand.clicks.filter((at) => s.t - at < 1.2), s.t];
  if (hand.clicks.length >= 5) { // five in 1.2 seconds and it hops (:287-314)
    hand.clicks = [];
    g.specialActions.happyJumps++;
    notice(s, 'happy');
  }
}

/** One tenth of a second. */
function tick(s, person) {
  s.n++;
  s.t = s.n * TICK;
  const { g, hand } = s;
  const isAway = person.isAway?.(s) ?? false;
  let e = economy(g);

  if (RULES.lastNotice && !isAway && !g.story.open && !g.story.goal.done && g.jobLevels[RULES.lastJob] && g.story.goal.kind !== 'treats') {
    s.mem.ninthAt ??= s.t;
    if (s.t - s.mem.ninthAt > RULES.lastNotice) { g.story.goal = goalChoices(g)[0]; note(s, 'goal', 'treats', { count: g.story.goal.count, isTaken: true }); }
  }
  if (RULES.swapAfter && !isAway && !g.story.open && !g.story.goal.done && g.story.goal.kind !== 'treats' && g.story.goal.kind !== 'first') {
    if (s.mem.goalOf !== g.story.reviews) { s.mem.goalOf = g.story.reviews; s.mem.goalAt = s.t; }
    if (s.t - s.mem.goalAt > RULES.swapAfter && goalProgress(g) < g.story.goal.count / 2) {
      g.story.reviews--;
      const others = goalChoices(g).filter(({ kind }) => kind !== g.story.goal.kind);
      const next = others.length ? person.pick(others, s) : null;
      g.story.reviews++;
      if (next) { g.story.goal = next; s.swaps = (s.swaps ?? 0) + 1; note(s, 'swap', next.kind, { count: next.count }); }
      s.mem.goalAt = s.t;
    }
  }
  if (!isAway) {
    if (hand.doing && s.t >= hand.doing.until) {
      const { what, arg } = hand.doing;
      hand.doing = null;
      hand.looking = true;
      hand.lastInput = s.t;
      ACTIONS[what](s, arg);
      person.after?.(s, what, arg);
      e = economy(g);
    }
    if (!hand.doing && (hand.looking || s.t >= hand.nextLook)) {
      const next = person.next(s, e);
      if (next) hand.doing = { ...next, until: s.t + next.takes };
      else {
        hand.looking = false;
        // Until you are hired there is one button, and it fills as you pet, so nobody misses it.
        hand.nextLook = s.t + (g.jobLevels.box_factory ? person.look : 1);
      }
    }
    if (!hand.doing) {
      const use = person.free(s);
      if ((use === 'feather') !== hand.wand) hand.doing = { what: 'wand', until: s.t + person.press };
      else if (use === 'feather') {
        hand.lastInput = s.t;
        if (s.t >= hand.nextCatch + person.catches) {
          hand.nextCatch = s.t;
          g.love += e.pounce;
          g.story.pets++;
          g.story.plays++;
          noteCat(s, 'feather');
          notice(s, 'caught'); // a drag never logs 'pouncing'; only a click with the feather does (CatInteractionManager:472-477)
        }
      } else if (use !== 'watch') {
        hand.owed += person.touches[use] * TICK;
        for (; hand.owed >= 1; hand.owed--) touch(s, use, e);
      }
    }
  }
  if (s.n % 10 === 0) {
    earn(g, 1, e);
    g.pace = 0.98 * (g.pace ?? 1) + 0.02 * (g.story.pets - (g.petsBefore ?? 0));
    g.petsBefore = g.story.pets;
  }
  moveCat(s);
  tellStory(s);
  showCaption(s, !isAway);
}

/** Plays until the ending, or until time runs out. */
export function play(person, { seed = 1, minutes = 180, from, until } = {}) {
  const s = from ? { ...structuredClone({ ...from, events: [] }) } : newSession(seed);
  const end = s.t + minutes * 60;
  const samples = [];
  while (s.t < end && !(s.g.story.finished && s.caption.shown >= s.g.story.said) && !until?.(s)) {
    tick(s, person);
    if (!from && s.n % 50 === 0) {
      const e = economy(s.g);
      samples.push({ t: s.t, love: s.g.love, treats: s.g.treats, pay: e.pay, lovePerSecond: e.lovePerSecond, pet: e.pet, eaten: e.eaten, perTreat: e.perTreat, auto: e.auto, pets: s.g.story.pets });
    }
    if (person.onGoal && s.g.story.open === 'cat' && s.mem.weighed !== s.g.story.reviews) {
      s.mem.weighed = s.g.story.reviews;
      person.onGoal(s);
    }
  }
  return { person, seed, s, events: s.events, samples };
}

// ------------------------------------------------------------------------------------------------
// 4. The players
// ------------------------------------------------------------------------------------------------

const act = (what, arg, takes) => ({ what, arg, takes });
const cardNow = (s) => s.mem.card ?? [...s.g.unlockedJobs].reverse().find((id) => s.g.jobLevels[id]) ?? s.g.unlockedJobs[0]; // JobPanel:83-86
const cheapest = (list) => [...list].sort((a, b) => a.cost - b.cost)[0];
/** What they can pay for now. In a trial, `shop` leaves some things out. */
const lit = (s, e, { shop = () => true } = {}) => offers(s.g, e).filter((thing) => s.g.treats >= thing.cost && shop(thing));
const isSaving = (g) => (g.story.goal.kind === 'save' || (RULES.lastCounts === 'held' && g.story.goal.kind === 'treats')) && !g.story.goal.done;
/** Nobody shops while a "Save up" goal runs. On the way to ten million, small things still look free. */
const spare = (g, list) =>
  !isSaving(g) ? list : g.story.goal.kind === 'save' ? [] : list.filter(({ cost }) => cost <= g.treats / 10);
const cheapestMerit = (g) => {
  const [next] = MERITS.map(({ name }, i) => ({ name, at: meritLevel(g, name), i })).filter(({ at }) => at < MERIT_LEVELS).sort((a, b) => a.at - b.at || a.i - b.i);
  return next && next.at + 1 <= meritPoints(g) ? next.name : null;
};
/** "Buy 3 merit upgrades" counts how many of the CHEAPEST you can pay for (goals.ts:118-132). Everybody here buys those
 * while that goal runs, which is kind to the game. `habit: 'top'` presses the first lit button instead: see `trap`. */
const meritFor = (g, person, usual) => (g.story.goal.kind === 'upgrades' && !g.story.goal.done && person.habit !== 'top' ? cheapestMerit(g) : usual());
/** The first lit button from the top. The phone tester had petting at 10 of 10 by 6:31 this way. */
const topMerit = (g) => MERITS.find(({ name }) => meritLevel(g, name) < MERIT_LEVELS && meritLevel(g, name) + 1 <= meritPoints(g))?.name ?? null;
/** A step on the job card in front of you, if love covers it. */
function stepOn(s, id, press) {
  const { g } = s;
  if (!g.jobLevels[id]) return g.love >= INTERVIEWS[id][0] ? act('interview', id, press) : null;
  const cost = promotionCost(id, g.jobLevels[id]);
  return cost !== null && g.love >= cost ? act('promote', id, press) : null;
}
/** Follows the dot on a new job, then stays with the newest. `boredAfter`: seconds before trying the other cards. */
const costOf = (g, id) => (g.jobLevels[id] ? promotionCost(id, g.jobLevels[id]) : INTERVIEWS[id][0]);
function followCard(s, press, boredAfter = Infinity) {
  const { g, mem } = s;
  if (RULES.isTwoStepCard) {
    const held = g.unlockedJobs.filter((id) => g.jobLevels[id] && promotionCost(id, g.jobLevels[id]) !== null).reverse();
    const fresh = g.unlockedJobs.find((id) => !g.jobLevels[id]);
    const all = fresh ? [fresh, ...held] : held;
    const byCost = [...all].sort((a, b) => costOf(g, a) - costOf(g, b));
    for (const id of [all[0], byCost.find((id) => id !== all[0])].filter(Boolean)) {
      const step = stepOn(s, id, press);
      if (step) return step;
    }
    return null;
  }
  const fresh = g.unlockedJobs.find((id) => !g.jobLevels[id]);
  if (fresh && mem.card !== fresh) {
    mem.dotAt ??= s.t;
    if (s.t >= mem.dotAt + (mem.dotDelay ?? 0)) {
      mem.card = fresh;
      delete mem.dotAt;
      return act('look', null, press);
    }
  }
  const step = stepOn(s, cardNow(s), press);
  if (step) {
    mem.stepAt = s.t;
    return step;
  }
  if (RULES.dot) {
    const dotted = [...g.unlockedJobs].reverse().find((id) => g.jobLevels[id] && id !== cardNow(s) && stepOn(s, id, press));
    if (!dotted) delete mem.stepDotAt;
    else if (s.t >= (mem.stepDotAt ??= s.t) + Math.min(boredAfter, mem.dotDelay ?? 8)) {
      delete mem.stepDotAt;
      return stepOn(s, dotted, press * 2);
    }
  }
  if (s.t - (mem.stepAt ?? 0) > boredAfter)
    for (const id of g.unlockedJobs) {
      if (!g.jobLevels[id] || id === cardNow(s)) continue;
      const other = stepOn(s, id, press * 2);
      if (other) return other;
    }
  return null;
}
/** The forms come first, for everybody. */
function paperwork(s, person) {
  const { g } = s;
  const { press, read } = person;
  if (g.story.open === 'ending') return act('finish', null, 8);
  if (g.story.open === 'cat') return act('goal', person.pick(goalChoices(g), s), read);
  return canAsk(g) ? act('ask', null, press) : null;
}
const byLook = (order) => (goals) => [...goals].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))[0];
const forGoal = ({ g }) => (!g.story.goal.done && ['nose', 'cheeks', 'feather'].includes(g.story.goal.kind) ? g.story.goal.kind : !g.story.goal.done && g.story.goal.kind === 'visits' ? 'watch' : 'pets');
/** Taps in bursts, as hands do: so many seconds on, then off. */
function inBursts(s) {
  const use = forGoal(s);
  const [on, off] = this.burst;
  return use !== 'feather' && s.t % (on + off) >= on ? 'watch' : use;
}

/** Love from the hand and the home, each second, for someone who pets this fast. */
const loveRate = (g, tapsPerSecond, e = economy(g)) => e.lovePerSecond + tapsPerSecond * e.pet;
/** As if the cat could eat half of any pay: bowls soon catch up. */
const roomyRate = (g, tapsPerSecond) => {
  const e = economy(g);
  const lps = e.auto + (e.pay / 2) * e.perTreat;
  return lps + tapsPerSecond * Math.round((1 + Math.floor(lps / 4)) * 2 * boost(g, 'petting'));
};
const withChange = (g, changes) => ({ ...g, ...changes });

export const PEOPLE = {
  /** Taps as fast as a thumb goes, glances up, buys what is lit, takes the goal that looks quickest. */
  eager: {
    label: 'Eager tapper', touches: { pets: 6, cheeks: 4.5, nose: 3 }, burst: [12, 4], catches: 4, look: 8, press: 0.7, read: 3,
    pick: byLook(['upgrades', 'pets', 'cheeks', 'boxes', 'things', 'nose', 'visits', 'job', 'feather', 'promotions', 'save', 'treats']),
    next(s, e) {
      const { g, mem } = s;
      const form = paperwork(s, this);
      if (form) return form;
      const wantsMerits = g.story.goal.kind === 'upgrades' || meritPoints(g) >= 3 || mem.sheet;
      const merit = isMeritsShown(g) && wantsMerits ? meritFor(g, this, () => topMerit(g)) : null;
      if (merit) {
        const takes = mem.sheet ? this.press : this.press * 2;
        mem.sheet = true;
        return act('merit', merit, takes);
      }
      mem.sheet = false;
      const step = followCard(s, this.press, 45);
      if (step) return step;
      const next = cheapest(spare(g, lit(s, e, this)));
      return next ? act('buy', next.id, this.press) : null;
    },
    free: inBursts,
  },

  /** Pets now and then, sits back to watch, tries one of everything, wants boxes, likes a goal it has not had. */
  explorer: {
    label: 'Slow explorer', touches: { pets: 1.8, cheeks: 1.5, nose: 1.2 }, catches: 6, look: 10, press: 1.4, read: 8,
    pick(goals, s) {
      const seen = s.events.filter(({ type }) => type === 'goal').map(({ name }) => name);
      return [...goals].sort((a, b) => seen.filter((k) => k === a.kind).length - seen.filter((k) => k === b.kind).length)[0];
    },
    next(s, e) {
      const { g } = s;
      const form = paperwork(s, this);
      if (form) return form;
      const merit = isMeritsShown(g) && s.t > 60 ? cheapestMerit(g) : null;
      if (merit) return act('merit', merit, this.press * 1.5);
      const step = followCard(s, this.press, 0);
      if (step) return step;
      const all = spare(g, lit(s, e, this));
      const fresh = cheapest(all.filter(({ id }) => !g.thingQuantities[id]));
      const box = all.find(({ id }) => id === 'cardboard_box');
      const next = fresh ?? box ?? cheapest(all);
      return next ? act('buy', next.id, this.press) : null;
    },
    after(s, what, id) { // stops to see what the new thing does
      if (what === 'buy' && (s.g.thingQuantities[id] === 1 || id === 'cardboard_box')) s.mem.watchUntil = s.t + 8;
      s.hand.looking = !(s.mem.watchUntil > s.t);
      if (!s.hand.looking) s.hand.nextLook = s.mem.watchUntil;
    },
    free(s) {
      if (s.t < (s.mem.watchUntil ?? 0)) return 'watch';
      const goal = forGoal(s);
      if (goal !== 'pets') return goal;
      const at = s.t % 180;
      if (s.t > 100 && at < 14) return 'feather';
      if (s.t > 100 && at > 120 && at < 165) return 'watch';
      return s.t % 20 < 12 ? 'pets' : 'watch';
    },
  },

  /** Gets it going, then leaves the tab open and comes back every five minutes to spend. */
  idler: {
    label: 'Idler', touches: { pets: 3, cheeks: 2.5, nose: 2 }, burst: [10, 5], catches: 5, look: 5, press: 0.9, read: 4,
    pick: byLook(['upgrades', 'job', 'things', 'promotions', 'boxes', 'save', 'pets', 'cheeks', 'nose', 'visits', 'feather', 'treats']),
    isAway(s) {
      const { mem, g, hand } = s;
      if (mem.awayUntil > s.t) return true;
      if (mem.awayUntil) {
        delete mem.awayUntil;
        mem.stayUntil = s.t + 60;
        noteBack(s);
        hand.nextLook = s.t;
      }
      const isRunning = economy(g).lovePerSecond > 0 && s.t > 90;
      if (isRunning && s.t >= (mem.stayUntil ?? 0) && !hand.doing && !hand.looking && !g.story.open) {
        mem.awayUntil = s.t + 300;
        return true;
      }
      return false;
    },
    next(s, e) { // presses everything that is lit, newest job first
      const { g } = s;
      const form = paperwork(s, this);
      if (form) return form;
      const merit = isMeritsShown(g) ? cheapestMerit(g) : null;
      if (merit) return act('merit', merit, this.press * 1.5);
      for (const id of [...g.unlockedJobs].reverse()) {
        const step = stepOn(s, id, this.press * 1.5);
        if (step) return step;
      }
      const next = cheapest(spare(g, lit(s, e, this)));
      return next ? act('buy', next.id, this.press) : null;
    },
    free: inBursts,
  },

  /**
   * Works out the best deal every time, on every card. For trials: `shop` and `merits` say what it may buy,
   * `byPrice` makes it buy the cheapest lit thing, `refuses` lists goals it never takes.
   */
  optimiser: {
    label: 'Optimiser', touches: { pets: 5, cheeks: 4, nose: 2.5 }, burst: [20, 3], catches: 3.5, look: 3, press: 0.5, read: 2,
    pick(goals, s) {
      const { g } = s;
      const e = economy(g);
      const rate = loveRate(g, this.touches.pets, e);
      const seconds = ({ kind, count }) => {
        if (kind === 'upgrades') return 2;
        if (kind === 'pets' || kind === 'nose' || kind === 'cheeks') return count / this.touches[kind];
        if (kind === 'feather') return count * this.catches;
        if (kind === 'visits') return count * 50;
        if (kind === 'job') return (3 * INTERVIEWS[g.unlockedJobs.find((id) => !g.jobLevels[id])][0]) / rate;
        if (kind === 'treats') return 1;
        if (kind === 'save') return Math.max(0, count - g.treats) / Math.max(0.1, e.pay - e.eaten);
        const owned = { ...(kind === 'promotions' ? g.jobLevels : g.thingQuantities) };
        let total = 0;
        for (let i = 0; i < count; i++) {
          const list = kind === 'promotions'
            ? Object.entries(owned).map(([id, at]) => ({ id, cost: promotionCost(id, at) })).filter(({ cost }) => cost !== null)
            : (kind === 'boxes' ? [THING.cardboard_box] : NOT_BOWLS.filter(({ id }) => isOnShelf(g, id))).map((thing) => ({ id: thing.id, cost: thingPrice(thing, owned[thing.id] ?? 0) }));
          const next = cheapest(list);
          if (!next) return Infinity;
          total += next.cost;
          owned[next.id] = (owned[next.id] ?? 0) + 1;
        }
        return Math.max(1, kind === 'promotions' ? (total - g.love) / rate : (total - g.treats) / Math.max(0.1, e.pay - e.eaten));
      };
      const open = goals.filter(({ kind }) => !this.refuses?.includes(kind));
      return [...(open.length ? open : goals)].sort((a, b) => b.reward / (seconds(b) + 6) - a.reward / (seconds(a) + 6))[0];
    },
    next(s, e) {
      const { g, mem } = s;
      const taps = this.touches.pets;
      const form = paperwork(s, this);
      if (form) return form;
      const merit = isMeritsShown(g) ? meritFor(g, this, () => bestMerit(g, taps, this.merits)) : null;
      if (merit) return act('merit', merit, mem.sheet === s.t ? this.press : this.press * 2);
      const step = bestStep(g, taps);
      if (step && g.love >= step.cost) return act(step.what, step.id, step.id === mem.lastJob ? this.press : this.press * 2);
      const thing = this.byPrice ? cheapest(spare(g, lit(s, e, this))) : bestThing(g, taps, this.shop);
      return thing ? act('buy', thing.id, this.press) : null;
    },
    after(s, what, arg) {
      if (what === 'promote' || what === 'interview') s.mem.lastJob = arg;
      if (what === 'merit') s.mem.sheet = s.t;
    },
    free: inBursts,
  },

  /** One thumb. Reads, scrolls, finds the room list and the merits late, trusts the card on screen. */
  phone: {
    label: 'First-timer, phone', touches: { pets: 4, cheeks: 3, nose: 2 }, burst: [10, 6], catches: 6, look: 10, press: 1.3, read: 8,
    /** The middle one appears under the thumb that just pressed Ask, so it wins most of the time. */
    pick: (goals, s) => (goals.length === 1 ? goals[0] : goals[s.g.story.reviews % 3 === 2 ? 2 : 1]),
    next(s, e) {
      const { g, mem } = s;
      mem.dotDelay = 15;
      const form = paperwork(s, this);
      if (form) return form;
      if (isMeritsShown(g) && s.t > 150 && (mem.sheet || s.t > (mem.nextSheet ?? 0) || g.story.goal.kind === 'upgrades')) {
        const merit = cheapestMerit(g);
        if (merit) {
          mem.sheet = true;
          return act('merit', merit, this.press * 1.5);
        }
        mem.sheet = false;
        mem.nextSheet = s.t + 90;
      }
      const step = followCard(s, this.press);
      if (step) return step;
      // Food is on screen; the room list is a scroll away, and the box is its first row.
      const next = spare(g, lit(s, e, this)).filter(({ kind }) => kind !== 'room' || s.t > 80)[0];
      return next ? act('buy', next.id, this.press * (next.kind === 'room' ? 1.6 : 1)) : null;
    },
    free: inBursts,
  },
};
function noteBack(s) { noteCat(s, 'waited'); }

/** Love and pay gained for each merit, weighed the same. */
function bestMerit(g, taps, isAllowed = () => true) {
  const worth = (game) => Math.log(roomyRate(game, taps)) + Math.log(economy(game).pay);
  const now = worth(g);
  const points = meritPoints(g);
  const [best] = MERITS.map(({ id, name }) => ({ name, id, at: g.spentMerits[id] ?? 0 }))
    .filter(({ at, name }) => at < MERIT_LEVELS && isAllowed(name))
    .map((merit) => ({ ...merit, value: (worth(withChange(g, { spentMerits: { ...g.spentMerits, [merit.id]: merit.at + 1 } })) - now) / (merit.at + 1) }))
    .sort((a, b) => b.value - a.value);
  return best && best.at + 1 <= points ? best.name : null;
}
/** Every step you could take in any job, with what one more treat a second costs. */
export function steps(g) {
  return g.unlockedJobs.flatMap((id) => {
    const at = g.jobLevels[id] ?? 0;
    if (!at) {
      const [cost, chance] = INTERVIEWS[id];
      const tries = id === 'box_factory' ? 3 : 1 + (1 - chance) + (1 - chance) ** 2 + (1 - chance) ** 3;
      // A job is worth its first rungs, not its first day.
      const reach = JOBS[id].levels[2][1];
      const total = cost * tries + promotionCost(id, 1) + promotionCost(id, 2);
      return [{ what: 'interview', id, cost, adds: JOBS[id].levels[0][1], price: total / reach }];
    }
    const cost = promotionCost(id, at);
    return cost === null ? [] : [{ what: 'promote', id, cost, adds: JOBS[id].levels[at][1] - JOBS[id].levels[at - 1][1], price: cost / (JOBS[id].levels[at][1] - JOBS[id].levels[at - 1][1]) }];
  });
}
function bestStep(g, taps) {
  const rate = Math.max(0.1, loveRate(g, taps));
  // Least waiting for the most pay: the usual rule for idle games.
  const growth = (roomyRate(g, taps) / Math.max(0.1, economy(g).pay)) * boost(g, 'pay');
  const [best] = steps(g)
    .map((step) => ({ ...step, score: Math.max(0, step.cost - g.love) / rate + (step.price * step.adds) / Math.max(1e-6, step.adds * growth) }))
    .sort((a, b) => a.score - b.score);
  return best ?? null;
}
/** Love a second that each offer adds, for each treat it costs. */
export function deals(g, taps = 0) {
  const now = loveRate(g, taps);
  return offers(g).map((thing) => {
    const next = withChange(g, { thingQuantities: { ...g.thingQuantities, [thing.id]: (g.thingQuantities[thing.id] ?? 0) + 1 } });
    const adds = loveRate(next, taps) - now;
    return { ...thing, adds, value: adds / thing.cost };
  }).sort((a, b) => b.value - a.value);
}
function bestThing(g, taps, filter = () => true) {
  const list = deals(g, taps).filter(filter);
  if (list.length === 0) return null;
  const [target] = list;
  const e = economy(g);
  if (RULES.lastCounts === 'held' && g.story.goal.kind === 'treats' && !g.story.goal.done) {
    // Saving for the last goal: only what earns itself back in pay before the end.
    const left = (g.story.goal.count - g.treats) / Math.max(1, e.pay - e.eaten);
    const lovePerPay = Math.min(...steps(g).map(({ price }) => price), Infinity);
    const isWorth = ({ adds, cost }) => (adds * left * left) / (4 * lovePerPay) > cost;
    return list.find((thing) => g.treats >= thing.cost && isWorth(thing)) ?? null;
  }
  if (isSaving(g)) return list.find(({ cost }) => cost <= g.treats / 20) ?? null;
  if (g.story.goal.kind === 'boxes' || g.story.goal.kind === 'things') {
    const want = cheapest(list.filter(({ id }) => id !== 'ceramic_bowl' && (g.story.goal.kind === 'things' || id === 'cardboard_box')));
    if (want && !g.story.goal.done) return g.treats >= want.cost ? want : null;
  }
  if (g.treats >= target.cost) return target;
  return list.find(({ cost }) => cost <= Math.min(g.treats, target.cost / 12)) ?? null;
}

// ------------------------------------------------------------------------------------------------
// 5. The repo's own robot, story/pacing.test.ts:43-170. One step a second, no hand, sees every job.
// ------------------------------------------------------------------------------------------------

/**
 * `changes` turns one difference between the robot and a person on at a time:
 * taps a second, `goal` how it picks, `card` sees only the newest job.
 */
export function robot({ taps = 1, seed = 1, minutes = 25, pick = (goals, g) => goals[g.story.reviews % goals.length], card = false, stopAtEnd = true } = {}) {
  const g = newGame();
  let luck = seed;
  const roll = () => (luck = nextLuck(luck)) / 4294967296;
  const events = [];
  let t = 0;
  let lastAction = 0;
  let longestWait = 0;
  const waits = [];
  const moments = {};
  const log = (type, name, more) => events.push({ t, type, name, ...more });
  const untold = new Set(BEATS.map((_, i) => i));
  const tell = () => {
    for (const i of untold) {
      if (g.story.open) break;
      const [id, when, line] = BEATS[i];
      if (!when(g)) continue;
      untold.delete(i);
      g.story.told.push(id);
      log('line', line, { id });
    }
    const { goal } = g.story;
    if (Object.keys(g.jobLevels).length > 0 && !goal.done && goalProgress(g) >= goal.count) {
      g.story.goal = { ...goal, done: true };
      g.story.merits += goal.reward;
      log('goal-done', goal.kind, { count: goal.count, reward: goal.reward });
    }
    for (const [id, when] of MILESTONES) if (!g.earnedMerits.includes(id) && when(g)) g.earnedMerits.push(id);
  };
  const step = () => {
    if (g.story.open) {
      if (g.story.open === 'cat') {
        const goal = pick(goalChoices(g), g);
        if (AFTER_CAT_REVIEW[g.story.reviews]) log('line', AFTER_CAT_REVIEW[g.story.reviews]);
        Object.assign(g.story, { open: null, reviews: g.story.reviews + 1, goal });
        log('goal', goal.kind, { count: goal.count, reward: goal.reward });
      } else {
        Object.assign(g.story, { open: null, finished: true });
        log('finished', 'the ending');
      }
      return true;
    }
    if (canAsk(g)) {
      g.story.open = (RULES.last === 'career' ? g.story.goal.kind === 'treats' : g.story.reviews >= REVIEWS_BEFORE_LAST) ? 'ending' : 'cat';
      log('review', COMMENTS[g.story.reviews % COMMENTS.length], { number: g.story.reviews + 1 });
      return true;
    }
    if (isMeritsShown(g)) {
      const points = meritPoints(g);
      const merit = MERITS.find(({ id }) => (g.spentMerits[id] ?? 0) < MERIT_LEVELS && (g.spentMerits[id] ?? 0) + 1 <= points);
      if (merit) {
        g.spentMerits[merit.id] = (g.spentMerits[merit.id] ?? 0) + 1;
        log('merit', merit.name, { level: g.spentMerits[merit.id] });
        return true;
      }
    }
    if (Object.keys(g.jobLevels).length > 0) {
      const next = cheapest(offers(g));
      if (g.treats >= next.cost * (isSaving(g) ? 10 : 1)) {
        roll(); // newSeed
        const owned = g.thingQuantities[next.id] ?? 0;
        g.treats -= next.cost;
        g.thingQuantities[next.id] = owned + 1;
        log('buy', next.id, { count: owned + 1, price: next.cost, isNew: owned === 0, isDrawn: isDrawn(next.id, owned + 1) });
        return true;
      }
    }
    const jobs = [...g.unlockedJobs].reverse();
    for (const id of card ? jobs.slice(0, 1) : jobs) {
      const at = g.jobLevels[id] ?? 0;
      if (at === 0) {
        const [cost, chance] = INTERVIEWS[id];
        if (g.love < cost) continue;
        const rejections = g.jobInterviews[id]?.rejections ?? 0;
        const isHired = RULES.rejections === 'two' ? rejections >= 2 : rejections >= 3 || (!(id === 'box_factory' && rejections < 2) && roll() < chance);
        g.love -= cost;
        if (isHired) { g.jobLevels[id] = 1; log('hire', id, { level: 1, title: JOBS[id].levels[0][0], cost, tries: rejections + 1 }); }
        else { roll(); g.jobInterviews[id] = { rejections: rejections + 1 }; log('reject', id, { cost }); }
        return true;
      }
      const cost = promotionCost(id, at);
      if (cost !== null && g.love >= cost) {
        g.love -= cost;
        g.jobLevels[id] = at + 1;
        const next = JOB_ORDER[JOB_ORDER.indexOf(id) + 1];
        if (at + 1 >= RULES.unlockLevel && next && !g.unlockedJobs.includes(next)) g.unlockedJobs.push(next);
        log('promote', id, { level: at + 1, title: JOBS[id].levels[at][0], cost });
        return true;
      }
    }
    return false;
  };
  tell();
  for (let second = 1; second <= minutes * 60; second++) {
    t = second;
    for (let i = 0; i < taps; i++) {
      g.love += economy(g).pet;
      g.story.pets++;
      tell();
    }
    const acted = step();
    tell();
    const { goal } = g.story;
    if (goal.kind === 'feather' && second % 5 === 0) {
      if (g.story.told.includes('hired') && !g.catHas.includes('feather')) g.catHas.push('feather');
      g.story.plays++;
    }
    if (goal.kind === 'nose' || goal.kind === 'cheeks') {
      g.specialActions.noseClicks++;
      g.specialActions.cheekPets++;
    }
    tell();
    if (acted) {
      longestWait = Math.max(longestWait, second - lastAction);
      waits.push(second - lastAction);
      lastAction = second;
    }
    earn(g, 1);
    tell();
    for (const id of g.story.told) moments[id] ??= second;
    if (economy(g).lovePerSecond > 0) moments.automatic ??= second;
    if (g.story.goal.kind === 'treats') moments.last ??= second;
    if (g.story.finished) moments.finished ??= second;
    if (g.story.reviews > 0) moments[`meets-${g.story.reviews}`] ??= second;
    for (const [id, at] of Object.entries(g.jobLevels)) moments[`${id}-${at}`] ??= second;
    if (stopAtEnd && g.story.finished) break;
  }
  return { g, events, moments, longestWait, waits, luck };
}

// ------------------------------------------------------------------------------------------------
// 6. Reading a run
// ------------------------------------------------------------------------------------------------

export const clock = (seconds) => {
  if (seconds === undefined || seconds === null || Number.isNaN(seconds)) return 'never';
  const whole = Math.round(seconds);
  const [h, m, sec] = [Math.floor(whole / 3600), Math.floor((whole % 3600) / 60), whole % 60];
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
export const short = (n) => (n >= 1e9 ? `${+(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : Math.round(n).toLocaleString('en-US'));

/**
 * Something you have not seen or read before: a line, the first of a kind of thing, anything that shows
 * in the room, a job, a comment on the form, a kind of goal. A bigger number is not new, and nor is a
 * title with no line.
 */
export function newThings(events) {
  const goals = new Set();
  const comments = new Set();
  return events.filter(({ type, name, isNew, isDrawn: drawn }) => {
    if (type === 'line' || type === 'hire' || type === 'finished') return true;
    if (type === 'buy') return isNew || drawn;
    if (type === 'review') return !comments.has(name) && comments.add(name);
    if (type === 'goal') return !goals.has(name) && goals.add(name);
    return false;
  });
}
/** The longest gaps between moments, longest first. */
export function gaps(events, from = 0, to = Infinity) {
  const times = [from, ...events.map(({ t }) => t).filter((t) => t > from && t < to), ...(to < Infinity ? [to] : [])];
  return times.slice(1).map((t, i) => ({ from: times[i], to: t, seconds: t - times[i] })).sort((a, b) => b.seconds - a.seconds);
}

/** Newness as testers mean it: a line, a job, the first of a kind of thing, a new kind of goal. No box copies, no comments. */
export const strictlyNew = (events) => newThings(events).filter((e) => e.type !== 'review' && !(e.type === 'buy' && !e.isNew));

// ------------------------------------------------------------------------------------------------
// 7. Reports
// ------------------------------------------------------------------------------------------------

const LUCKS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const IDS = Object.keys(PEOPLE);
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)];
const when = (t) => (t === Infinity ? 'never' : clock(t));
const find = (run, type, name, at) => run.events.find((e) => e.type === type && e.name === name && (at === undefined || (e.level ?? e.count) === at))?.t ?? Infinity;
const lastGoal = (run) => find(run, 'goal', 'treats');
const ending = (run) => find(run, 'finished', 'the ending');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => ' --- |').join('')}`, ...rows.map((row) => `| ${row.join(' | ')} |`)].join('\n');
const trial = (person, changes) => Object.assign(Object.create(person), changes);
let cached;
const everyone = () => (cached ??= Object.fromEntries(IDS.map((id) => [id, LUCKS.map((seed) => play(PEOPLE[id], { seed, minutes: 150 }))])));
const each = (get) => IDS.map((id) => median(everyone()[id].map(get)));
const people = IDS.map((id) => PEOPLE[id].label);

const REPORTS = {
  'When each person gets there': () => table(['Moment', ...people], [
    ['Hired', (r) => find(r, 'hire', 'box_factory')], ['First promotion', (r) => find(r, 'promote', 'box_factory', 2)],
    ['First form', (r) => r.events.find(({ type }) => type === 'review')?.t ?? Infinity],
    ['Software Developer', (r) => find(r, 'hire', 'software_developer')],
    ...[[3, '3,000'], [4, '15,000'], [5, '65,000'], [6, '200,000']].map(([n, cost]) => [`Developer ${n} (${cost})`, (r) => find(r, 'promote', 'software_developer', n)]),
    ...['librarian', 'chef', 'artist', 'detective'].map((id) => [JOBS[id].name, (r) => find(r, 'hire', id)]),
    ['Last goal', lastGoal], ['Ending', ending],
  ].map(([name, get]) => [name, ...each(get).map(when)])),

  'New things in each two minutes (lines, jobs, first of a kind of thing, kinds of goal)': () => table(['From', ...people],
    [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20].map((m) => [`${m}:00`, ...IDS.map((id) => (everyone()[id].reduce((n, r) => n + strictlyNew(r.events).filter(({ t }) => t >= m * 60 && t < m * 60 + 120).length, 0) / LUCKS.length).toFixed(1))])),

  'Longest stretch with nothing new': () => table(['', ...people], [
    ['Before the last goal', ...IDS.map((id) => { const all = everyone()[id].map((r) => gaps(strictlyNew(r.events), 0, Math.min(lastGoal(r), r.s.t))[0]); const seconds = median(all.map((g) => g.seconds)); return `${Math.round(seconds)} s from ${clock(all.find((g) => g.seconds === seconds).from)}`; })],
    ['Story lines told by 5:00, 10:00, the end (of 59)', ...IDS.map((id) => [300, 600, 1e9].map((t) => median(everyone()[id].map((r) => BEATS.filter(([, , line]) => r.events.some((e) => e.type === 'line' && e.name === line && e.t <= t)).length))).join(', '))],
  ]),

  'The last goal, "Own every treat on Earth"': () => table(['', ...people], [
    ['Begins', (r) => clock(lastGoal(r)), (r) => lastGoal(r)],
    ['Looks as if it will take, at the pay you have then', (r) => { const x = r.samples.find(({ t }) => t >= lastGoal(r)); return (RULES.everyTreat - x.treats) / (x.pay - x.eaten); }],
    ['Really takes', (r) => ending(r) - lastGoal(r)],
  ].map(([name, get, key]) => [name, ...each(key ?? get).map(when)]).concat([
    ['Share of the game', ...each((r) => (ending(r) - lastGoal(r)) / ending(r)).map((x) => `${Math.round(100 * x)}%`)],
    ['New things in it', ...each((r) => strictlyNew(r.events).filter(({ t }) => t > lastGoal(r) && t < ending(r)).length)],
    ['Longest stretch with nothing new', ...each((r) => gaps(strictlyNew(r.events), lastGoal(r), r.s.t)[0].seconds).map((x) => `${Math.round(x)} s`)],
  ])),

  'The wall: each step on the card in front of you, in seconds of love at the rate you have when you face it': () => {
    const faced = (run, id, at) => { // the step up from level `at`, measured over the 30 s after you got there
      const from = at === 1 ? find(run, 'hire', id) : find(run, 'promote', id, at);
      const near = run.samples.filter(({ t }) => t >= from && t <= from + 30);
      if (near.length < 2) return Infinity;
      const spent = run.events.filter(({ type, t }) => ['promote', 'hire', 'reject'].includes(type) && t > near[0].t && t <= near.at(-1).t).reduce((n, e) => n + e.cost, 0);
      return promotionCost(id, at) / ((near.at(-1).love - near[0].love + spent) / (near.at(-1).t - near[0].t));
    };
    const rows = [['box_factory', [1, 2, 3, 4]], ['software_developer', [1, 2, 3, 4, 5]], ['librarian', [1, 2, 3, 4]], ['chef', [1, 2, 3, 4]]]
      .flatMap(([id, levels]) => levels.map((at) => [`${JOBS[id].name} ${at} to ${at + 1}`, short(promotionCost(id, at)), JOB_LINES[id].includes(at + 1) ? 'yes' : 'no', ...IDS.map((who) => { const x = median(everyone()[who].map((r) => faced(r, id, at))); return x === Infinity ? '-' : `${Math.round(x)}`; })]));
    return table(['Step', 'Love', 'Says something', ...people], rows);
  },

  'Why pay does not turn into love: the eager run, as each Developer step lands': () => {
    const run = play(PEOPLE.eager, { seed: 1, minutes: 13 });
    return table(['Developer', 'At', 'Pay', 'The cat eats', 'It could eat', 'So it eats', 'Love from home', 'One pet'], [2, 3, 4, 5, 6, 7].map((at) => {
      const x = run.samples.find(({ t }) => t >= find(run, 'promote', 'software_developer', at));
      return [at, clock(find(run, 'promote', 'software_developer', at)), `${short(x.pay)}/s`, `${x.eaten.toFixed(1)}/s`, `${short(x.pay / 2)}/s`, `${Math.round((200 * x.eaten) / x.pay)}%`, `${short(x.lovePerSecond)}/s`, short(x.pet)];
    }));
  },

  'Promotions that add no love a second when they land (luck 1)': () => table(['Player', 'Promotions', 'Added nothing'], IDS.map((id) => {
    let [all, none] = [0, 0];
    play(trial(PEOPLE[id], { after(s, what, arg) {
      PEOPLE[id].after?.call(this, s, what, arg);
      if (what !== 'promote') return;
      const before = { ...s.g, jobLevels: { ...s.g.jobLevels, [arg]: s.g.jobLevels[arg] - 1 } };
      all++;
      if (economy(s.g).lovePerSecond - economy(before).lovePerSecond < 1e-9) none++;
    } }), { seed: 1, minutes: 150 });
    return [PEOPLE[id].label, all, none];
  })),

  'Goals: each of the three on every form, played to its end': () => {
    const cat = (kind) => (['pets', 'feather', 'nose', 'cheeks'].includes(kind) ? 'with the cat' : kind);
    const tally = {};
    const places = [{}, {}, {}];
    let forms = 0;
    for (const id of IDS) for (const seed of [1, 2, 3, 4, 5, 6]) for (const [n, results] of weighGoals(id, seed).entries()) {
      forms++;
      const rate = ({ reward, seconds }) => (60 * reward) / Math.max(1, seconds);
      const quickest = Math.min(...results.map(({ seconds }) => seconds));
      const best = Math.max(...results.map(rate));
      for (const r of results) {
        const t = (tally[cat(r.kind)] ??= { offered: 0, best: 0, quickest: 0, ratio: [], seconds: [] });
        t.offered++;
        t.ratio.push(r.seconds / quickest);
        t.seconds.push(r.seconds);
        if (rate(r) === best) {
          t.best++;
          places[n % 3][cat(r.kind)] = (places[n % 3][cat(r.kind)] ?? 0) + 1;
        }
        if (r.seconds === quickest) t.quickest++;
      }
    }
    return `${forms} forms.\n\n${table(['Goal', 'Offered', 'Most merits a minute', 'Quickest', 'Median time', 'Against the quickest'], Object.entries(tally).map(([kind, t]) => [kind, t.offered, `${Math.round((100 * t.best) / t.offered)}%`, `${Math.round((100 * t.quickest) / t.offered)}%`, `${Math.round(median(t.seconds))} s`, `x${median(t.ratio).toFixed(1)}`]))}\n\nMost merits a minute, by the form's place in the cycle of three: ${places.map((wins, i) => `${['1, 4, 7, 10, 13', '2, 5, 8, 11', '3, 6, 9, 12'][i]}: ${Object.entries(wins).sort((a, b) => b[1] - a[1]).map(([kind, n]) => `${kind} ${n}`).join(', ')}`).join('; ')}.`;
  },

  'When there is something to choose, before the last goal (luck 1)': () => table(['Player', 'Forms with three goals', 'Things bought', 'With two or more lit', 'Cheapest was also the best deal', 'Steps up', 'With two or more payable'], IDS.map((id) => {
    const [buys, ups] = [[], []];
    const run = play(trial(PEOPLE[id], { next(s, e) {
      const does = PEOPLE[id].next.call(this, s, e);
      if (does?.what === 'buy') {
        const open = deals(s.g).filter(({ cost }) => cost <= s.g.treats);
        buys.push({ open: open.length, same: cheapest(open).id === open[0].id });
      }
      if (does?.what === 'promote' || does?.what === 'interview') ups.push(steps(s.g).filter(({ cost }) => cost <= s.g.love).length);
      return does;
    } }), { seed: 1, minutes: 150, until: ({ g }) => g.story.goal.kind === 'treats' });
    const real = buys.filter(({ open }) => open > 1);
    return [PEOPLE[id].label, run.events.filter(({ type }) => type === 'goal').length - 1, buys.length, real.length, `${real.filter(({ same }) => same).length} of ${real.length}`, ups.length, ups.filter((n) => n > 1).length];
  })),

  '"Buy N merit upgrades", for someone who presses the first lit button': () => table(['Player', 'Stuck for good', 'From', 'Milestones left to pay a merit', 'Stalls over a minute that ended'], ['eager', 'optimiser'].map((id) => {
    const runs = Array.from({ length: 20 }, (_, i) => play(trial(PEOPLE[id], { habit: 'top' }), { seed: i + 1, minutes: 120 }));
    const stuck = runs.filter(({ s }) => s.g.story.goal.kind === 'upgrades' && !s.g.story.goal.done);
    const stalls = runs.flatMap(({ events }) => events.flatMap((e, i) => { if (e.type !== 'goal' || e.name !== 'upgrades') return []; const done = events.slice(i).find(({ type }) => type === 'goal-done'); return done && done.t - e.t > 60 ? [done.t - e.t] : []; }));
    return [PEOPLE[id].label, `${stuck.length} of 20`, when(median(stuck.map(({ events }) => events.filter(({ type }) => type === 'goal').at(-1).t))), MILESTONES.length - median(stuck.map(({ s }) => s.g.earnedMerits.length)), `${stalls.length}, median ${clock(median(stalls))}`];
  })),

  'What happens to the ending when you leave things out of the shop': () => {
    const but = (...ids) => ({ shop: ({ id }) => !ids.includes(id) });
    const noGoals = (...kinds) => ({ refuses: kinds, pick(goals, s) { const open = goals.filter(({ kind }) => !kinds.includes(kind)); return PEOPLE.eager.pick.call(this, open.length ? open : goals, s); } });
    const oneBowl = (person) => ({ next(s, e) { this.shop = ({ id }) => id !== 'ceramic_bowl' || !s.g.thingQuantities.ceramic_bowl; return person.next.call(this, s, e); } });
    const rows = [
      ['Everything', () => ({})], ['No perch, tree, bed or catnip', () => but('window_perch', 'cat_tree', 'heated_bed', 'catnip_garden')],
      ['No room things at all', (p) => ({ ...noGoals('boxes', 'things'), ...(p === PEOPLE.optimiser ? { pick: p.pick } : {}), shop: ({ kind }) => kind !== 'room' })],
      ['Cheapest lit thing first, not the best deal', (p) => (p === PEOPLE.optimiser ? { byPrice: true } : null)],
      ['No merits at all', (p) => (p === PEOPLE.optimiser ? { merits: () => false, refuses: ['upgrades'] } : null)],
      ['No slow feeder', () => but('slow_feeder')], ['No dispenser', () => but('automatic_dispenser')], ['Neither', () => but('slow_feeder', 'automatic_dispenser')], ['One bowl', oneBowl],
    ];
    return table(['Shop', 'Eager: chef', 'Eager: ending', 'Optimiser: chef', 'Optimiser: ending'], rows.map(([name, changes]) => [name, ...['eager', 'optimiser'].flatMap((id) => {
      if (!changes(PEOPLE[id])) return ['', ''];
      const runs = LUCKS.map((seed) => play(trial(PEOPLE[id], changes(PEOPLE[id])), { seed, minutes: 150 }));
      return [when(median(runs.map((r) => find(r, 'hire', 'chef')))), when(median(runs.map(ending)))];
    })]));
  },

  'Merits: the optimiser, allowed only one kind': () => table(['Merits', 'Chef', 'Ending', 'Against the best'], (() => {
    const run = (changes) => { const runs = LUCKS.map((seed) => play(trial(PEOPLE.optimiser, changes), { seed, minutes: 150 })); return [median(runs.map((r) => find(r, 'hire', 'chef'))), median(runs.map(ending))]; };
    const base = run({});
    return [['All, best first', {}], ...['pay', 'petting', 'food', 'pouncing', 'room'].map((name) => [`Only ${name}`, { merits: (kind) => kind === name }]), ['None', { merits: () => false, refuses: ['upgrades'] }]]
      .map(([name, changes]) => { const [chef, end] = run(changes); return [name, when(chef), when(end), `x${(end / base[1]).toFixed(2)}`]; });
  })()),

  'Love a second for each 1,000 treats, in the eager run': () => table(['Thing', '1:00', '2:30', '4:30', '8:00', '12:00'], (() => {
    const lists = [60, 150, 270, 480, 720].map((t) => deals(play(PEOPLE.eager, { seed: 1, minutes: t / 60 }).s.g));
    return THINGS.map(({ id, name }) => [name, ...lists.map((list) => { const d = list.find((x) => x.id === id); return d ? (1000 * d.value).toFixed(1) : 'hidden'; })]);
  })()),

  'Love for one more treat a second, by promotion (* says something)': () => table(['Job', '2', '3', '4', '5', '6', '7', '8', '9 to 13'], JOB_ORDER.map((id) => {
    const cells = JOBS[id].levels.slice(1).map(([, pay], i) => `${short(promotionCost(id, i + 1) / (pay - JOBS[id].levels[i][1]))}${JOB_LINES[id].includes(i + 2) ? '*' : ''}`);
    return [JOBS[id].name, ...Array.from({ length: 7 }, (_, i) => cells[i] ?? ''), cells.slice(7).join(', ')];
  })),

  'Where love comes from (hand, food, room)': () => table(['Minutes', ...people], [[0, 5], [5, 10], [10, 20], [20, 40]].map(([a, b]) => [`${a} to ${b}`, ...IDS.map((id) => {
    const xs = everyone()[id][0].samples.filter(({ t }) => t > a * 60 && t <= b * 60);
    let [hand, food, room] = [0, 0, 0];
    for (let i = 1; i < xs.length; i++) { hand += (xs[i].pets - xs[i - 1].pets) * xs[i].pet; food += 5 * xs[i].eaten * xs[i].perTreat; room += 5 * xs[i].auto; }
    return xs.length < 2 ? '-' : [hand, food, room].map((x) => `${Math.round((100 * x) / (hand + food + room))}%`).join(', ');
  })])),

  'One rule changed at a time': () => table(['Change', ...IDS.map((id) => `${PEOPLE[id].label}: longest dead stretch before the last goal, ending`)], [
    ['As it is', {}], ['Next job opens at level 4', { unlockLevel: 4 }], ['Next job opens at level 3', { unlockLevel: 3 }], ['Each bowl costs x5, not x8', { bowlTimes: 5 }], ['Last goal is 3M treats', { everyTreat: 3e6 }], ['Last goal is 1M treats', { everyTreat: 1e6 }], ['A pet pays a third as much of home love', { petShare: 0.08 }],
  ].map(([name, rules]) => [name, ...withRules(rules, () => IDS.map((id) => {
    const runs = [1, 2, 3, 4, 5].map((seed) => play(PEOPLE[id], { seed, minutes: 150 }));
    return `${Math.round(median(runs.map((r) => gaps(strictlyNew(r.events), 0, Math.min(lastGoal(r), r.s.t))[0].seconds)))} s, ${when(median(runs.map(ending)))}`;
  }))])),

  "The repo's pacing test, its own four runs": () => table(['Pets a second, luck', 'longestWait (must be under 120 s)', 'Longest with nothing new', 'Second longest', 'New things, 8:00 to 10:00', 'Goal kinds it picks'], [[1, 1], [1, 2], [2, 1], [2, 2]].map(([taps, seed]) => {
    const r = robot({ taps, seed, minutes: 25 });
    const [a, b] = gaps(strictlyNew(r.events), 0, 1500);
    return [`${taps}, ${seed}`, `${r.longestWait} s`, `${Math.round(a.seconds)} s from ${clock(a.from)}`, `${Math.round(b.seconds)} s from ${clock(b.from)}`, strictlyNew(r.events).filter(({ t }) => t >= 480 && t < 600).length, [...new Set(r.events.filter(({ type }) => type === 'goal').map(({ name }) => name))].join(', ')];
  })),

  'The same robot with one habit changed (median of five)': () => {
    const order = ['upgrades', 'pets', 'cheeks', 'boxes', 'things', 'nose', 'visits', 'job', 'feather', 'promotions', 'save', 'treats'];
    const tester = ['promotions', 'upgrades', 'nose', 'promotions', 'upgrades', 'boxes', 'nose', 'promotions', 'cheeks', 'promotions', 'upgrades', 'save', 'things', 'treats'];
    return table(['Robot', 'Developer 4', 'Developer 6', 'Last goal', 'Ending'], [
      ['As it is, 1 pet a second', { taps: 1 }], ['As it is, 2 pets a second', { taps: 2 }], ["2 a second, the phone tester's own goals", { taps: 2, pick: (goals, g) => goals.find(({ kind }) => kind === tester[g.story.reviews]) ?? goals[0] }],
      ['1 a second, takes the goal that looks quickest', { taps: 1, pick: byLook(order) }], ['2 a second, sees only the newest job card', { taps: 2, card: true }], ['5 a second', { taps: 5 }],
    ].map(([name, options]) => { const runs = [1, 2, 3, 4, 5].map((seed) => robot({ seed, minutes: 120, ...options })); const m = (key) => when(median(runs.map(({ moments }) => moments[key] ?? Infinity))); return [name, m('software_developer-4'), m('software_developer-6'), m('last'), m('finished')]; }));
  },

  'Every promotion (* says something)': () => table(['Step', 'Love', ...people], JOB_ORDER.flatMap((id) => JOBS[id].levels.map(([title], i) => {
    const got = each((r) => (i ? find(r, 'promote', id, i + 1) : find(r, 'hire', id)));
    return got.every((t) => t === Infinity) ? null : [`${JOBS[id].name} ${i + 1}, ${title}${JOB_LINES[id].includes(i + 1) ? '*' : ''}`, i ? short(promotionCost(id, i)) : `${short(INTERVIEWS[id][0])} a try`, ...got.map(when)];
  }).filter(Boolean))),

  'Every purchase': () => table(['Thing', 'Treats', 'Shows in the room', ...people], THINGS.flatMap((thing) => Array.from({ length: 16 }, (_, i) => {
    const got = each((r) => find(r, 'buy', thing.id, i + 1));
    return got.every((t) => t === Infinity) ? null : [`${thing.name} ${i + 1}`, short(thingPrice(thing, i)), isDrawn(thing.id, i + 1) ? 'yes' : 'no', ...got.map(when)];
  }).filter(Boolean))),

  'Every new line, when it first shows': () => table(['Line', ...people], [...BEATS.map(([, , line]) => line), ...AFTER_CAT_REVIEW, ...Object.values(AMBIENT).flat(), ...AFTER_ENDING].map((line) => [line, ...each((r) => find(r, 'line', line)).map(when)])),

  'Every goal, luck 1 (picked, then how long it took)': () => table(['Form', ...people], Array.from({ length: REVIEWS_BEFORE_LAST }, (_, i) => [i + 1, ...IDS.map((id) => {
    const { events } = everyone()[id][0];
    const at = events.map(({ type }, n) => (type === 'goal' ? n : -1)).filter((n) => n >= 0)[i];
    if (at === undefined) return '-';
    const goal = events[at];
    const done = events.slice(at).find(({ type }) => type === 'goal-done');
    return `${clock(goal.t)} ${goal.name} ${short(goal.count)}, ${done ? `${Math.round(done.t - goal.t)} s` : 'never'}`;
  })])),
};

/** At every form: copy the game, play each of the three goals to its end. */
export function weighGoals(id, seed) {
  const base = PEOPLE[id];
  const forms = [];
  play(trial(base, { onGoal(s) {
    const offered = goalChoices(s.g);
    if (offered.length < 2) return;
    // The hand has already settled on a goal by now. Take that back, or every copy plays the same one.
    const from = { ...s, hand: { ...s.hand, doing: null, looking: true } };
    forms.push(offered.map(({ kind, reward }) => {
      let picks = 0;
      const steered = trial(base, { onGoal: undefined, pick(goals, copy) { return (picks++ === 0 && goals.find((goal) => goal.kind === kind)) || base.pick.call(base, goals, copy); } });
      const run = play(steered, { from, minutes: 20, until: ({ g }) => g.story.goal.done && !g.story.open });
      const done = run.events.find(({ type }) => type === 'goal-done');
      return { kind, reward, seconds: done ? done.t - s.t : 1200 };
    }));
  } }), { seed, minutes: 120, until: ({ g }) => g.story.goal.kind === 'treats' });
  return forms;
}

const print = (...lines) => process.stdout.write(`${lines.join('\n')}\n`);
process.stdout.on('error', ({ code }) => process.exit(code === 'EPIPE' ? 0 : 1)); // `| head` closes early
if (process.argv[1]?.endsWith('director-sim.mjs')) {
  const [command = 'summary', who = 'eager', luck = '1'] = process.argv.slice(2);
  const show = (names) => { for (const name of names) print(`\n### ${name}\n`, REPORTS[name]()); };
  const names = Object.keys(REPORTS);
  if (command === 'summary') show(names.slice(0, 4));
  else if (command === 'tables') show(names);
  else if (command === 'robot') show(names.filter((name) => /pacing test|same robot/.test(name)));
  else if (command === 'json') print(JSON.stringify(Object.fromEntries(IDS.map((id) => [id, everyone()[id].map(({ seed, events }) => ({ seed, events }))]))));
  else if (command === 'timeline' && PEOPLE[who])
    for (const { t, type, name, ...more } of play(PEOPLE[who], { seed: +luck, minutes: 150 }).events)
      print(`${clock(t).padStart(7)}  ${type.padEnd(10)} ${name}${Object.entries(more).filter(([k]) => !/^is/.test(k)).map(([k, v]) => `  ${k} ${typeof v === 'number' ? short(v) : v}`).join('')}`);
  else print('Try: summary, timeline <person> <luck>, tables, robot, json. People: ' + IDS.join(', '));
}
