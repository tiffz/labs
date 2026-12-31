// @vitest-environment jsdom
/**
 * When the app syncs by itself, what it asks, and what the account menu says about the backup. The
 * provider, the menu, both dialogs, the sync and the database are real, Drive is in memory.
 */
import 'fake-indexeddb/auto';
import Dialog from '@mui/material/Dialog';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { formatDriveRequestFailure } from '../../shared/drive/driveFetchErrors';
import {
  LIBRARY_FILE_ID,
  openEncoreTab,
  openTestDrive,
  testPerformance,
  testSong,
  TOKEN,
  type EncoreTab,
} from '../drive/test/encoreSyncTab';
import type { EncoreSyncContextValue } from './encoreSyncContextStore';

interface SignIn {
  googleAccessToken: string | null;
  googleEmail: string;
}
const SIGNED_IN: SignIn = { googleAccessToken: TOKEN, googleEmail: 'one@example.com' };

const mocks = vi.hoisted(() => ({ pushOriginals: vi.fn(async () => {}), pullOriginals: vi.fn(async () => {}), auth: {} }));

vi.mock('./EncoreAuthContext', () => ({ useEncoreAuth: () => mocks.auth }));
vi.mock('./EncoreLibraryContext', () => ({
  useEncoreLibraryReady: () => true,
  useEncoreLibraryExtras: () => ({ effectiveDisplayName: null }),
}));
vi.mock('./useEncoreActions', () => ({ useEncoreActions: () => ({}) }));
vi.mock('../originals/drive/originalsSharded', () => ({
  pushOriginalsDirtyShards: mocks.pushOriginals,
  pullChangedOriginalsShards: mocks.pullOriginals,
}));

const MINUTE = 60_000;
let tab: EncoreTab;
let phone: EncoreTab;
let drive: ReturnType<typeof openTestDrive>;
let sync: EncoreSyncContextValue;
/** Open the app, or show it again after `mocks.auth` has changed. */
let showApp: () => void;

const titlesOnDrive = () => drive.readLibrary().songs.map((s) => s.title).sort();
const titlesHere = async () => (await tab.encoreDb.songs.toArray()).map((s) => s.title).sort();
const aSecondPasses = () => vi.setSystemTime(Date.now() + 1_000);
async function editOnPhone(id: string, title: string): Promise<void> {
  await phone.syncRepertoire(TOKEN);
  aSecondPasses();
  await phone.editSong(id, { title });
  await phone.syncRepertoire(TOKEN);
  aSecondPasses();
}
const signIn = (as: SignIn) => {
  mocks.auth = as;
  showApp();
};
/** Wait until the app has nothing more to do. */
const isAtRest = () => act(() => sync.retryDriveSync());
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  phone = await openEncoreTab();
  tab = await openEncoreTab();
  const { EncoreBlockingJobProvider } = await import('./EncoreBlockingJobContext');
  const { EncoreSyncProvider } = await import('./EncoreSyncContext');
  const { useEncoreSync } = await import('./useEncoreSync');
  const { EncoreAccountMenu } = await import('../components/EncoreAccountMenu');
  const { SyncAskDialog } = await import('../components/SyncAskDialog');
  const { SyncConflictReviewDialog } = await import('../components/SyncConflictReviewDialog');
  function Shell() {
    sync = useEncoreSync();
    const { syncState, syncMessage, questions, ask, isAsking, decideLater } = sync;
    return (
      <>
        <EncoreAccountMenu syncState={syncState} syncMessage={syncMessage} />
        <SyncConflictReviewDialog
          open={isAsking && !ask}
          questions={questions}
          onApply={(answers) => void sync.answerQuestions(answers)}
          onDismiss={decideLater}
        />
        <SyncAskDialog
          open={isAsking && Boolean(ask)}
          ask={ask}
          account={(mocks.auth as SignIn).googleEmail}
          onAgree={sync.agree}
          onDismiss={decideLater}
        />
      </>
    );
  }
  let shown: ReturnType<typeof render> | undefined;
  showApp = () => {
    const app = (
      <EncoreBlockingJobProvider>
        <EncoreSyncProvider>
          <Shell />
        </EncoreSyncProvider>
      </EncoreBlockingJobProvider>
    );
    if (shown?.container.isConnected) shown.rerender(app);
    else shown = render(app);
  };
});

