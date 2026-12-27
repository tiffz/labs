// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  useWordsBackingBeatMeter,
  useWordsKeyboardShortcuts,
  useWordsPlaybackLifecycle,
  useWordsTimeSignatureChange,
} from './useWordsPlaybackLifecycle';
import { DEFAULT_SECTIONS } from '../utils/wordsAppDefaults';
import type { SongSection } from '../../shared/music/songSections';
import type { TimeSignature } from '../../shared/rhythm/types';

/** One object for every render: a new one each time would stop playback by itself. */
const FOUR_FOUR = { numerator: 4, denominator: 4 };

function keyDown(init: KeyboardEventInit & { target?: HTMLElement }) {
  const { target, ...rest } = init;
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...rest });
  Object.defineProperty(event, 'target', { value: target ?? document.body });
  window.dispatchEvent(event);
  return event;
}

describe('useWordsKeyboardShortcuts', () => {
  it('Escape closes open menus', () => {
    const setGenerationMenuOpen = vi.fn();
    const setSoundMenuOpen = vi.fn();
    const setOpenSectionSettingsId = vi.fn();
    const setSectionRandomizeMenuId = vi.fn();
    const setSectionChorusLinkMenuId = vi.fn();
    const setRandomizeMenuOpen = vi.fn();
    const setExportMenuOpen = vi.fn();

    renderHook(() =>
      useWordsKeyboardShortcuts({
        isPlaying: false,
        stopPlaybackImmediately: vi.fn(),
        setActiveSectionLoopId: vi.fn(),
        setPlaybackSelectionRange: vi.fn(),
        setPendingPlaybackStartMode: vi.fn(),
        setGenerationMenuOpen,
        setSoundMenuOpen,
        setOpenSectionSettingsId,
        setSectionRandomizeMenuId,
        setSectionChorusLinkMenuId,
        setRandomizeMenuOpen,
        setExportMenuOpen,
      })
    );

    keyDown({ key: 'Escape' });

    expect(setGenerationMenuOpen).toHaveBeenCalledWith(false);
    expect(setSoundMenuOpen).toHaveBeenCalledWith(false);
    expect(setOpenSectionSettingsId).toHaveBeenCalledWith(null);
    expect(setSectionRandomizeMenuId).toHaveBeenCalledWith(null);
    expect(setSectionChorusLinkMenuId).toHaveBeenCalledWith(null);
    expect(setRandomizeMenuOpen).toHaveBeenCalledWith(false);
    expect(setExportMenuOpen).toHaveBeenCalledWith(false);
  });

  it('Escape inside MUI popovers is left to the popover (e.g. BPM menu)', () => {
    const setGenerationMenuOpen = vi.fn();

    renderHook(() =>
      useWordsKeyboardShortcuts({
        isPlaying: false,
        stopPlaybackImmediately: vi.fn(),
        setActiveSectionLoopId: vi.fn(),
        setPlaybackSelectionRange: vi.fn(),
        setPendingPlaybackStartMode: vi.fn(),
        setGenerationMenuOpen,
        setSoundMenuOpen: vi.fn(),
        setOpenSectionSettingsId: vi.fn(),
        setSectionRandomizeMenuId: vi.fn(),
        setSectionChorusLinkMenuId: vi.fn(),
        setRandomizeMenuOpen: vi.fn(),
        setExportMenuOpen: vi.fn(),
      })
    );

    const popover = document.createElement('div');
    popover.className = 'MuiPopover-root';
    const slider = document.createElement('input');
    popover.appendChild(slider);
    document.body.appendChild(popover);

    keyDown({ key: 'Escape', target: slider });

    expect(setGenerationMenuOpen).not.toHaveBeenCalled();

    popover.remove();
  });

  it('Space toggles playback intent outside editable fields', () => {
    const stopPlaybackImmediately = vi.fn();
    const setPendingPlaybackStartMode = vi.fn();
    const setPlaybackSelectionRange = vi.fn();

    const { rerender } = renderHook(
      ({ isPlaying }) =>
        useWordsKeyboardShortcuts({
          isPlaying,
          stopPlaybackImmediately,
          setActiveSectionLoopId: vi.fn(),
          setPlaybackSelectionRange,
          setPendingPlaybackStartMode,
          setGenerationMenuOpen: vi.fn(),
          setSoundMenuOpen: vi.fn(),
          setOpenSectionSettingsId: vi.fn(),
          setSectionRandomizeMenuId: vi.fn(),
          setSectionChorusLinkMenuId: vi.fn(),
          setRandomizeMenuOpen: vi.fn(),
          setExportMenuOpen: vi.fn(),
        }),
      { initialProps: { isPlaying: false } }
    );

    const startEvent = keyDown({ code: 'Space' });
    expect(startEvent.defaultPrevented).toBe(true);
    expect(setPendingPlaybackStartMode).toHaveBeenCalledWith('all');
    expect(setPlaybackSelectionRange).toHaveBeenCalledWith(null);

    rerender({ isPlaying: true });
    keyDown({ code: 'Space' });
    expect(stopPlaybackImmediately).toHaveBeenCalledOnce();
  });
});

