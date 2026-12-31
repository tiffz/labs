// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { openEncoreTab, openOlderDatabase, testSong } from '../drive/test/encoreSyncTab';

vi.mock('./EncoreAuthContext', () => ({ useEncoreAuth: () => ({ googleAccessToken: null, googleEmail: null }) }));
vi.mock('./EncoreLibraryContext', () => ({ useEncoreLibraryReady: () => false }));

const NOTICE = /close its other tabs/i;

it('says which tabs to close while an old one, put to sleep by the browser, keeps the library shut', async () => {
  const browser = new IDBFactory();
  const older = await openOlderDatabase(browser);
  await older.table('songs').put(testSong('s1', 'Start'));
  older.close();
  // Asleep: it holds the database open, and does not hear that a new version wants it.
  const asleep = await new Promise<IDBDatabase>((resolve) => {
    const request = browser.open('encore-repertoire', 70);
    request.onsuccess = () => resolve(request.result);
  });

  const tab = await openEncoreTab(browser);
  const { EncoreBlockingJobProvider } = await import('./EncoreBlockingJobContext');
  const { EncoreSyncProvider } = await import('./EncoreSyncContext');
  const { useEncoreSync } = await import('./useEncoreSync');
  const Notice = () => <output>{useEncoreSync().notice?.text}</output>;
  render(
    <EncoreBlockingJobProvider>
      <EncoreSyncProvider>
        <Notice />
      </EncoreSyncProvider>
    </EncoreBlockingJobProvider>,
  );
  expect(await screen.findByText(NOTICE)).toBeTruthy();

  asleep.close();
  await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
  expect(await tab.song('s1')).toMatchObject({ title: 'Start' });
});
