// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { render, screen } from '@testing-library/react';
import { afterAll, expect, it, vi } from 'vitest';
import { encoreDb, newLibraryState } from '../db/encoreDb';
import { SyncAskDialog } from './SyncAskDialog';

afterAll(() => encoreDb.delete());

it.each([
  ['one@example.com', 'This device last synced with one@example.com. Merge its songs into two@example.com?'],
  [undefined, 'This device last synced with a library that this account cannot see. Merge its songs into two@example.com?'],
])('says where the songs were last, when that is %s, and where they would go', async (account, words) => {
  await encoreDb.libraryState.put({ ...newLibraryState(), account });
  render(<SyncAskDialog open ask="another account" account="two@example.com" onAgree={vi.fn()} onDismiss={vi.fn()} />);

  expect(await screen.findByText(words)).toBeTruthy();
});
