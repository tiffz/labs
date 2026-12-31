// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { SongRecoveryEntry } from '../drive/encoreDataRecovery';
import { applyDataRecovery, scanRepertoireHistoryForRecovery } from '../drive/encoreRecoveryRunner';
import { newSong } from './song/songPageHelpers';
import { EncoreRecoverDataDialog } from './EncoreRecoverDataDialog';

const scheduleBackgroundSync = vi.fn();
vi.mock('../context/useEncoreSync', () => ({ useEncoreSync: () => ({ scheduleBackgroundSync }) }));
vi.mock('../drive/encoreRecoveryRunner', () => ({
  applyDataRecovery: vi.fn(async () => ({ songsRestored: 1, performancesRestored: 0 })),
  scanRepertoireHistoryForRecovery: vi.fn(),
}));

const entry = (songId: string, title: string, songMissingLocally: boolean): SongRecoveryEntry => ({
  songId,
  title,
  songMissingLocally,
  deltas: [
    { category: 'lyrics', count: 1, label: 'lyrics' },
    { category: 'journal', count: 1, label: 'journal' },
  ],
  lastSong: { ...newSong(), id: songId, title },
  recoveredSong: { ...newSong(), id: songId, title },
  recoveredPerformances: [],
  totalRecoverable: 2,
});

it('brings back only what a person picks, never a song they deleted on purpose', async () => {
  const entries = [entry('kept', 'Blue Moon', false), entry('gone', 'Old Song', true)];
  vi.mocked(scanRepertoireHistoryForRecovery).mockResolvedValue({
    entries,
    revisionsScanned: 3,
    revisionsSkipped: 0,
    localSnapshotsScanned: 0,
  });
  render(<EncoreRecoverDataDialog open accessToken="token" onClose={vi.fn()} />);

  const lyrics = await screen.findAllByRole('button', { name: 'lyrics' });
  expect(screen.queryAllByRole('button', { pressed: true })).toEqual([]);
  const restore = screen.getByRole<HTMLButtonElement>('button', { name: 'Restore selected' });
  expect(restore.disabled).toBe(true);

  fireEvent.click(lyrics[0]);
  fireEvent.click(restore);
  await waitFor(() => expect(applyDataRecovery).toHaveBeenCalledWith('token', entries, { kept: ['lyrics'] }));
  await waitFor(() => expect(scheduleBackgroundSync).toHaveBeenCalled());
});