afterAll(() => vi.useRealTimers());

beforeEach(async () => {
  // jsdom has none, and without it the app waits a while before its first sync.
  vi.stubGlobal('requestIdleCallback', (run: () => void) => void setTimeout(run, 0));
  drive = openTestDrive(false);
  await tab.forgetEverything();
  await phone.forgetEverything();
  drive.writeLibrary([testSong('s1', 'Start'), testSong('s2', 'Other')], [testPerformance('s1', 'First show')]);
  mocks.pushOriginals.mockReset();
  mocks.pullOriginals.mockReset();
  mocks.auth = SIGNED_IN;
});

afterEach(async () => {
  // A sync that is still under way would go on in the next story.
  await isAtRest();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Open the app and let its first sync end. */
async function openApp(): Promise<void> {
  showApp();
  await waitFor(() => expect(mocks.pushOriginals).toHaveBeenCalled());
  await isAtRest();
}

/** What the menu says about Google, as one text. */
async function backupWords(): Promise<string> {
  if (!screen.queryByRole('menu')) fireEvent.click(document.getElementById('encore-account-menu-button')!);
  const menu = await screen.findByRole('menu');
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  return menu.textContent ?? '';
}

function showTab(visibilityState: DocumentVisibilityState): void {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visibilityState);
  document.dispatchEvent(new Event('visibilitychange'));
}

/** The short wait before a save never ends here, because a tab that closes runs no more timers. */
async function editAndHideTab(title: string): Promise<void> {
  await tab.editSong('s1', { title });
  await act(async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout').mockReturnValueOnce(-1 as never);
    sync.scheduleBackgroundSync();
    expect(timers).toHaveBeenCalledTimes(1);
    timers.mockRestore();
    // As a browser does: once a tab is hidden, it gets no more animation frames.
    vi.stubGlobal('requestAnimationFrame', () => 0);
    showTab('hidden');
  });
}

/** Hold the time limit of this length. What comes back ends it, once something waits for it. */
function holdTimeLimit(length: number): () => Promise<void> {
  let timeIsUp: (() => void) | undefined;
  const { setTimeout: later } = globalThis;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number) => {
    if (ms !== length) return later(run, ms);
    timeIsUp = run;
    return -1;
  }) as typeof setTimeout);
  return async () => {
    await waitFor(() => expect(timeIsUp).toBeDefined());
    await act(async () => timeIsUp!());
  };
}

