import { lookOf } from '../../furniture/look';
import { CAT_X, ROOM_WIDTH } from '../../furniture/room';
import { FLOOR_DEPTH } from '../../furniture/placing';
import type { Spot } from '../../furniture/spots';
import { WORLD_DEPTH, catHeight, perspectiveScale } from '../../services/CatCoordinateSystem';
import type { CatPlan, EntityId, Seat, Transform3, World } from '../ECS';
import { redraw } from '../spawn';

/** The middle of the rug, where you pet it. */
export const HOME = { x: CAT_X + 18, z: 720 };
/** The front of the rug, as near to you as it can sit. Only the ending calls it here. */
export const FRONT = { x: HOME.x, z: 930 };

const REST_MS = [22_000, 40_000] as const;
const STAY_MS = [12_000, 22_000] as const;
/** Beside a bowl or a small box there is less to do. */
const LOOK_MS = [4_000, 7_000] as const;
/** It never walks off while you are petting it. */
const PETTED_MS = 7_000;
/** A new thing must be seen to, but not before you have seen it arrive. */
const CURIOUS_MS = 900;
const BACK_SOON_MS = 1_500;
const HOP_MS = 460;
const HOP_HEIGHT = 46;
/** As shares of the running speeds in `RunControlSystem`. */
const WALK_X = 0.62;
const WALK_Z = 0.62;
/** Something is in the way that should not be. Go home. */
const LOST_MS = 9_000;
const ARRIVED = 9;
/** Coming to sit by you, it trots from afar, and the last steps are slow ones. */
const NEAR_YOU = 320;

/** How much the cat likes each kind of place. */
const LIKES: Record<string, number> = { in: 5, on: 3, by: 1 };

const between = ([low, high]: readonly [number, number]) => low + Math.random() * (high - low);

interface Choice {
  seat: Seat;
  /** Where to walk before the hop. The seat itself when there is no hop. */
  from: { x: number; z: number };
}

/** The cat never comes nearer the wall than this. */
const AT_WALL = 30;
/** Up on the wall, this many units above the skirting. */
const onWall = (up: number) => ({ z: AT_WALL, y: catHeight((up + (AT_WALL / WORLD_DEPTH) * FLOOR_DEPTH) / perspectiveScale(AT_WALL)) });

/** Where the cat would be, in its own units, if it used this spot. */
function seatAt(world: World, id: EntityId, spot: Spot): Seat | null {
  const renderable = world.renderables.get(id);
  const at = world.transforms.get(id);
  const look = renderable && lookOf(renderable);
  if (!renderable || !at || !look) return null;
  const { bounds, scale } = look;
  const size = scale * perspectiveScale(at.z);
  const x = at.x + (spot.x - (bounds.left + bounds.right) / 2) * size;
  const name = renderable.owned ? `${spot.use} ${renderable.owned.thing}` : renderable.kind;
  return {
    entity: id,
    owned: renderable.owned,
    use: spot.use,
    name,
    sleep: spot.sleep ?? false,
    x,
    y: catHeight(spot.y * scale),
    // Just in front of the thing, or just behind it to look over the top.
    z: spot.use === 'by' ? at.z - 14 : at.z + 1,
    ...(look.hangs && onWall(at.y + spot.y * size)),
  };
}

/** False once it is sold, traded or moved. */
const isStillThere = (world: World, { entity, owned }: Seat) => {
  const now = world.renderables.get(entity);
  return now !== undefined && now.owned === owned;
};

/** Something already stands there, such as the lamp on the counter. */
const isTaken = (world: World, seat: Seat) =>
  [...world.renderables.entries()].some(([id, renderable]) => {
    if (id === seat.entity || renderable.furniture?.mount !== 'floor') return false;
    const at = world.transforms.get(id);
    const look = lookOf(renderable);
    if (!at || !look || at.y <= 0) return false;
    const half = ((look.bounds.right - look.bounds.left) * look.scale * perspectiveScale(at.z)) / 2;
    const cat = 80 * perspectiveScale(seat.z);
    return Math.abs(at.z - seat.z) < 20 && Math.abs(at.x - seat.x) < half + cat;
  });

