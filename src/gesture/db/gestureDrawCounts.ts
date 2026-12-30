/**
 * How often a photo was drawn, counted per device so a sync can tell a new draw from one it has seen.
 *
 * A merge cannot use the totals alone: adding them counts the same draws again on every pull, and
 * taking the larger loses draws made on two devices between syncs. So each device counts its own
 * draws in `byDevice`. For one device the larger count is always the later one, and the total is the
 * sum over devices. Draws in the total that no device claims are from before `byDevice` existed;
 * both copies hold the same ones, so the larger wins there too. No count ever goes down.
 *
 * One loss remains, once. Draws two devices made before this and had not synced keep only the larger
 * count. A total does not say which draws are in it: 5 here and 3 on Drive is what 2 new draws look
 * like, and also what 8 separate ones look like. Adding them would bring the inflation back.
 */
import type { GestureDrawRecord, GestureDrawTally } from '../types';

const DEVICE_ID_KEY = 'labs_gesture_draw_device_v1';
/** Used when storage is blocked: this session counts as a device of its own. */
let sessionId = newDeviceId();

function newDeviceId(): string {
  return crypto.randomUUID().slice(0, 8);
}

function deviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_ID_KEY) ?? newDeviceId();
    localStorage.setItem(DEVICE_ID_KEY, saved);
    return saved;
  } catch {
    return sessionId;
  }
}

/**
 * Start counting as a new device. Call when draw rows leave this device: its next count for the same
 * photo starts at 1, which under the old id would hide behind the larger count on Drive.
 */
export function startNewDrawTally(): void {
  try {
    localStorage.removeItem(DEVICE_ID_KEY);
  } catch {
    sessionId = newDeviceId();
  }
}

type Counts = GestureDrawTally & Pick<GestureDrawRecord, 'byDevice'>;
const NONE: Counts = { sessionCount: 0, totalMs: 0 };

/** Join two counts with `op`, device by device. */
function combine(a: Counts, b: Counts, op: (x: number, y: number) => number): Counts {
  const both = (x: GestureDrawTally = NONE, y: GestureDrawTally = NONE): GestureDrawTally => ({
    sessionCount: op(x.sessionCount, y.sessionCount),
    totalMs: op(x.totalMs, y.totalMs),
  });
  const total = both(unclaimed(a), unclaimed(b));
  const byDevice: Record<string, GestureDrawTally> = {};
  for (const id of new Set([...Object.keys(a.byDevice ?? {}), ...Object.keys(b.byDevice ?? {})])) {
    byDevice[id] = both(a.byDevice?.[id], b.byDevice?.[id]);
    total.sessionCount += byDevice[id].sessionCount;
    total.totalMs += byDevice[id].totalMs;
  }
  return Object.keys(byDevice).length > 0 ? { ...total, byDevice } : total;
}

function unclaimed({ sessionCount, totalMs, byDevice = {} }: Counts): GestureDrawTally {
  const claimed = Object.values(byDevice);
  return {
    sessionCount: Math.max(0, claimed.reduce((left, d) => left - d.sessionCount, sessionCount)),
    totalMs: Math.max(0, claimed.reduce((left, d) => left - d.totalMs, totalMs)),
  };
}

/** Two copies of one photo's counts. */
export const mergeDrawCounts = (a: Counts, b: Counts): Counts => combine(a, b, Math.max);

/** Two photos that turned out to be the same one. */
export const addDrawCounts = (a: Counts, b: Counts): Counts => combine(a, b, (x, y) => x + y);

/** One more draw, on this device. */
export function countDraw(before: Counts | undefined, durationMs: number): Counts {
  const draw = { sessionCount: 1, totalMs: durationMs };
  return addDrawCounts(before ?? NONE, { ...draw, byDevice: { [deviceId()]: draw } });
}
