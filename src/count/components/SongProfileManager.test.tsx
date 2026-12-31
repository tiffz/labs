// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SUBDIVISION_VOLUMES } from '../../shared/audio/platform/metronome/preferences';
import { SongProfileManager } from './SongProfileManager';

it('shows Save as off until there is a name, and keeps the focus on it after a save', async () => {
  const onSave = vi.fn(async () => true);
  render(
    <SongProfileManager
      currentBpm={120}
      currentTimeSignature={{ numerator: 4, denominator: 4 }}
      currentVolumes={DEFAULT_SUBDIVISION_VOLUMES}
      currentSubdivisionLevel={1}
      profiles={[]}
      onSave={onSave}
      onLoad={vi.fn()}
      onDelete={vi.fn()}
    />
  );
  const save = screen.getByRole('button', { name: 'SAVE' });
  const name = screen.getByLabelText('Profile name');
  expect(save).toHaveAttribute('aria-disabled', 'true');
  fireEvent.change(name, { target: { value: '  ' } });
  expect(save).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(save);
  expect(onSave).not.toHaveBeenCalled();

  fireEvent.change(name, { target: { value: 'Slow song' } });
  expect(save).toHaveAttribute('aria-disabled', 'false');
  save.focus();
  fireEvent.click(save);
  expect(onSave).toHaveBeenCalledWith('Slow song', expect.anything());
  await waitFor(() => expect(save).toHaveAttribute('aria-disabled', 'true'));
  expect(save).toHaveFocus();
});

function show(onSave: () => Promise<boolean>) {
  render(
    <SongProfileManager
      currentBpm={120}
      currentTimeSignature={{ numerator: 4, denominator: 4 }}
      currentVolumes={DEFAULT_SUBDIVISION_VOLUMES}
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
