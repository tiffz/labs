// @vitest-environment node -- jsdom Blobs do not survive the fake database
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { stanzaDb, type StanzaSong, type StanzaStemTrack } from '../db/stanzaDb';

/**
 * A Drive transfer takes seconds and the song stays editable. Each case edits (or deletes) the song
 * while bytes are in flight, and checks the transfer neither undoes the edit nor revives the song.
 */
let duringTransfer: () => Promise<unknown> = async () => {};

vi.mock('../utils/probeFileAudioDuration', () => ({ probeFileAudioDurationSeconds: async () => 12 }));
vi.mock('./loadDriveSourceForStanza', () => ({
  loadDriveFileAsStanzaLocalBlob: async ({ fileId }: { fileId: string }) => {
    await duringTransfer();
    return { blob: new Blob(['audio'], { type: 'audio/mpeg' }), title: 'Drive name', driveSourceFileId: fileId };
  },
}));
vi.mock('../../shared/drive/driveFetch', () => ({
  driveListFiles: async () => ({ files: [{ id: 'folder' }] }),
  driveCreateFolder: async () => ({ id: 'folder' }),
  driveTrashFile: async () => {},
  driveGetFileMetadata: async () => ({ id: 'uploaded', mimeType: 'audio/mpeg', size: '5' }),
  driveGetMediaArrayBuffer: async () => {
    await duringTransfer();
    return new TextEncoder().encode('audio').buffer;
  },
  driveUploadFileResumable: async () => {
    await duringTransfer();
    return { id: 'uploaded' };
  },
}));

const { hydrateStanzaDriveSongMedia } = await import('./stanzaDriveMediaHydration');
const { hydrateStanzaSongMainMedia, syncStanzaLibraryMainMediaToDrive } = await import('./stanzaDriveMainMediaSync');
const { hydrateStanzaSongStems, syncStanzaLibraryStemsToDrive } = await import('./stanzaDriveStemSync');

const audio = () => new Blob(['audio'], { type: 'audio/mpeg' });
const layer = (patch: Partial<StanzaStemTrack>) =>
  ({ id: 'bass', label: 'Bass', gain: 1, muted: false, ...patch }) as StanzaStemTrack;

async function seed(patch: Partial<StanzaSong>): Promise<StanzaSong> {
  const row = { id: 's', ytId: null, title: 'Song', markers: [], stats: {}, updatedAt: 1, ...patch } as StanzaSong;
  await stanzaDb.songs.put(row);
  return row;
}
const song = () => stanzaDb.songs.get('s');
const marker = { id: 'm', time: 3, label: 'Chorus' };
const addSection = () => stanzaDb.songs.update('s', { markers: [marker], title: 'Renamed', updatedAt: 2 });

const downloads: [string, (row: StanzaSong) => Promise<unknown>][] = [
  ['opening a Drive song', (row) => hydrateStanzaDriveSongMedia({ row })],
  ['a Drive pull', (row) => hydrateStanzaSongMainMedia({ accessToken: 't', row })],
];

describe('Drive transfers keep edits made while they run', () => {
  beforeEach(async () => {
    duringTransfer = async () => {};
    await stanzaDb.songs.clear();
  });

  it.each(downloads)('%s: keeps a new section and name', async (_name, download) => {
    const row = await seed({ driveSourceFileId: 'file' });
    duringTransfer = addSection;
    await download(row);
    expect(await song()).toMatchObject({ markers: [marker], title: 'Renamed', updatedAt: 2 });
    expect((await song())?.localAudioBlob).toBeDefined();
  });

  it.each(downloads)('%s: does not bring back a deleted song', async (_name, download) => {
    const row = await seed({ driveSourceFileId: 'file' });
    duringTransfer = () => stanzaDb.songs.delete('s');
    await download(row);
    expect(await song()).toBeUndefined();
  });

  it.each(downloads)('%s: ignores the download when the song now uses another file', async (_name, download) => {
    const row = await seed({ driveSourceFileId: 'file' });
    duringTransfer = () => stanzaDb.songs.update('s', { driveSourceFileId: 'other' });
    await download(row);
    expect(await song()).toMatchObject({ driveSourceFileId: 'other' });
    expect((await song())?.localAudioBlob).toBeUndefined();
  });

  it('backing up the recording keeps a new section', async () => {
    await seed({ localAudioBlob: audio() });
    duringTransfer = addSection;
    await syncStanzaLibraryMainMediaToDrive('t', 'app');
    expect(await song()).toMatchObject({ markers: [marker], driveSourceFileId: 'uploaded' });
  });

  it('downloading layers keeps sections and layer levels', async () => {
    const row = await seed({ stems: [layer({ driveFileId: 'bass-file' })] });
    duringTransfer = () =>
      stanzaDb.songs.update('s', { markers: [marker], stems: [layer({ driveFileId: 'bass-file', gain: 0.2 })] });
    await hydrateStanzaSongStems({ accessToken: 't', row });
    const saved = await song();
    expect(saved?.markers).toEqual([marker]);
    expect(saved?.stems?.[0]).toMatchObject({ gain: 0.2 });
    expect(saved?.stems?.[0]?.localBlob).toBeDefined();
  });

  it('backing up layers keeps a mute and a layer added meanwhile', async () => {
    await seed({ stems: [layer({ localBlob: audio() })] });
    duringTransfer = () =>
      stanzaDb.songs.update('s', {
        stems: [layer({ localBlob: audio(), muted: true }), layer({ id: 'keys', label: 'Keys', localBlob: audio() })],
      });
    await syncStanzaLibraryStemsToDrive('t', 'app');
    expect((await song())?.stems?.map((s) => [s.id, s.muted, s.driveFileId])).toEqual([
      ['bass', true, 'uploaded'],
      ['keys', false, undefined],
    ]);
  });
});
