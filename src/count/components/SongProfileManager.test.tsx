// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SongProfileManager } from './SongProfileManager';

function show(onSave: () => Promise<boolean>) {
  render(
    <SongProfileManager
      currentBpm={120}
      currentTimeSignature={{ numerator: 4, denominator: 4 }}
      currentVolumes={{} as never}
      currentSubdivisionLevel={2}
      profiles={[]}
      onSave={onSave}
      onLoad={vi.fn()}
      onDelete={vi.fn()}
    />,
  );
  const name = screen.getByRole<HTMLInputElement>('textbox', { name: 'Profile name' });
  fireEvent.change(name, { target: { value: 'Tresillo' } });
  return { name, save: screen.getByRole('button', { name: 'SAVE' }) };
}

describe('SongProfileManager', () => {
  it('keeps the name and says so when the save fails, then clears both once it works', async () => {
    const onSave = vi.fn(async () => false);
    const { name, save } = show(onSave);

    fireEvent.click(save);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Couldn't save this profile/);
    expect(name.value).toBe('Tresillo');

    onSave.mockResolvedValue(true);
    fireEvent.click(save);
    await waitFor(() => expect(name.value).toBe(''));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('saves once when SAVE is pressed twice', async () => {
    const onSave = vi.fn(async () => true);
    const { name, save } = show(onSave);
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(name.value).toBe(''));
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
