// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newCharacterNineQuestionsRun } from '../../practice/encorePracticeExerciseModel';
import { newSong } from '../song/songPageHelpers';
import { PracticeExerciseFocusDialog } from './PracticeExerciseFocusDialog';

vi.mock('../../ui/EncoreTiptapAnswerField', () => ({
  EncoreTiptapAnswerField: (p: Record<string, (value: string) => void>) => (
    <textarea aria-label="Answer" onChange={(e) => p.onChange?.(e.target.value)} />
  ),
}));

afterEach(() => vi.useRealTimers());

describe('PracticeExerciseFocusDialog', () => {
  it('saves the last answer when Back removes the dialog before the timer', async () => {
    vi.useFakeTimers();
    const onPersistSong = vi.fn();
    const { unmount } = render(
      <PracticeExerciseFocusDialog
        open
        song={newSong()}
        songTitle="Song"
        songArtist="Artist"
        run={newCharacterNineQuestionsRun()}
        readOnly={false}
        googleAccessToken={null}
        signInWithGoogle={vi.fn()}
        withBlockingJob={vi.fn()}
        onClose={vi.fn()}
        onPersistSong={onPersistSong}
        onClearDraft={vi.fn()}
      />,
    );
    await act(() => vi.advanceTimersByTimeAsync(2000));
    onPersistSong.mockClear();
    fireEvent.change(screen.getAllByLabelText('Answer')[0]!, { target: { value: 'A sailor' } });
    unmount();
    expect(JSON.stringify(onPersistSong.mock.calls)).toContain('A sailor');
  });
});
