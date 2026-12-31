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
  const base = createLabsDriveRowBase({ appFolderName: name, lists: ['songs'], fieldCount });
  let songs: Song[] = [];
  let clashes: string[] = [];
  const row = (id: string) => songs.find((song) => song.id === id)!;
  return {
    row,
    clashes: () => clashes,
    edit: (id: string, change: Record<string, unknown>, updatedAt = 1) => {
      songs = songs.map((song) => (song.id === id ? { ...song, ...change, updatedAt } : song));
    },
    pull: () => {
      const { local, remote } = base.settle({
        json: drive.json,
        modifiedTime: timeOf(drive),
        local: { songs },
        saved: { songs },
        remote: JSON.parse(drive.json) as File,
      });
      clashes = [];
      const mine = new Map(local.songs.map((song) => [song.id, song]));
      songs = remote.songs.map((theirs) => {
        const merged = { ...theirs, ...mine.get(theirs.id) };
        for (const key of Object.keys(theirs)) {
          if (key !== 'updatedAt' && mine.has(theirs.id) && merged[key] !== theirs[key]) clashes.push(key);
        }
        return merged;
      });
      base.pulled(drive.json, timeOf(drive), { songs });
    },
    push: (opts?: { answerLost?: boolean }) => {
      drive.json = base.beforeWrite(JSON.stringify({ songs }));
      drive.version += 1;
      if (!opts?.answerLost) base.written();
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

  function twoDevices() {
    const a = device('A', drive);
    const b = device('B', drive);
    a.pull();
    b.pull();
    return { a, b };
  }

  it('does not send an old tempo back when this device edited another song', () => {
    const { a, b } = twoDevices();
    a.edit('1', { tempo: 90 });
    a.push();
    b.edit('2', { tempo: 70 });
    b.pull();
    expect(b.clashes()).toEqual([]);
    b.push();
    a.pull();
    for (const d of [a, b]) {
      expect(d.row('1').tempo).toBe(90);
      expect(d.row('2').tempo).toBe(70);
    }
  });

  it('keeps both edits of one song when they touch different fields, whatever the clocks say', () => {
    const { a, b } = twoDevices();
    a.edit('1', { tempo: 90 }, 900);
    b.edit('1', { title: 'Renamed' }, 5);
    a.push();
    b.pull();
    expect(b.clashes()).toEqual([]);
    expect(b.row('1')).toMatchObject({ tempo: 90, title: 'Renamed' });
  });

  it('leaves a field both devices changed to the merge', () => {
    const { a, b } = twoDevices();
    a.edit('1', { tempo: 90 });
    b.edit('1', { tempo: 60 });
    a.push();
    b.pull();
    expect(b.clashes()).toEqual(['tempo']);
  });

  it('takes a field the other device cleared, and a value set back to an older one', () => {
    const { a, b } = twoDevices();
    a.edit('1', { tempo: undefined });
    a.push();
    b.pull();
    expect(b.row('1').tempo).toBeUndefined();
    b.edit('1', { tempo: 90 });
    b.push();
    a.pull();
    a.edit('1', { tempo: 80 });
    a.push();
    b.pull();
    expect(b.row('1').tempo).toBe(80);
  });

  it('keeps a field that a build which does not know it dropped', () => {
    const a = device('A', drive, 5);
    const b = device('B', drive, 4);
    a.pull();
    a.edit('1', { newField: 'x' });
    a.push();
    b.pull();
    b.edit('1', { newField: undefined, title: 'Renamed' });
    b.push();
    a.pull();
    expect(a.row('1')).toMatchObject({ newField: 'x', title: 'Renamed' });
  });

  it('steps aside after an old build saved, then works again', () => {
    const { a, b } = twoDevices();
    a.edit('1', { tempo: 90 });
    a.push();
    const old = device('Old', drive);
    old.pull();
    old.pushFromOldBuild();
    b.pull();
    expect(b.clashes()).toEqual(['tempo']);
    b.edit('1', { tempo: 90 });
    b.push();
    a.pull();
    a.edit('1', { tempo: 100 });
    a.push();
    b.pull();
    expect(b.row('1').tempo).toBe(100);
  });

  it('does not take a save that overwrote ours without merging it', () => {
    const { a, b } = twoDevices();
    a.edit('1', { tempo: 90 });
    b.edit('2', { tempo: 70 });
    a.push();
    b.push(); // Both had checked Drive before either wrote.
    a.pull();
    expect(a.row('1').tempo).toBe(90);
    a.push();
    b.pull();
    expect(b.row('1').tempo).toBe(90);
  });

  it('knows its own save when the answer never arrived', () => {
    const { a } = twoDevices();
    a.edit('1', { tempo: 90 });
    a.push({ answerLost: true });
    a.edit('1', { tempo: 95 });
    a.pull();
    expect(a.clashes()).toEqual([]);
    expect(a.row('1').tempo).toBe(95);
  });

  it('still knows the older base when a save never arrived at all', () => {
    const { a, b } = twoDevices();
    b.edit('2', { tempo: 70 });
    b.push();
    const { json, version } = drive;
    a.edit('1', { tempo: 90 });
    a.push({ answerLost: true });
    Object.assign(drive, { json, version });
    a.pull();
    expect(a.clashes()).toEqual([]);
    expect(a.row('1').tempo).toBe(90);
    expect(a.row('2').tempo).toBe(70);
  });

  it('keeps no base when storage is full, so nothing old can pass for untouched', () => {
    const { a, b } = twoDevices();
    b.edit('1', { tempo: 90 });
    b.push();
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('full');
    };
    try {
      a.pull();
    } finally {
      Storage.prototype.setItem = real;
    }
    expect(localStorage.getItem('labs_drive_row_base_v1_A')).toBeNull();
  });
});
