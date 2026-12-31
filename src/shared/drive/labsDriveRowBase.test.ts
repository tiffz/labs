// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { createLabsDriveRowBase } from './labsDriveRowBase';

type Song = { id: string; updatedAt: number } & Record<string, unknown>;
type File = { songs: Song[]; syncMark?: unknown };

/** One Drive file. `modifiedTime` is a counter, as Drive's clock is not the devices'. */
function fakeDrive(songs: Song[]) {
  return { json: JSON.stringify({ songs }), version: 1 };
}
type FakeDrive = ReturnType<typeof fakeDrive>;
const timeOf = (drive: FakeDrive) => new Date(drive.version * 1000).toISOString();

/** A device whose app keeps its own copy of every field, like the merges this module protects. */
function device(name: string, drive: FakeDrive, fieldCount = 0) {
  let syncedAt: string | undefined;
  const base = createLabsDriveRowBase({
    appFolderName: name,
    lists: ['songs'],
    fieldCount,
    deviceFields: ['fileId'],
    lastSyncedAt: () => syncedAt,
  });
  let songs: Song[] = [];
  let clashes: string[] = [];
  const row = (id: string) => songs.find((song) => song.id === id)!;
  return {
    row,
    clashes: () => clashes,
    edit: (id: string, change: Record<string, unknown>, updatedAt = 1) => {
      songs = songs.map((song) => (song.id === id ? { ...song, ...change, updatedAt } : song));
    },
    /** `oldTab`: a tab with an old build shares this library. `dies`: the tab closes halfway. */
    pull: async (opts?: { oldTab?: boolean; dies?: boolean }) => {
      const { local, remote } = base.settle({
        json: drive.json,
        modifiedTime: timeOf(drive),
        local: { songs },
        saved: { songs },
        remote: JSON.parse(drive.json) as File,
      });
      clashes = [];
      const mine = new Map(local.songs.map((song) => [song.id, song]));
      const merged = remote.songs.map((theirs) => {
        const merged = { ...theirs, ...mine.get(theirs.id) };
        for (const key of Object.keys(theirs)) {
          if (key !== 'updatedAt' && mine.has(theirs.id) && merged[key] !== theirs[key]) clashes.push(key);
        }
        return merged;
      });
      const write = async () => {
        songs = merged;
      };
      if (opts?.oldTab) await write();
      else await base.whileMerging(write);
      if (opts?.dies) return;
      if (!opts?.oldTab) base.pulled(drive.json, timeOf(drive), { songs });
      syncedAt = timeOf(drive);
    },
    push: (opts?: { answerLost?: boolean }) => {
      drive.json = base.beforeWrite(JSON.stringify({ songs }));
      drive.version += 1;
      if (opts?.answerLost) return;
      syncedAt = timeOf(drive);
      base.written(syncedAt);
    },
    /** A build from before this module: no list of ancestors in the file. */
    pushFromOldBuild: () => {
      drive.json = JSON.stringify({ songs });
      drive.version += 1;
    },
  };
}

const start: Song[] = [
  { id: '1', tempo: 80, title: 'One', updatedAt: 1 },
  { id: '2', tempo: 80, title: 'Two', updatedAt: 1 },
];

