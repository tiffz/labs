// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { LabsUndoProvider, useLabsUndo } from '../../shared/undo/LabsUndoContext';
import { getCompatibleStylingStrategies } from '../../shared/music/chordStylingCompatibility';
import { useWordsSectionsState } from './useWordsSectionsState';

function wrapper({ children }: { children: ReactNode }) {
  return <LabsUndoProvider>{children}</LabsUndoProvider>;
}

describe('useWordsSectionsState', () => {
  it('keeps user-selected song key when committing chord-symbol progressions', () => {
    const { result } = renderHook(() => useWordsSectionsState(), { wrapper });
    const sectionId = result.current.sections[0]?.id;
    expect(sectionId).toBeTruthy();

    act(() => {
      result.current.setSongKey('D');
    });
    expect(result.current.songKey).toBe('D');

    act(() => {
      result.current.commitSectionChordProgression(sectionId!, 'G-C-Am-F');
    });

    expect(result.current.songKey).toBe('D');
  });

  it('does not push a commit when chord progression text is unchanged', () => {
    const { result } = renderHook(() => useWordsSectionsState(), { wrapper });
    const sectionId = result.current.sections[0]?.id;
    const initialProgression = result.current.sections[0]?.chordProgressionInput;
    expect(sectionId).toBeTruthy();
    expect(initialProgression).toBeTruthy();

    act(() => {
      result.current.setSongKey('Bb');
    });

    act(() => {
      result.current.commitSectionChordProgression(sectionId!, initialProgression!);
    });

    expect(result.current.songKey).toBe('Bb');
  });
});

describe('an edit that changes nothing', () => {
  it('adds no undo step', () => {
    const { result } = renderHook(
      () => ({ song: useWordsSectionsState(), history: useLabsUndo() }),
      { wrapper }
    );
    const { sections } = result.current.song;
    act(() => result.current.song.moveSection(sections[0].id, -1));
    expect(result.current.song.sections).toBe(sections);
    expect(result.current.history.canUndo).toBe(false);
  });
});

describe('the meter of a song', () => {
  const FOUR_FOUR = { numerator: 4, denominator: 4 };
  const SIX_EIGHT = { numerator: 6, denominator: 8 };
  const FIRST_68_TEMPLATE = 'D-----D-----';
  const open = () =>
    renderHook(() => ({ song: useWordsSectionsState(), history: useLabsUndo() }), { wrapper }).result;
  type Opened = ReturnType<typeof open>;
  const templates = (opened: Opened) =>
    opened.current.song.sections.map((section) => section.templateNotation);
  const pickMeter = (opened: Opened, meter: typeof FOUR_FOUR) =>
    act(() => opened.current.song.changeTimeSignature(meter));

  it('gives every section its first template when it changes', () => {
    const opened = open();
    pickMeter(opened, SIX_EIGHT);
    expect(templates(opened)).toEqual([FIRST_68_TEMPLATE, FIRST_68_TEMPLATE]);
  });

  it('leaves the song alone when the same one is picked', () => {
    const opened = open();
    const { sections } = opened.current.song;
    pickMeter(opened, { ...FOUR_FOUR });
    expect(opened.current.song.sections).toBe(sections);
    expect(opened.current.history.canUndo).toBe(false);
  });

  it('comes back with the templates on undo, and goes with them on redo', async () => {
    const opened = open();
    const original = templates(opened);
    pickMeter(opened, SIX_EIGHT);
    await act(() => opened.current.history.undo());
    expect(opened.current.song.timeSignature).toEqual(FOUR_FOUR);
    expect(templates(opened)).toEqual(original);
    await act(() => opened.current.history.redo());
    expect(opened.current.song.timeSignature).toEqual(SIX_EIGHT);
    expect(templates(opened)).toEqual([FIRST_68_TEMPLATE, FIRST_68_TEMPLATE]);
  });

  it('comes back on undo in 3/4 too, which has no templates to change', async () => {
    const opened = open();
    pickMeter(opened, { numerator: 3, denominator: 4 });
    await act(() => opened.current.history.undo());
    expect(opened.current.song.timeSignature).toEqual(FOUR_FOUR);
  });

  it.each(['verse', 'bridge', 'chorus'] as const)('is the one a new %s gets its template from', (type) => {
    const opened = open();
    pickMeter(opened, SIX_EIGHT);
    act(() => opened.current.song.addSection(type));
    expect(templates(opened)).toEqual([FIRST_68_TEMPLATE, FIRST_68_TEMPLATE, FIRST_68_TEMPLATE]);
    expect(getCompatibleStylingStrategies(SIX_EIGHT)).toContain(
      opened.current.song.sections[2].chordStyleId
    );
  });

  it('is the one imported lyrics get their templates from', () => {
    const opened = open();
    pickMeter(opened, SIX_EIGHT);
    act(() =>
      opened.current.song.applyLyricImport([
        { type: 'verse', lyrics: 'River running home', suggestedChorusLink: false },
        { type: 'chorus', lyrics: 'Sing it out', suggestedChorusLink: false },
      ] as Parameters<typeof opened.current.song.applyLyricImport>[0])
    );
    expect(opened.current.song.sections.map((section) => section.lyrics)).toEqual([
      'River running home',
      'Sing it out',
    ]);
    expect(templates(opened)).toEqual([FIRST_68_TEMPLATE, FIRST_68_TEMPLATE]);
  });
});