describe('the app syncs', () => {
  it('when the tab is hidden right after an edit', async () => {
    await openApp();
    await editAndHideTab('Edited');

    await waitFor(() => expect(titlesOnDrive()).toEqual(['Edited', 'Other']));
  });

  it('after the first pull, and holds an edit back until then', async () => {
    let writesBeforePull = -1;
    drive.interruptAt(1, async () => {
      await tab.addSong(testSong('s3', 'Added while opening'));
      sync.scheduleBackgroundSync();
      window.dispatchEvent(new Event('pagehide'));
      await new Promise((resolve) => setTimeout(resolve, 50));
      writesBeforePull = drive.libraryVersion() - 1;
    });
    showApp();

    await waitFor(() => expect(titlesOnDrive()).toEqual(['Added while opening', 'Other', 'Start']));
    expect(writesBeforePull).toBe(0);
  });

  it.each([
    ['the connection is back', () => window.dispatchEvent(new Event('online'))],
    ['somebody looks at the app again after a minute', () => showTab('visible')],
  ])('when %s: what could not be sent goes, and news comes in', async (_when, happens) => {
    await openApp();
    await editOnPhone('s2', 'From the phone');
    drive.cutConnection('now');
    await editAndHideTab('Written offline');
    await waitFor(() => expect(sync.syncState).toBe('error'));

    drive.reconnect();
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0));
    vi.setSystemTime(Date.now() + 2 * MINUTE);
    mocks.pushOriginals.mockClear();
    mocks.pullOriginals.mockClear();
    act(happens);

    await waitFor(() => expect(titlesOnDrive()).toEqual(['From the phone', 'Written offline']));
    expect(await titlesHere()).toEqual(['From the phone', 'Written offline']);
    await waitFor(() => expect(sync.syncState).toBe('idle'));
    // An original written offline goes too. But an open page of one does not follow what another device saves.
    expect(mocks.pushOriginals).toHaveBeenCalled();
    expect(mocks.pullOriginals).not.toHaveBeenCalled();
  });

  it('originals too when asked to, though a small save waits already', async () => {
    await openApp();
    let goOn: (() => void) | undefined;
    drive.interruptAt(0, () => new Promise((resolve) => (goOn = resolve)));
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(goOn).toBeDefined());
    mocks.pullOriginals.mockClear();
    act(() => {
      sync.scheduleBackgroundSync();
      window.dispatchEvent(new Event('pagehide'));
      void sync.retryDriveSync();
    });
    act(() => goOn!());

    await waitFor(() => expect(mocks.pullOriginals).toHaveBeenCalledOnce());
  });

  it('says why a song that was deleted here is back, also after a small save, and when the originals fail', async () => {
    await openApp();
    await editOnPhone('s1', 'From the phone');
    await tab.deleteLibraryRows({ songIds: ['s1'] });
    mocks.pushOriginals.mockRejectedValueOnce(new Error('No answer'));
    act(() => {
      sync.scheduleBackgroundSync();
      window.dispatchEvent(new Event('pagehide'));
    });

    await waitFor(() => expect(sync.notice?.text).toBe('Kept From the phone: changed on another device.'));
    expect(await titlesHere()).toContain('From the phone');
  });

  it('originals after a merge too', async () => {
    await openApp();
    await editOnPhone('s2', 'From the phone');
    await tab.editSong('s1', { title: 'From the laptop' });
    mocks.pushOriginals.mockClear();
    await act(() => sync.retryDriveSync());

    expect(await titlesHere()).toEqual(['From the laptop', 'From the phone']);
    expect(mocks.pushOriginals).toHaveBeenCalledOnce();
  });

  it('for one account only: what another sign-in left under way writes nothing more', async () => {
    let answer: (() => void) | undefined;
    drive.interruptAt(0, () => new Promise((resolve) => (answer = resolve)));
    signIn({ googleAccessToken: 'token of A', googleEmail: 'a@example.com' });
    await waitFor(() => expect(answer).toBeDefined());

    const senders = vi.spyOn(globalThis, 'fetch');
    signIn({ googleAccessToken: 'token of B', googleEmail: 'b@example.com' });
    await tab.addSong(testSong('b1', 'Song of B'));
    await isAtRest();
    act(() => answer!());
    await isAtRest();

    const tokens = senders.mock.calls.map(([, init]) => (init?.headers as Record<string, string>).Authorization);
    expect(new Set(tokens)).toEqual(new Set(['Bearer token of B']));
    expect(titlesOnDrive()).toContain('Song of B');
  });
});