describe('useWordsPlaybackLifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts playback on the next animation frame when pending mode is set', () => {
    const handlePlay = vi.fn();
    const stopPlaybackImmediately = vi.fn();
    const setPendingPlaybackStartMode = vi.fn();

    renderHook(() =>
      useWordsPlaybackLifecycle({
        isPlaying: false,
        pendingPlaybackStartMode: 'all',
        playbackSelectionRange: null,
        notation: 'D---D---',
        timeSignature: { numerator: 4, denominator: 4 },
        hasRhythm: true,
        handlePlay,
        stopPlaybackImmediately,
        setPendingPlaybackStartMode,
      })
    );

    expect(setPendingPlaybackStartMode).toHaveBeenCalledWith(null);
    expect(stopPlaybackImmediately).toHaveBeenCalledOnce();
    expect(handlePlay).not.toHaveBeenCalled();

    act(() => {
      vi.runAllTimers();
    });
    expect(handlePlay).toHaveBeenCalledOnce();
  });

  it('does not play a song that is still waiting for its rhythm', () => {
    const handlePlay = vi.fn();
    const setPendingPlaybackStartMode = vi.fn();
    renderHook(() =>
      useWordsPlaybackLifecycle({
        isPlaying: false,
        pendingPlaybackStartMode: 'all',
        playbackSelectionRange: null,
        notation: 'D---D---',
        timeSignature: { numerator: 4, denominator: 4 },
        hasRhythm: false,
        handlePlay,
        stopPlaybackImmediately: vi.fn(),
        setPendingPlaybackStartMode,
      })
    );
    act(() => {
      vi.runAllTimers();
    });
    expect(handlePlay).not.toHaveBeenCalled();
    expect(setPendingPlaybackStartMode).toHaveBeenCalledWith(null);
  });

  it('stops when the song goes back to waiting for its rhythm', () => {
    const stopPlaybackImmediately = vi.fn();
    const { rerender } = renderHook(
      ({ hasRhythm }) =>
        useWordsPlaybackLifecycle({
          isPlaying: true,
          pendingPlaybackStartMode: null,
          playbackSelectionRange: null,
          notation: 'D---D---',
          timeSignature: FOUR_FOUR,
          hasRhythm,
          handlePlay: vi.fn(),
          stopPlaybackImmediately,
          setPendingPlaybackStartMode: vi.fn(),
        }),
      { initialProps: { hasRhythm: true } }
    );
    stopPlaybackImmediately.mockClear();
    rerender({ hasRhythm: false });
    expect(stopPlaybackImmediately).toHaveBeenCalled();
  });

  it('stops playback when notation changes during play', () => {
    const stopPlaybackImmediately = vi.fn();
    const { rerender } = renderHook(
      ({ notation }) =>
        useWordsPlaybackLifecycle({
          isPlaying: true,
          pendingPlaybackStartMode: null,
          playbackSelectionRange: null,
          notation,
          timeSignature: FOUR_FOUR,
          hasRhythm: true,
          handlePlay: vi.fn(),
          stopPlaybackImmediately,
          setPendingPlaybackStartMode: vi.fn(),
        }),
      { initialProps: { notation: 'D---D---' } }
    );

    stopPlaybackImmediately.mockClear();
    rerender({ notation: 'T---T---' });
    expect(stopPlaybackImmediately).toHaveBeenCalledOnce();
  });
});

const SIX_EIGHT = { numerator: 6, denominator: 8 };

describe('useWordsTimeSignatureChange', () => {
  function pickMeter(next: TimeSignature) {
    const setTimeSignature = vi.fn();
    const applySectionsChange =
      vi.fn<(transform: (previous: SongSection[]) => SongSection[]) => void>();
    const { result } = renderHook(() =>
      useWordsTimeSignatureChange({ timeSignature: FOUR_FOUR, setTimeSignature, applySectionsChange })
    );
    result.current(next);
    expect(setTimeSignature).toHaveBeenCalledWith(next);
    return applySectionsChange.mock.calls[0][0](DEFAULT_SECTIONS);
  }

  it('gives every section the first template of the new meter', () => {
    expect(pickMeter(SIX_EIGHT).map((section) => section.templateNotation)).toEqual(
      DEFAULT_SECTIONS.map(() => 'D-----D-----')
    );
  });

  it('leaves the sections alone when the meter is the same', () => {
    expect(pickMeter({ ...FOUR_FOUR })).toBe(DEFAULT_SECTIONS);
  });
});

describe('useWordsBackingBeatMeter', () => {
  it('takes a pattern that fits when the meter changes, and not before', () => {
    const setBackingBeatNotation = vi.fn();
    const { rerender } = renderHook(
      ({ timeSignature, notation }) =>
        useWordsBackingBeatMeter({
          timeSignature,
          templatePresets: [{ notation }],
          setBackingBeatNotation,
        }),
      { initialProps: { timeSignature: FOUR_FOUR, notation: 'D-T-__T-D---T---' } }
    );
    expect(setBackingBeatNotation).not.toHaveBeenCalled();
    rerender({ timeSignature: SIX_EIGHT, notation: 'D-----D-----' });
    expect(setBackingBeatNotation.mock.calls).toEqual([['D-----D-----']]);
  });
});
