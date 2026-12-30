import { vi } from 'vitest';
import { createSeededRandom } from '../../test/deterministicRandom';
import type { CutConnection, ServedInMemoryDrive } from './inMemoryDriveFake';

/**
 * Short histories of two devices that share one library on Drive, played through an app's real sync.
 *
 * A history is a few steps: a person adds, edits, deletes or undoes on one device; a device saves or
 * syncs. While it does, just before one of its Drive requests, someone may change a row, the other
 * device may save, or the connection may drop. Then both devices sync until they should be done, and
 * `playHistory` returns every rule that did not hold:
 *
 * - a row someone added is on both devices and on Drive;
 * - the shared row holds the newest change to it, or the answer given when the app asked;
 * - the app asks only about a row that both devices changed;
 * - no save or sync ends in an error while the connection holds;
 * - once everything agrees, more syncs write nothing.
 */

export type DeviceName = 'A' | 'B';
type RowChange = 'add' | 'edit' | 'delete';

/** What can happen just before one Drive request of a save or sync. */
export type Interruption =
  | { by: 'this device'; change: RowChange }
  | { by: 'other device'; change: RowChange; then: 'save' | 'sync' }
  | { connectionCut: CutConnection };

export type HistoryStep = {
  device: DeviceName;
  /** `save` is the small push after an edit, `sync` the full sync. */
  action: RowChange | 'undo' | 'save' | 'sync';
  /** `request` counts from 0. */
  during?: { request: number; happens: Interruption };
};

export type DeviceHistory = {
  /** True when each device saves right after every change, as it does while online. */
  online: boolean;
  steps: HistoryStep[];
};

export type SyncReport = {
  /** Rows the app asked about, because it saw a change to them on both sides. */
  asked: string[];
  /** When the question was last answered. A small save may leave it for the next full sync. */
  answeredAt?: number;
  error?: string;
};

/** One device with the app's real code behind it. A row is an id and the text a person would see. */
export interface SyncTestDevice {
  rows(): Promise<Map<string, string>>;
  /** Add the row, or change its text. */
  put(id: string, text: string): Promise<void>;
  remove(id: string): Promise<void>;
  /** Undo this device's last edit or delete. */
  undo(): Promise<void>;
  save(): Promise<SyncReport>;
  /** When the app asks which side to keep, the answer is "this device". */
  sync(): Promise<SyncReport>;
}

/** Two devices that have both synced once, so each holds `SHARED_ROW` as it is on Drive. */
export interface TwoDeviceWorld {
  drive: ServedInMemoryDrive;
  devices: Record<DeviceName, SyncTestDevice>;
  rowsOnDrive(): Map<string, string>;
}

export const SHARED_ROW = { id: 'shared', text: 'start' };
const HISTORY_START = Date.parse('2026-01-01T00:00:00.000Z');
const MINUTE = 60_000;
const SECOND = 1000;

const otherDevice = (device: DeviceName): DeviceName => (device === 'A' ? 'B' : 'A');
const asText = (rows: Map<string, string>) => JSON.stringify([...rows].sort());