/** So near a wall that the picture ends before the cat does. */
const isCutOff = ({ x, z }: Seat) => {
  const half = 118 * perspectiveScale(z);
  return x < half || x > ROOM_WIDTH - half;
};

/** Something stands in front of its face, such as the scratching post. */
const isFaceHidden = (world: World, seat: Seat) => {
  const floorAt = (z: number) => (-z / WORLD_DEPTH) * FLOOR_DEPTH;
  const size = perspectiveScale(seat.z);
  const base = floorAt(seat.z) + (seat.y / catHeight(1)) * size;
  // The eyes and nose, measured on the drawing.
  const face = { left: seat.x - 62 * size, right: seat.x + 45 * size, bottom: base + 92 * size };
  return [...world.renderables.entries()].some(([id, renderable]) => {
    const at = world.transforms.get(id);
    const look = lookOf(renderable);
    if (id === seat.entity || !at || !look || at.z <= seat.z || renderable.furniture?.mount === 'wall' || renderable.furniture?.mount === 'rug') return false;
    const scale = look.scale * perspectiveScale(at.z);
    const half = ((look.bounds.right - look.bounds.left) * scale) / 2;
    return at.x + half > face.left && at.x - half < face.right && floorAt(at.z) + look.bounds.top * scale > face.bottom;
  });
};

function choicesFrom(world: World, cat: Transform3): Choice[] {
  return [...world.renderables.entries()].flatMap(([id, renderable]) =>
    (lookOf(renderable)?.spots ?? []).flatMap((spot) => {
      const seat = seatAt(world, id, spot);
      if (!seat || isCutOff(seat) || isTaken(world, seat) || isFaceHidden(world, seat)) return [];
      if (seat.use === 'by') return [{ seat, from: { x: seat.x, z: seat.z } }];
      // Up onto furniture from the front, and into small things from whichever side is nearer.
      const from = seat.z > 300
        ? { x: seat.x - Math.sign(seat.x - cat.x || 1) * 105 * perspectiveScale(seat.z), z: seat.z + 6 }
        : { x: seat.x, z: 330 };
      return [{ seat, from }];
    })
  );
}

function pick(choices: Choice[]): Choice | null {
  const weights = choices.map(({ seat }) => LIKES[seat.use]);
  let left = Math.random() * weights.reduce((sum, weight) => sum + weight, 0);
  return choices.find((_, i) => (left -= weights[i]) < 0) ?? choices[choices.length - 1] ?? null;
}

const tellUse = (what: string) => document.dispatchEvent(new CustomEvent('cat-uses', { detail: what }));

/** Lets go of whatever the cat is on, so that gravity or a hop can take over. */
function getOff(world: World, id: EntityId): void {
  const seat = world.seats.get(id);
  if (!seat) return;
  world.seats.delete(id);
  redraw(world, seat.entity);
}

const stop = (world: World, id: EntityId) => world.runControls.set(id, { moveX: 0, moveZ: 0 });

/** Steers towards a place. True once there. */
function walkTo(world: World, id: EntityId, at: Transform3, to: { x: number; z: number }, hurry = 1): boolean {
  const [dx, dz] = [to.x - at.x, to.z - at.z];
  const far = Math.hypot(dx, dz);
  if (far < ARRIVED) {
    stop(world, id);
    return true;
  }
  // Slow down for the last steps, or it overshoots and shuffles.
  const pace = hurry * Math.min(1, Math.max(0.2, far / 60));
  world.runControls.set(id, { moveX: (dx / far) * WALK_X * pace, moveZ: (dz / far) * WALK_Z * pace });
  return false;
}

const hopTo = (at: Transform3, to: { x: number; y: number; z: number }, seat: Seat | null): CatPlan => ({
  phase: 'hop',
  from: { x: at.x, y: at.y, z: at.z },
  to: { x: to.x, y: to.y, z: to.z },
  seat,
  done: 0,
});