describe('the account menu', () => {
  it('says "Backed up" on a device that has only read so far', async () => {
    await openApp();

    expect(await backupWords()).toMatch(/Backed up.*Backed up to Encore_App in your Drive\..*Last sync today/);
  });

  it('gives the reason of an error, and does not say "Backed up" next to it', async () => {
    await openApp();
    drive.cutConnection('now');
    await isAtRest();

    const words = await backupWords();
    expect(words).toMatch(/Sync error.*The test cut this connection\./);
    expect(words).not.toContain('Backed up');
    expect(screen.getByRole('button', { name: 'Retry sync' })).toBeTruthy();
  });

  it('says so when an original could not be sent', async () => {
    await openApp();
    await tab.markDirtyRow('original', 'o1');
    expect(await backupWords()).toContain('Not backed up');

    mocks.pushOriginals.mockRejectedValue(new Error('Google refused the original.'));
    await isAtRest();

    const words = await backupWords();
    expect(words).toMatch(/Sync error.*Google refused the original\./);
    expect(words).not.toContain('Backed up');
  });

  it('says "Not backed up" while Drive gives no answer, then why, and later saves go through', async () => {
    await openApp();
    const endTime = holdTimeLimit(30_000);
    drive.interruptAt(0, () => new Promise(() => {}));
    await tab.editSong('s1', { title: 'Edited' });
    act(() => sync.scheduleBackgroundSync());
    expect(await backupWords()).toContain('Not backed up');

    await endTime();
    await waitFor(() => expect(sync.syncState).toBe('error'));
    expect(await backupWords()).toContain('Google Drive did not answer in time.');

    press('Retry sync');
    await waitFor(() => expect(titlesOnDrive()).toEqual(['Edited', 'Other']));
    await waitFor(() => expect(sync.syncState).toBe('idle'));
    expect(await backupWords()).toContain('Backed up to');
  });

  const NO_CONNECTION = 'No connection. Encore will sync when you are back online.';
  const DRIVE_HAS_A_PROBLEM = 'Google Drive has a problem right now. Retry in a moment.';
  it.each([
    ['Chrome', 'Failed to fetch', NO_CONNECTION],
    ['Safari', 'Load failed', NO_CONNECTION],
    ['Firefox', 'NetworkError when attempting to fetch resource.', NO_CONNECTION],
    [
      'Drive',
      formatDriveRequestFailure('GET', '/files/file-1', 401, 'Invalid Credentials'),
      'Your Google session ended. Sign in again.',
    ],
    [
      'Drive',
      formatDriveRequestFailure('PATCH', 'files/file-1/media', 403, "The user's Drive storage quota has been exceeded."),
      'Your Google Drive is full. Free some space there, then retry.',
    ],
    [
      'Drive',
      formatDriveRequestFailure('GET', '/files/file-1', 403, 'The user does not have sufficient permissions.'),
      'Google does not let Encore use your Drive. Sign in again.',
    ],
    ['Drive', formatDriveRequestFailure('GET', '/files/file-1', 403, 'User Rate Limit Exceeded'), DRIVE_HAS_A_PROBLEM],
    ['Drive', formatDriveRequestFailure('GET', '/files/file-1', 429, ''), DRIVE_HAS_A_PROBLEM],
    ['Drive', formatDriveRequestFailure('GET', '/files/file-1', 500, 'Backend Error'), DRIVE_HAS_A_PROBLEM],
  ])('says in plain words why a sync failed, when %s says "%s"', async (_who, error, words) => {
    await openApp();
    mocks.pushOriginals.mockRejectedValueOnce(new Error(error));
    await isAtRest();

    const menu = await backupWords();
    expect(menu).toContain(words);
    expect(menu).not.toContain(error);
  });
});

describe('a sync that does not end well', () => {
  it('is not all that can fail: with no room for the library, the app says what to do', async () => {
    vi.spyOn(tab.encoreDb, 'open').mockRejectedValueOnce(new Error('QuotaExceededError'));
    await openApp();
    await waitFor(() => expect(sync.notice?.text).toBe('Encore cannot open your library. Free some space on this device, then reload.'));
    expect(sync.notice?.stays).toBe(true);
  });

  it.each(['pushOriginals', 'pullOriginals'] as const)('holds no later save back: no answer to %s', async (call) => {
    await openApp();
    const endTime = holdTimeLimit(120_000);
    mocks[call].mockReturnValueOnce(new Promise(() => {}));
    act(() => void sync.retryDriveSync());
    await waitFor(() => expect(sync.syncState).toBe('syncing'));
    await tab.editSong('s1', { title: 'Edited' });
    act(() => sync.scheduleBackgroundSync());

    await endTime();
    await waitFor(() => expect(titlesOnDrive()).toEqual(['Edited', 'Other']));
    await waitFor(() => expect(sync.syncState).toBe('idle'));
  });

  it('holds no later save back: the database fails for a moment', async () => {
    await openApp();
    const writes = vi.spyOn(tab.encoreDb, 'transaction').mockRejectedValue(new Error('The database is gone.'));
    await act(() => sync.retryDriveSync().catch(() => {}));
    expect(sync).toMatchObject({ syncState: 'error', syncMessage: 'The database is gone.' });

    writes.mockRestore();
    await tab.editSong('s1', { title: 'Edited' });
    await isAtRest();
    expect(titlesOnDrive()).toEqual(['Edited', 'Other']);
    expect(sync.syncState).toBe('idle');
  });
});