export async function playHistory(
  openWorld: () => Promise<TwoDeviceWorld>,
  history: DeviceHistory,
): Promise<string[]> {
  let now = HISTORY_START;
  const wait = (ms: number) => vi.setSystemTime((now += ms));
  wait(0);
  const { drive, devices, rowsOnDrive } = await openWorld();
  const writes = () => drive.requests.filter((r) => r.method === 'PATCH' && r.status === 200).length;

  const broken = new Set<string>();
  const added: string[] = [];
  let wanted: string | undefined = SHARED_ROW.text;
  const textBeforeChange: Partial<Record<DeviceName, string>> = {};
  /** When each device last changed the shared row, when that reached Drive, and when it last caught up. */
  const changedAt = { A: 0, B: 0 };
  const onDriveAt = { A: 0, B: 0 };
  const inStepAt = { A: now, B: now };

  async function act(device: DeviceName, action: RowChange | 'undo'): Promise<boolean> {
    const { id } = SHARED_ROW;
    const text = `${device} ${(now - HISTORY_START) / SECOND}s`;
    if (action === 'add') {
      added.push(text);
      await devices[device].put(text, text);
      return true;
    }
    if (action === 'undo') {
      if (textBeforeChange[device] === undefined) return false;
      wanted = textBeforeChange[device];
      delete textBeforeChange[device];
      await devices[device].undo();
    } else {
      const current = (await devices[device].rows()).get(id);
      if (current === undefined) return false;
      textBeforeChange[device] = current;
      wanted = action === 'edit' ? text : undefined;
      if (action === 'edit') await devices[device].put(id, text);
      else await devices[device].remove(id);
    }
    changedAt[device] = now;
    return true;
  }

  const noteOnDrive = (device: DeviceName) => {
    if (changedAt[device] > onDriveAt[device]) onDriveAt[device] = now;
  };

  async function run(device: DeviceName, action: 'save' | 'sync', mayFail = false): Promise<void> {
    const startedAt = now;
    const writesBefore = writes();
    const { asked, answeredAt, error } = await devices[device][action]();
    if (error && !mayFail) broken.add(`a save or sync ended in an error: ${error}`);
    if (asked.length > 0) {
      const bothChanged =
        changedAt[device] >= inStepAt[device] && onDriveAt[otherDevice(device)] >= inStepAt[device];
      if (!bothChanged || asked.some((id) => id !== SHARED_ROW.id)) {
        broken.add('the app asked about a row that only one device had changed');
      }
      if (answeredAt !== undefined) {
        // An answer is a change to the row, made when it was given. A later change beats it.
        if (answeredAt >= Math.max(changedAt.A, changedAt.B)) {
          wanted = (await devices[device].rows()).get(SHARED_ROW.id);
        }
        changedAt[device] = Math.max(changedAt[device], answeredAt);
      }
    }
    const landed = error ? writes() > writesBefore : asked.length === 0 || answeredAt !== undefined;
    if (landed) noteOnDrive(device);
    if (landed && !error) inStepAt[device] = startedAt;
  }

  /** The other device saves on a connection of its own. */
  async function interrupt(device: DeviceName, happens: Interruption): Promise<void> {
    if ('connectionCut' in happens) {
      drive.cutConnection(happens.connectionCut);
      return;
    }
    wait(SECOND);
    const who = happens.by === 'this device' ? device : otherDevice(device);
    await act(who, happens.change);
    if (happens.by === 'other device') await run(who, happens.then);
    wait(SECOND);
  }

  for (const { device, action, during } of history.steps) {
    wait(MINUTE);
    if (action !== 'save' && action !== 'sync') {
      const changed = await act(device, action);
      if (changed && history.online) {
        wait(SECOND);
        await run(device, 'save');
      }
      continue;
    }
    const writesBefore = writes();
    if (during) {
      drive.interruptAt(during.request, async () => {
        // What this device has written is there for the other one to see, though its sync is still running.
        if (writes() > writesBefore) noteOnDrive(device);
        await interrupt(device, during.happens);
      });
    }
    await run(device, action, during && 'connectionCut' in during.happens);
    drive.clearInterruption();
    drive.reconnect();
  }

  const syncBoth = async () => {
    for (const device of ['A', 'B'] as const) {
      wait(MINUTE);
      await run(device, 'sync');
    }
  };
  function check(place: string, rows: Map<string, string>): void {
    for (const id of added) if (rows.get(id) !== id) broken.add(`an added row is missing on ${place}`);
    const got = rows.get(SHARED_ROW.id);
    if (got === wanted) return;
    if (wanted === undefined) broken.add(`the deleted row is back on ${place}`);
    else broken.add(got === undefined ? `the shared row is gone on ${place}` : `the newest change is lost on ${place}`);
  }
  // One sync each is enough for Drive to have everything. The device that went first needs another.
  await syncBoth();
  check('Drive', rowsOnDrive());
  await syncBoth();
  const places = { Drive: rowsOnDrive(), A: await devices.A.rows(), B: await devices.B.rows() };
  for (const [place, rows] of Object.entries(places)) check(place, rows);
  if (asText(places.A) !== asText(places.Drive) || asText(places.B) !== asText(places.Drive)) {
    broken.add('the devices and Drive never agree');
  }

  const before = writes();
  await syncBoth();
  if (writes() !== before) broken.add('two quiet devices keep writing to Drive');
  return [...broken];
}