const rest = (ms: number = between(REST_MS)): CatPlan => ({ phase: 'rest', left: ms });

/**
 * What the cat does when you leave it alone: it gets up, picks something you own, goes and uses it,
 * then comes back to the rug. Petting makes it stay. The wand and the arrow keys take over at once.
 */
export const CatChoiceSystem = (world: World, dtMs: number): void => {
  for (const [id] of world.cats.entries()) {
    const at = world.transforms.get(id);
    if (!at) continue;
    const wish = world.catWishes.get(id) ?? {};
    const seat = world.seats.get(id);
    // Sold or traded while the cat was in it: it drops to the floor.
    if (seat && !isStillThere(world, seat)) {
      getOff(world, id);
      world.catPlans.set(id, rest(1_500));
      continue;
    }
    if (!wish.free) {
      getOff(world, id);
      world.catPlans.delete(id);
      if (wish.called && wish.still) world.transforms.set(id, { ...at, x: FRONT.x, y: 0, z: FRONT.z });
      continue;
    }

    const isHome = Math.hypot(at.x - HOME.x, at.z - HOME.z) < 30;
    // You have just put the wand down, maybe with the cat at the edge of the picture.
    let plan = world.catPlans.get(id) ?? rest(isHome ? undefined : BACK_SOON_MS);
    const wait = (ms: number) => {
      if (plan.phase === 'walk') {
        stop(world, id);
        plan = rest(ms);
      } else if (plan.phase !== 'hop') plan = { ...plan, left: ms };
    };
    if (wish.petted || wish.waits) wait(wish.curious && !wish.setOff ? CURIOUS_MS : Math.max(PETTED_MS, plan.phase === 'hop' ? 0 : plan.left));
    // It drops what it was doing, once, to see the new thing.
    if (wish.curious && !wish.noticed) wait(CURIOUS_MS);
    world.catWishes.set(id, { ...wish, petted: false, noticed: Boolean(wish.curious), setOff: wish.noticed && wish.setOff });

    if (wish.called && plan.phase !== 'hop') plan = comeToFront(world, id, at);
    else if (plan.phase === 'hop') {
      const done = Math.min(1, plan.done + dtMs / HOP_MS);
      const { from, to } = plan;
      // Get beside the thing early in the hop, so it lands inside instead of popping through the front.
      const across = Math.min(1, done * 1.5);
      world.transforms.set(id, {
        x: from.x + (to.x - from.x) * done,
        y: from.y + (to.y - from.y) * done + 4 * HOP_HEIGHT * done * (1 - done),
        z: from.z + (to.z - from.z) * across,
      });
      if (done < 1) plan = { ...plan, done };
      else if (plan.seat && isStillThere(world, plan.seat)) plan = settle(world, id, plan.seat);
      else plan = rest(300);
    } else if (plan.phase === 'walk') {
      const left = plan.left - dtMs;
      const arrived = walkTo(world, id, at, plan.to);
      if (!arrived && left > 0) plan = { ...plan, left };
      else if (!arrived || !plan.seat) {
        if (arrived && world.lastUse) tellUse('home');
        plan = rest();
      } else if (!isStillThere(world, plan.seat)) plan = rest(1_000);
      else plan = plan.seat.use === 'by' ? settle(world, id, plan.seat) : hopTo(at, plan.seat, plan.seat);
    } else {
      // Time stands still while it sleeps.
      const left = wish.asleep ? plan.left : plan.left - dtMs;
      const wantsBed = Boolean(wish.sleepy) && !wish.waits && seat?.sleep !== true;
      plan = wantsBed || left <= 0 ? (decide(world, id, at, isHome, wantsBed) ?? rest()) : { ...plan, left };
    }
    world.catPlans.set(id, plan);
  }
};