describe('a title that two devices changed', () => {
  const dialog = () => screen.findByRole('dialog', { name: 'Review sync changes' });
  const cards = async (name: RegExp) => within(await dialog()).getAllByRole('button', { name });
  const isPicked = (card: HTMLElement | undefined) => card?.getAttribute('aria-pressed') === 'true';

  beforeEach(async () => {
    await openApp();
    await editOnPhone('s1', 'From the phone');
  });

  it('holds nothing else back, and the menu leads to the question', async () => {
    await tab.editSong('s2', { title: 'Another change' });
    await editAndHideTab('From the laptop');
    await waitFor(() => expect(titlesOnDrive()).toEqual(['Another change', 'From the phone']));

    // A small save does not ask in the middle of an edit.
    expect(sync.isAsking).toBe(false);
    expect(await backupWords()).toMatch(/Not backed up.*Review the changes on this device to back them up\./);
    press('Review changes');
    expect((await cards(/^Keep this device/))[0]?.textContent).toContain('From the laptop');
    expect((await cards(/^Use Drive/))[0]?.textContent).toContain('From the phone');
    // An open menu lies on top of the question. On a phone it hides all of it.
    await waitFor(() => expect(document.getElementById('encore-account-menu')).toBeNull());

    press('Decide later');
    let goOn: (() => void) | undefined;
    drive.interruptAt(0, () => new Promise((resolve) => (goOn = resolve)));
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(goOn).toBeDefined());
    expect(sync.syncState).toBe('syncing');
    act(() => goOn!());
    await waitFor(() => expect(sync.syncState).toBe('deferred'));
    expect(await titlesHere()).toEqual(['Another change', 'From the laptop']);
  });

  it.each(['input', 'textarea', 'div contenteditable="true" tabindex="0"'])(
    'is not asked while somebody types in a field: %s',
    async (field) => {
      document.body.insertAdjacentHTML('beforeend', `<${field} id="typing">`);
      const typing = document.getElementById('typing')!;
      onTestFinished(() => typing.remove());
      await tab.editSong('s1', { title: 'From the laptop' });
      typing.focus();
      await isAtRest();

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(typing);
      expect(sync.syncState).toBe('deferred');

      typing.blur();
      await isAtRest();
      await dialog();
    },
  );

  it('is not asked under a dialog that is open already, and once asked it stays', async () => {
    await tab.editSong('s1', { title: 'From the laptop' });
    const editor = render(<Dialog open>Edit performance</Dialog>);
    await isAtRest();
    expect(sync).toMatchObject({ isAsking: false, syncState: 'deferred' });

    editor.unmount();
    await isAtRest();
    await dialog();
    await isAtRest();
    expect(sync.isAsking).toBe(true);
  });

  it('is not asked by a small save, though she has just answered for the same title', async () => {
    await tab.editSong('s1', { title: 'From the laptop' });
    await isAtRest();
    fireEvent.click((await cards(/^Keep this device/))[0]!);
    press('Apply');
    await waitFor(() => expect(titlesOnDrive()).toEqual(['From the laptop', 'Other']));

    await editOnPhone('s1', 'From the phone, later');
    await editAndHideTab('From the laptop, later');
    await waitFor(() => expect(sync.questions).toHaveLength(1));
    expect(sync).toMatchObject({ isAsking: false, syncState: 'deferred' });
  });

  it('is asked alone: of two Spotify tracks, whose ids say nothing to her, the later one stands', async () => {
    await phone.editSong('s2', { spotifyTrackId: 'track-from-the-phone' });
    await phone.syncRepertoire(TOKEN);
    await tab.editSong('s1', { title: 'From the laptop' });
    await tab.editSong('s2', { spotifyTrackId: 'track-from-the-laptop' });
    await isAtRest();

    expect(sync.questions.map(({ question }) => question.path)).toEqual([['title']]);
    expect((await tab.song('s2'))?.spotifyTrackId).toBe('track-from-the-laptop');
  });

  it.each([
    ['Keep this device', 'From the laptop'],
    ['Use Drive', 'From the phone'],
  ])('ends as the person picked: %s', async (pick, kept) => {
    await tab.editSong('s1', { title: 'From the laptop' });
    await isAtRest();

    fireEvent.click((await cards(new RegExp(pick)))[0]!);
    press('Apply');

    await waitFor(() => expect(sync.syncState).toBe('idle'));
    await isAtRest();
    expect(titlesOnDrive()).toEqual([kept, 'Other']);
    expect(await titlesHere()).toEqual([kept, 'Other']);
  });

  it('is asked again when the phone saves it once more, with a word why, and the other picks stay', async () => {
    await editOnPhone('s2', 'Other, from the phone');
    await tab.editSong('s1', { title: 'From the laptop' });
    await tab.editSong('s2', { title: 'Other, from the laptop' });
    await isAtRest();
    press('All this device');
    await editOnPhone('s1', 'From the phone, newer');

    await isAtRest();

    expect((await cards(/^Keep this device/)).map(isPicked)).toEqual([false, true]);
    expect(screen.getByRole('status').textContent).toBe('This changed again. Look once more.');
    expect(screen.getByRole('button', { name: 'Apply' })).toHaveProperty('disabled', true);
  });

  it('is answered at once, though the upload after it fails, and the menu says why', async () => {
    await tab.editSong('s1', { title: 'From the laptop' });
    await isAtRest();
    fireEvent.click((await cards(/^Keep this device/))[0]!);
    drive.cutConnection('before a write');
    press('Apply');
    await waitFor(() => expect(sync.syncState).toBe('error'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await backupWords()).toMatch(/Sync error.*The test cut this connection\./);

    drive.reconnect();
    press('Retry sync');
    await waitFor(() => expect(titlesOnDrive()).toEqual(['From the laptop', 'Other']));
    expect(sync.isAsking).toBe(false);
  });

  it('can be answered when the sign-in has run out, and the answer is not asked for again', async () => {
    await tab.editSong('s1', { title: 'From the laptop' });
    await isAtRest();
    fireEvent.click((await cards(/^Keep this device/))[0]!);
    signIn({ ...SIGNED_IN, googleAccessToken: null });
    expect((await cards(/^Keep this device/)).map(isPicked)).toEqual([true]);
    press('Apply');
    await waitFor(async () => expect(await tab.questions()).toEqual([]));

    signIn({ ...SIGNED_IN, googleAccessToken: 'a new token' });

    await waitFor(() => expect(titlesOnDrive()).toEqual(['From the laptop', 'Other']));
    expect(sync.isAsking).toBe(false);
  });
});

