// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DEFAULT_SUBDIVISION_VOLUMES } from '../../shared/audio/platform/metronome/preferences';
import { SongProfileManager } from './SongProfileManager';

it('shows Save as off until there is a name, and keeps the focus on it after a save', () => {
  const onSave = vi.fn();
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
  expect(save).toHaveAttribute('aria-disabled', 'true');
  expect(save).toHaveFocus();
});