function settle(world: World, id: EntityId, seat: Seat): CatPlan {
  stop(world, id);
  world.velocities.set(id, { vx: 0, vy: 0, vz: 0 });
  world.transforms.set(id, { x: seat.x, y: seat.y, z: seat.z });
  world.seats.set(id, seat);
  redraw(world, seat.entity);
  const wish = world.catWishes.get(id);
  if (wish?.curious === seat.entity) world.catWishes.set(id, { ...wish, curious: undefined });
  tellUse(seat.name);
  return { phase: 'stay', left: between(seat.use === 'by' ? LOOK_MS : STAY_MS) };
}

/** Down first, on the side that faces the rug. The next step follows as soon as it lands. */
function stepDown(world: World, id: EntityId, at: Transform3, seat: Seat): CatPlan {
  const isDeep = seat.z < 300;
  const to = isDeep
    ? { x: seat.x, y: 0, z: 330 }
    : { x: seat.x + Math.sign(HOME.x - seat.x) * 110 * perspectiveScale(seat.z), y: 0, z: seat.z + 30 };
  getOff(world, id);
  return hopTo(at, to, null);
}

function comeToFront(world: World, id: EntityId, at: Transform3): CatPlan {
  const seat = world.seats.get(id);
  if (seat && seat.y > 1) return stepDown(world, id, at, seat);
  getOff(world, id);
  const isNear = Math.hypot(at.x - FRONT.x, at.z - FRONT.z) < NEAR_YOU;
  if (!isAtFront(world)) walkTo(world, id, at, FRONT, isNear ? 0.65 : 1.35);
  return rest();
}

/** True once it sits at the front of the rug. */
export function isAtFront(world: World): boolean {
  const [cat] = [...world.cats.entries()];
  const at = cat && world.transforms.get(cat[0]);
  return at !== undefined && at.y < 1 && Math.hypot(at.x - FRONT.x, at.z - FRONT.z) < ARRIVED * 1.5;
}

function decide(world: World, id: EntityId, at: Transform3, isHome: boolean, forBed: boolean): CatPlan | null {
  const wish = world.catWishes.get(id) ?? {};
  const seat = world.seats.get(id);
  if (seat && seat.y > 1) return stepDown(world, id, at, seat);
  const all = choicesFrom(world, at);
  const isOwned = ({ seat: { entity } }: Choice) => Boolean(world.renderables.get(entity)?.owned);
  let next: Choice | null = null;
  if (wish.curious) {
    next = all.find(({ seat: { entity } }) => entity === wish.curious) ?? null;
    world.catWishes.set(id, { ...wish, curious: next ? wish.curious : undefined, setOff: true });
  } else if (forBed) {
    const beds = all.filter(({ seat: { sleep } }) => sleep);
    next = pick(beds.filter(({ seat: { name } }) => name === 'cat bed')) ?? pick(beds.filter(isOwned));
    if (!next) {
      // Nowhere good to sleep, so the rug will do.
      return isHome ? null : { phase: 'walk', to: HOME, seat: null, left: LOST_MS };
    }
  } else if (isHome && all.some(isOwned)) {
    next = pick(all.filter(({ seat: { name } }) => name !== world.lastUse));
  }
  if (next) {
    getOff(world, id);
    world.lastUse = next.seat.name;
    return { phase: 'walk', to: next.from, seat: next.seat, left: LOST_MS };
  }
  getOff(world, id);
  return isHome ? rest() : { phase: 'walk', to: HOME, seat: null, left: LOST_MS };
}

/** Puts the cat straight into a place, for tests and pictures. False when there is no such place. */
export function sitForTest(world: World, name: string): boolean {
  const [cat] = [...world.cats.entries()];
  const at = cat && world.transforms.get(cat[0]);
  const choice = at && choicesFrom(world, at).find(({ seat }) => seat.name === name);
  if (!choice) return false;
  getOff(world, cat[0]);
  world.catPlans.set(cat[0], settle(world, cat[0], choice.seat));
  return true;
}