describe('the app asks before', () => {
  it.each([
    ['another account', () => signIn({ googleAccessToken: 'another token', googleEmail: 'two@example.com' }), 'Not now'],
    ['an unreadable library', () => void drive.files.putFile(LIBRARY_FILE_ID, 'Not a library'), 'Later'],
  ])('it says "Backed up", also when nothing is unsent and she decides later: %s', async (_what, happens, later) => {
    await openApp();
    expect(await backupWords()).toContain('Backed up to');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    happens();
    await isAtRest();
    fireEvent.click(await screen.findByRole('button', { name: later }));

    const words = await backupWords();
    expect(words).toContain('Not backed up');
    expect(words).not.toContain('Backed up');
  });

  it('it adds the songs to another account', async () => {
    await openApp();
    await tab.editSong('s1', { title: 'From the laptop' });
    const before = drive.libraryVersion();
    signIn({ googleAccessToken: 'another token', googleEmail: 'two@example.com' });

    const dialog = await screen.findByRole('dialog', { name: 'Add songs to this account?' });
    expect(dialog.textContent).toContain('two@example.com');
    press('Not now');
    expect(drive.libraryVersion()).toBe(before);
    expect(await backupWords()).toContain('Not backed up');

    press('Review changes');
    await screen.findByRole('dialog', { name: 'Add songs to this account?' });
    press('Add songs');
    await waitFor(() => expect(titlesOnDrive()).toEqual(['From the laptop', 'Other']));
  });

  it('it goes on asking when the next small save fails', async () => {
    await openApp();
    drive.files.putFile(LIBRARY_FILE_ID, 'Not a library');
    await isAtRest();
    const dialog = await screen.findByRole('dialog', { name: 'Drive sync conflict' });
    drive.cutConnection('now');
    act(() => sync.scheduleBackgroundSync());

    await waitFor(() => expect(sync.syncMessage).toBe('The test cut this connection.'));
    expect(dialog.isConnected).toBe(true);
    expect(sync.isAsking).toBe(true);
  });

  it('it replaces a library that it cannot read', async () => {
    await openApp();
    drive.files.putFile(LIBRARY_FILE_ID, 'Not a library');
    await isAtRest();

    const dialog = await screen.findByRole('dialog', { name: 'Drive sync conflict' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep this device' }));

    await waitFor(() => expect(sync.syncState).toBe('idle'));
    expect(titlesOnDrive()).toEqual(['Other', 'Start']);
  });
});