describe('labsDriveRowBase', () => {
  let drive: FakeDrive;
  beforeEach(() => {
    localStorage.clear();
    drive = fakeDrive(start);
  });

  async function twoDevices() {
    const a = device('A', drive);
    const b = device('B', drive);
    await a.pull();
    await b.pull();
    return { a, b };
  }

  it('does not send an old tempo back when this device edited another song', async () => {
    const { a, b } = await twoDevices();
    a.edit('1', { tempo: 90 });
    a.push();
    b.edit('2', { tempo: 70 });
    await b.pull();
    expect(b.clashes()).toEqual([]);
    b.push();
    await a.pull();
    for (const d of [a, b]) {
      expect(d.row('1').tempo).toBe(90);
      expect(d.row('2').tempo).toBe(70);
    }
  });

  it('keeps both edits of one song when they touch different fields, whatever the clocks say', async () => {
    const { a, b } = await twoDevices();
    a.edit('1', { tempo: 90 }, 900);
    b.edit('1', { title: 'Renamed' }, 5);
    a.push();
    await b.pull();
    expect(b.clashes()).toEqual([]);
    expect(b.row('1')).toMatchObject({ tempo: 90, title: 'Renamed' });
  });

  it('leaves a field both devices changed to the merge', async () => {
    const { a, b } = await twoDevices();
    a.edit('1', { tempo: 90 });
    b.edit('1', { tempo: 60 });
    a.push();
    await b.pull();
    expect(b.clashes()).toEqual(['tempo']);
  });

  it('takes a field the other device cleared, and a value set back to an older one', async () => {
    const { a, b } = await twoDevices();
    a.edit('1', { tempo: undefined });
    a.push();
    await b.pull();
    expect(b.row('1').tempo).toBeUndefined();
    b.edit('1', { tempo: 90 });
    b.push();
    await a.pull();
    a.edit('1', { tempo: 80 });
    a.push();
    await b.pull();
    expect(b.row('1').tempo).toBe(80);
  });

  it('keeps a field that a build which does not know it dropped', async () => {
    const a = device('A', drive, 5);
    const b = device('B', drive, 4);
    await a.pull();
    a.edit('1', { newField: 'x' });
    a.push();
    await b.pull();
    b.edit('1', { newField: undefined, title: 'Renamed' });
    b.push();
    await a.pull();
    expect(a.row('1')).toMatchObject({ newField: 'x', title: 'Renamed' });
  });

  it('keeps a field that a third device never saw, after an older build dropped it', async () => {
    const a = device('A', drive, 5);
    const old = device('Old', drive, 4);
    const c = device('C', drive, 5);
    await a.pull();
    a.push();
    await c.pull();
    a.edit('1', { newField: 'x' });
    a.push();
    await old.pull();
    old.edit('1', { newField: undefined, title: 'Renamed' });
    old.push();
    await c.pull();
    c.edit('1', { title: 'Again' });
    c.push();
    await a.pull();
    expect(a.row('1')).toMatchObject({ newField: 'x', title: 'Again' });
  });

  it('leaves a field tied to files on this device to the merge, also when only Drive changed it', async () => {
    const { a, b } = await twoDevices();
    a.edit('1', { fileId: 'one' });
    a.push();
    await b.pull();
    a.edit('1', { fileId: 'two' });
    a.push();
    await b.pull();
    expect(b.clashes()).toEqual(['fileId']);
  });

  it('does not let a sure value replace one that may be an edit from before the base', async () => {
    const { a } = await twoDevices();
    const c = device('C', drive);
    await c.pull();
    localStorage.removeItem('labs_drive_row_base_v1_C');
    c.edit('1', { tempo: 60 }, 5);
    await c.pull();
    a.edit('1', { tempo: 90 }, 6);
    a.push();
    await c.pull();
    expect(c.clashes()).toEqual(['tempo']);
  });

  // The first takes in the other device's value without the base; that value is no edit made here.
  it.each([
    ['a tab with an old build pulled it first', { oldTab: true }],
    ['the tab that pulled it died halfway', { dies: true }],
  ])('leaves a value set back on the other device to the merge when %s', async (_why, how) => {
    const { a, b } = await twoDevices();
    a.edit('1', { tempo: 90 });
    a.push();
    // The app's merge would keep B's own tempo, so take Drive's as a merge by clock does.
    b.edit('1', { tempo: 90 });
    await b.pull(how);
    a.edit('1', { tempo: 80 });
    a.push();
    await b.pull();
    expect(b.clashes()).toEqual(['tempo']);
  });

  it('steps aside after an old build saved, then works again', async () => {
    const { a, b } = await twoDevices();
    a.edit('1', { tempo: 90 });
    a.push();
    const old = device('Old', drive);
    await old.pull();
    old.pushFromOldBuild();
    await b.pull();
    expect(b.clashes()).toEqual(['tempo']);
    b.edit('1', { tempo: 90 });
    b.push();
    await a.pull();
    a.edit('1', { tempo: 100 });
    a.push();
    await b.pull();
    expect(b.row('1').tempo).toBe(100);
  });

  it('does not take a save that overwrote ours without merging it', async () => {
    const { a, b } = await twoDevices();
    a.edit('1', { tempo: 90 });
    b.edit('2', { tempo: 70 });
    a.push();
    b.push(); // Both had checked Drive before either wrote.
    await a.pull();
    expect(a.row('1').tempo).toBe(90);
    a.push();
    await b.pull();
    expect(b.row('1').tempo).toBe(90);
  });

  it('knows its own save when the answer never arrived', async () => {
    const { a } = await twoDevices();
    a.edit('1', { tempo: 90 });
    a.push({ answerLost: true });
    a.edit('1', { tempo: 95 });
    await a.pull();
    expect(a.clashes()).toEqual([]);
    expect(a.row('1').tempo).toBe(95);
  });

  it('still knows the older base when a save never arrived at all', async () => {
    const { a, b } = await twoDevices();
    b.edit('2', { tempo: 70 });
    b.push();
    const { json, version } = drive;
    a.edit('1', { tempo: 90 });
    a.push({ answerLost: true });
    Object.assign(drive, { json, version });
    await a.pull();
    expect(a.clashes()).toEqual([]);
    expect(a.row('1').tempo).toBe(90);
    expect(a.row('2').tempo).toBe(70);
  });

  it('keeps no base when storage is full, so nothing old can pass for untouched', async () => {
    const { a, b } = await twoDevices();
    b.edit('1', { tempo: 90 });
    b.push();
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('full');
    };
    try {
      await a.pull();
    } finally {
      Storage.prototype.setItem = real;
    }
    expect(localStorage.getItem('labs_drive_row_base_v1_A')).toBeNull();
  });
});