const CHANGES: readonly RowChange[] = ['add', 'edit', 'delete'];
const INTERRUPTIONS: readonly Interruption[] = [
  ...CHANGES.map((change) => ({ by: 'this device' as const, change })),
  ...CHANGES.map((change) => ({ by: 'other device' as const, change, then: 'save' as const })),
  ...CHANGES.map((change) => ({ by: 'other device' as const, change, then: 'sync' as const })),
  { connectionCut: 'now' },
  { connectionCut: 'once the next request has landed' },
];
/** A full sync that merges and writes makes six requests. */
const REQUESTS_PER_SYNC = 6;

export function randomHistory(seed: number, length: number): DeviceHistory {
  const random = createSeededRandom(seed);
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const steps = Array.from({ length }, (): HistoryStep => {
    const device = pick(['A', 'B'] as const);
    const action = pick(['add', 'edit', 'edit', 'delete', 'undo', 'save', 'save', 'sync', 'sync'] as const);
    if ((action !== 'save' && action !== 'sync') || random() < 0.5) return { device, action };
    return {
      device,
      action,
      during: { request: Math.floor(random() * REQUESTS_PER_SYNC), happens: pick(INTERRUPTIONS) },
    };
  });
  return { online: random() < 0.5, steps };
}

/** Every history of two steps and then a save or sync that something lands in the middle of. */
export function* shortHistories(): Generator<DeviceHistory> {
  const actions = ['add', 'edit', 'delete', 'save', 'sync'] as const;
  const devices = ['A', 'B'] as const;
  for (const first of actions)
    for (const secondDevice of devices)
      for (const second of actions)
        for (const lastDevice of devices)
          for (const last of ['save', 'sync'] as const)
            for (const happens of INTERRUPTIONS)
              for (let request = 0; request < REQUESTS_PER_SYNC; request++)
                yield {
                  online: false,
                  steps: [
                    { device: 'A', action: first },
                    { device: secondDevice, action: second },
                    { device: lastDevice, action: last, during: { request, happens } },
                  ],
                };
}

/** Drop steps and interruptions for as long as the history still fails. */
export async function shrinkHistory(
  history: DeviceHistory,
  stillFails: (history: DeviceHistory) => Promise<boolean>,
): Promise<DeviceHistory> {
  const shorter = (h: DeviceHistory): DeviceHistory[] => [
    ...h.steps.map((_, i) => ({ ...h, steps: h.steps.filter((_step, j) => j !== i) })),
    ...h.steps.flatMap((step, i) =>
      step.during
        ? [{ ...h, steps: h.steps.map((s, j) => (j === i ? { device: s.device, action: s.action } : s)) }]
        : [],
    ),
  ];
  let shortest = history;
  for (;;) {
    let next: DeviceHistory | undefined;
    for (const candidate of shorter(shortest)) {
      if (await stillFails(candidate)) {
        next = candidate;
        break;
      }
    }
    if (!next) return shortest;
    shortest = next;
  }
}

function describeInterruption(device: DeviceName, happens: Interruption): string {
  if ('connectionCut' in happens) return `no connection from ${happens.connectionCut}`;
  if (happens.by === 'this device') return `${device} ${happens.change}`;
  return `${otherDevice(device)} ${happens.change} and ${happens.then}`;
}

export function describeHistory({ online, steps }: DeviceHistory): string {
  const lines = steps.map(({ device, action, during }) =>
    during
      ? `${device} ${action}, and just before its request ${during.request + 1}: ${describeInterruption(device, during.happens)}`
      : `${device} ${action}`,
  );
  return [`  (${online ? 'each change is saved at once' : 'changes wait for a save'})`, ...lines.map((l) => `  ${l}`)].join('\n');
}
