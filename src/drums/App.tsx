import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import RhythmInput from './components/RhythmInput';
import { usePlaybackSettingsMixSync } from '../shared/audio/platform/mix';
import { useMetronomePreferences } from '../shared/audio/platform/metronome';
import RhythmDisplay from './components/RhythmDisplay';
import NotePalette, { type NotePaletteHandle } from './components/NotePalette';
import PlaybackControls from './components/PlaybackControls';
import RhythmInfoCard from './components/RhythmInfoCard';
import {
  LabsKeyboardShortcutsHost,
  drumsKeyboardShortcutSections,
} from '../shared/keyboardShortcuts';
import RhythmSequencer from './components/RhythmSequencer';
import CollapsibleSection from './components/CollapsibleSection';
// UniversalTomInput removed

import { parseRhythm, expandSelectionToRepeats } from './utils/rhythmParser';
import { recognizeRhythm } from './utils/rhythmRecognition';
import { useUrlState } from './hooks/useUrlState';
import { useNotationHistory } from './hooks/useNotationHistory';
import { usePlayback } from '../shared/rhythm/usePlayback';
import { usePlaybackWakeLock } from '../shared/audio/usePlaybackWakeLock';
import { useRhythmSelection } from './hooks/useRhythmSelection';
import { getDefaultBeatGrouping, getSixteenthsPerMeasure, getBeatGroupingInSixteenths } from './utils/timeSignatureUtils';
import { calculateRemainingBeats } from './utils/notationUtils';
import { deleteLastNote, dropPattern } from './utils/notationEdits';
import {
  isPasteableDarbukaPattern,
  normalizePastedDarbukaPattern,
} from './utils/darbukaPatternPaste';
import type { TimeSignature } from './types';
import { createAppAnalytics } from '../shared/utils/analytics';
import LabsDisclosureChevron from '../shared/components/LabsDisclosureChevron';
import SkipToMain from '../shared/components/SkipToMain';
import LabsDebugDock from '../shared/components/LabsDebugDock';
import { isLabsDebugFull } from '../shared/debug/labsDebugAccess';

const analytics = createAppAnalytics('drums');

// The dock reserves layout height and its Copy bundle serializes page state, so it is a
// full-tier surface (localhost or signed-in owner), not read-only diagnostics. ADR 0026.
const drumsDebugMode = isLabsDebugFull();
import { DEFAULT_SETTINGS } from './types/settings';

const App: React.FC = () => {
  const { getInitialState, syncToUrl, setupPopStateListener } = useUrlState();

  // Initialize state from URL
  const initialState = useMemo(() => getInitialState(), [getInitialState]);

  // Initialize time signature with beat grouping from URL if present
  const [timeSignature, setTimeSignature] = useState<TimeSignature>(() => {
    if (initialState.beatGrouping) {
      return { ...initialState.timeSignature, beatGrouping: initialState.beatGrouping };
    }
    return initialState.timeSignature;
  });

  const [bpm, setBpm] = useState<number>(initialState.bpm);
  const [metronomeEnabled, setMetronomeEnabled] = useState<boolean>(initialState.metronomeEnabled || false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showShareFeedback, setShowShareFeedback] = useState<boolean>(false);
  const [shareFeedbackPosition, setShareFeedbackPosition] = useState<{ top: number; left: number } | null>(null);
  const {
    playbackSettings,
    setPlaybackSettings,
    effectivePlaybackSettings,
  } = usePlaybackSettingsMixSync(DEFAULT_SETTINGS, {
    storageKey: 'drums-audio-mix',
    initial: {
      accent: {
        measureAccentVolume: DEFAULT_SETTINGS.measureAccentVolume,
        beatGroupAccentVolume: DEFAULT_SETTINGS.beatGroupAccentVolume,
        nonAccentVolume: DEFAULT_SETTINGS.nonAccentVolume,
        accentMuted: false,
      },
      metronome: { volume: DEFAULT_SETTINGS.metronomeVolume, muted: false },
    },
  });

  const {
    preferences: metronomePreferences,
    setPreferences: setMetronomePreferences,
  } = useMetronomePreferences({
    storageKey: 'drums-metronome-prefs',
    timeSignature: { numerator: timeSignature.numerator, denominator: timeSignature.denominator },
  });


  // Refs (moved up to be available for hooks)
  const noteDisplayRef = useRef<HTMLDivElement>(null);
  const notePaletteRef = useRef<NotePaletteHandle>(null);

  // Use notation history hook for consistent history management
  const {
    notation,
    setNotation,
    setNotationWithoutHistory,
    addToHistory,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useNotationHistory(initialState.notation);

  const parsedRhythm = useMemo(() => {
    return parseRhythm(notation, timeSignature);
  }, [notation, timeSignature]);

  // Use rhythm selection hook
  /**
   * Mirrors `isPlaying` for `useRhythmSelection`, which runs before the playback hook exists.
   * While a loop is playing, an outside click must not clear the selection describing it.
   */
  const isPlayingRef = useRef(false);

  const {
    selection,
    selectionDuration,
    handleSelectionChange,
    clearSelection,
    handleReplaceSelection,
    handleDeleteSelection,
    handleMoveSelection,
  } = useRhythmSelection({
    notation,
    timeSignature,
    addToHistory,
    setNotationWithoutHistory,
    noteDisplayRef: noteDisplayRef as React.RefObject<HTMLElement>,
    // Declared above the playback hook because `isPlaying` does not exist yet here; mirrored below.
    isPlayingRef,
  });

  // Recognize rhythm pattern
  const recognizedRhythm = useMemo(() => {
    return recognizeRhythm(notation);
  }, [notation]);

  // Calculate remaining beats using utility function
  const remainingBeats = useMemo(() => {
    return calculateRemainingBeats(notation, timeSignature);
  }, [notation, timeSignature]);

  // Compute selection range for scoped playback (loop only selected notes).
  // Uses expandSelectionToRepeats to convert visual tick range to unrolled tick range,
  // so selecting a repeated measure (e.g. with |x3) loops all iterations, not just one.
  const selectionRange = useMemo(() => {
    if (selection && selection.startCharPosition !== null && selection.endCharPosition !== null) {
      return expandSelectionToRepeats(
        parsedRhythm,
        selection.startCharPosition,
        selection.endCharPosition
      );
    }
    return null;
  }, [selection, parsedRhythm]);

  // Use playback hook for consistent playback state management
  const {
    isPlaying,
    currentNote,
    currentMetronomeBeat,
    handlePlay,
    handleStop,
    handleMetronomeToggle,
  } = usePlayback({
    parsedRhythm,
    bpm,
    metronomeEnabled,
    playbackSettings: effectivePlaybackSettings,
    selectionRange,
    metronomePreferences,
  });

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  usePlaybackWakeLock(isPlaying);

  const handleInsertPattern = useCallback((pattern: string) => {
    // Append the pattern to the end of the current notation
    addToHistory(notation);
    setNotationWithoutHistory((prevNotation: string) => prevNotation + pattern);
  }, [notation, addToHistory, setNotationWithoutHistory]);














  // Handle request to focus the note palette (from Tab in notation area)
  // Phone-width palette sheet. Moving focus into the palette opens it first, since a collapsed
  // sheet has nothing focusable.
  const [paletteSheetOpen, setPaletteSheetOpen] = useState(false);
  const paletteSidebarRef = useRef<HTMLElement>(null);
  // Opening the sheet must not hide the staff it edits: scroll the staff up until it clears the
  // sheet's top edge. No-op on desktop, where the palette is a sidebar.
  const handleTogglePaletteSheet = useCallback(() => {
    setPaletteSheetOpen((open) => {
      if (!open) {
        requestAnimationFrame(() => {
          const staff = noteDisplayRef.current?.getBoundingClientRect();
          const sheet = paletteSidebarRef.current?.getBoundingClientRect();
          if (!staff || !sheet || getComputedStyle(paletteSidebarRef.current!).position !== 'sticky') return;
          const barHeight = document.querySelector('.playback-controls-bar')?.clientHeight ?? 0;
          const overlap = staff.bottom + 8 - sheet.top;
          const roomAbove = staff.top - barHeight - 8;
          if (overlap <= 0) return;
          // Too tall for the gap: show the selected notes, or the last line, where a new note lands.
          const edited = overlap > roomAbove
            ? noteDisplayRef.current!.querySelector('.selection-highlight')
              ?? [...noteDisplayRef.current!.querySelectorAll('.vf-stave')].at(-1)
            : undefined;
          let top = Math.min(overlap, roomAbove);
          if (edited) {
            const line = edited.getBoundingClientRect();
            const under = line.bottom + 12 - sheet.top;
            // Negative when it is behind the bar, so the page scrolls back up to it.
            top = under > 0 ? under : Math.min(0, line.top - barHeight - 8);
          }
          window.scrollBy({ top, behavior: 'smooth' });
        });
      }
      return !open;
    });
  }, []);
  const handleRequestPaletteFocus = useCallback(() => {
    setPaletteSheetOpen(true);
    requestAnimationFrame(() => notePaletteRef.current?.focusFirstButton());
  }, []);

  // Handle request to focus the notation area (from Escape in palette)
  const handleRequestNotationFocus = useCallback(() => {
    // Find and focus the vexflow container within the note display
    const container = noteDisplayRef.current?.querySelector('.vexflow-container') as HTMLElement;
    if (container) {
      container.focus();
    }
  }, []);



  // Handle drop from canvas or text input. The preview picked `operationType` from where the
  // cursor sits relative to the notes. A refused drop records no undo step.
  const handleDropPattern = useCallback((pattern: string, charPosition: number, operationType: 'replace' | 'insert') => {
    const next = dropPattern(notation, timeSignature, pattern, charPosition, operationType);
    if (next === null) return;
    addToHistory(notation);
    setNotationWithoutHistory(next);
  }, [notation, addToHistory, timeSignature, setNotationWithoutHistory]);

  const handlePastePattern = useCallback(
    (rawPattern: string) => {
      const pattern = normalizePastedDarbukaPattern(rawPattern);
      if (!isPasteableDarbukaPattern(pattern, timeSignature)) return;

      if (selection.startCharPosition !== null && selection.endCharPosition !== null) {
        handleReplaceSelection(pattern);
        return;
      }

      if (selection.startCharPosition !== null) {
        handleDropPattern(pattern, selection.startCharPosition, 'insert');
        return;
      }

      addToHistory(notation);
      setNotationWithoutHistory(notation + pattern);
    },
    [
      addToHistory,
      handleDropPattern,
      handleReplaceSelection,
      notation,
      selection.endCharPosition,
      selection.startCharPosition,
      setNotationWithoutHistory,
      timeSignature,
    ],
  );

  const drumsPlayStartRef = useRef<number>(0);
  useEffect(() => {
    if (isPlaying) {
      drumsPlayStartRef.current = Date.now();
      analytics.trackEvent('playback_start', { bpm, rhythm_name: recognizedRhythm?.rhythm.name });
    } else if (drumsPlayStartRef.current > 0) {
      analytics.trackSessionEnd(drumsPlayStartRef.current);
      drumsPlayStartRef.current = 0;
    }
  }, [isPlaying]); // eslint-disable-line react-hooks/exhaustive-deps

  // Centralized logic: Stop playback whenever notation changes
  // This handles all cases: note palette, loading rhythms, variations, manual edits, etc.
  useEffect(() => {
    if (isPlaying) {
      handleStop();
    }
    // Only watch notation changes, not isPlaying
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notation]);

  // Sync state to URL whenever notation, timeSignature, bpm, or metronome changes
  useEffect(() => {
    syncToUrl({
      notation,
      timeSignature,
      bpm,
      beatGrouping: timeSignature.beatGrouping,
      metronomeEnabled,
    });
  }, [notation, timeSignature, bpm, metronomeEnabled, syncToUrl]);

  // Handle browser back/forward navigation
  useEffect(() => {
    return setupPopStateListener((newState) => {
      setNotationWithoutHistory(newState.notation);
      setTimeSignature(newState.beatGrouping
        ? { ...newState.timeSignature, beatGrouping: newState.beatGrouping }
        : newState.timeSignature
      );
      setBpm(newState.bpm);
      setMetronomeEnabled(newState.metronomeEnabled || false);
    });
  }, [setupPopStateListener, setNotationWithoutHistory]);

  const handleClear = useCallback(() => {
    setNotation('');
  }, [setNotation]);

  const handleDeleteLast = useCallback(() => {
    const next = deleteLastNote(notation);
    if (next !== null) setNotation(next);
  }, [notation, setNotation]);

  const handleShare = useCallback(async (from: Element | null) => {
    // Say "copied" beside the control that was tapped
    let position: { top: number; left: number } | null = null;
    if (from) {
      const rect = from.getBoundingClientRect();
      const toastHeight = 60; // Approximate height of toast
      const spacing = 10; // Space between button and toast

      // Position toast below the button, centered horizontally
      let top = rect.bottom + spacing;

      // If not enough space below (too close to bottom of viewport), position above button instead
      if (top + toastHeight > window.innerHeight - 10) {
        top = rect.top - toastHeight - spacing;
      }

      position = {
        top,
        left: rect.left + rect.width / 2, // Center horizontally on button
      };
    }

    try {
      await navigator.clipboard.writeText(window.location.href);
      analytics.trackEvent('rhythm_share', { rhythm_name: recognizedRhythm?.rhythm.name });
      // Show feedback at button position
      if (position) {
        setShareFeedbackPosition(position);
      }
      setShowShareFeedback(true);
      setTimeout(() => {
        setShowShareFeedback(false);
        setShareFeedbackPosition(null);
      }, 2000);
    } catch {
      // Fallback for browsers that don't support clipboard API
      const textArea = document.createElement('textarea');
      textArea.value = window.location.href;
      textArea.style.position = 'fixed';
      textArea.style.opacity = '0';
      document.body.appendChild(textArea);
      textArea.select();
      try {
        document.execCommand('copy');
        // Show feedback on success
        if (position) {
          setShareFeedbackPosition(position);
        }
        setShowShareFeedback(true);
        setTimeout(() => {
          setShowShareFeedback(false);
          setShareFeedbackPosition(null);
        }, 2000);
      } catch (fallbackErr) {
        console.error('Failed to copy URL:', fallbackErr);
      }
      document.body.removeChild(textArea);
    }
  }, [recognizedRhythm?.rhythm.name]);

  const handleRandomize = useCallback(() => {
    // Generate a random rhythm that respects beat groupings for musical coherence
    const sixteenthsPerMeasure = getSixteenthsPerMeasure(timeSignature);

    // Get beat grouping for this time signature
    const beatGrouping = getDefaultBeatGrouping(timeSignature);

    // Convert beat grouping to sixteenths
    const beatGroupingInSixteenths = getBeatGroupingInSixteenths(beatGrouping, timeSignature);

    const durations = [1, 2, 3, 4]; // 16th, 8th, dotted 8th, quarter

    let newNotation = '';
    let totalDuration = 0; // Track total duration to prevent overfilling

    // Generate patterns for each beat group
    for (const groupSize of beatGroupingInSixteenths) {
      // Stop if we've already filled the measure
      if (totalDuration >= sixteenthsPerMeasure) break;

      let currentDuration = 0;

      // 80% chance to keep pattern within this beat group (musically coherent)
      // 20% chance to allow pattern to cross beat boundaries
      const respectBoundary = Math.random() < 0.8;

      while (currentDuration < groupSize && totalDuration < sixteenthsPerMeasure) {
        const remainingInGroup = groupSize - currentDuration;
        const remainingInMeasure = sixteenthsPerMeasure - totalDuration;

        // Always respect measure boundaries, optionally respect group boundaries
        const maxDuration = respectBoundary
          ? Math.min(remainingInGroup, remainingInMeasure)
          : remainingInMeasure;

        // Pick a random duration that fits
        const validDurations = durations.filter(d => d <= maxDuration);
        if (validDurations.length === 0) break;

        const duration = validDurations[Math.floor(Math.random() * validDurations.length)];

        // Pick a random sound
        // Bias towards actual drum sounds (70% D/T/K, 30% rest)
        const soundWeights = [
          { sound: 'D', weight: 0.25 },
          { sound: 'T', weight: 0.25 },
          { sound: 'K', weight: 0.20 },
          { sound: '_', weight: 0.30 }
        ];

        const rand = Math.random();
        let cumulative = 0;
        let sound = 'D';

        for (const { sound: s, weight } of soundWeights) {
          cumulative += weight;
          if (rand < cumulative) {
            sound = s;
            break;
          }
        }

        // Add the note
        if (sound === '_') {
          // For rests, use underscores
          newNotation += '_'.repeat(duration);
        } else {
          // For notes, use the sound + dashes
          newNotation += sound;
          if (duration > 1) {
            newNotation += '-'.repeat(duration - 1);
          }
        }

        currentDuration += duration;
        totalDuration += duration;

        // If we've filled this group and we're respecting boundaries, move to next group
        if (respectBoundary && currentDuration >= groupSize) {
          break;
        }
      }
    }

    setNotation(newNotation);
  }, [timeSignature, setNotation]);

  // Keyboard shortcuts handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Detect platform for modifier keys
      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const modKeyPressed = isMac ? e.metaKey : e.ctrlKey;

      // Check if user is typing in an input field
      const isTyping = e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable);

      // Don't trigger shortcuts when typing in inputs (except help, which is handled above)
      if (isTyping) {
        return;
      }

      // Delete selection: Delete or Backspace (when not typing)
      // Check for active selection first
      if ((e.key === 'Delete' || e.key === 'Backspace') &&
        selection.startCharPosition !== null &&
        selection.endCharPosition !== null) {
        e.preventDefault();
        handleDeleteSelection();
        return;
      }

      // Escape: Clear selection
      if (e.key === 'Escape' && selection.startCharPosition !== null) {
        e.preventDefault();
        clearSelection();
        return;
      }

      // Undo: Ctrl+Z (Mac: Cmd+Z)
      if (modKeyPressed && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }

      // Redo: Ctrl+Y (Windows/Linux) or Cmd+Shift+Z (Mac)
      if ((!isMac && modKeyPressed && (e.key === 'y' || e.key === 'Y')) ||
        (isMac && modKeyPressed && e.shiftKey && (e.key === 'z' || e.key === 'Z'))) {
        e.preventDefault();
        redo();
        return;
      }

      // Randomize: R (but not when modifier keys are pressed to allow browser shortcuts)
      // Don't trigger on Cmd+R (Mac) or Ctrl+R (Windows/Linux) for browser refresh
      if ((e.key === 'r' || e.key === 'R') && !e.shiftKey && !modKeyPressed) {
        e.preventDefault();
        handleRandomize();
        return;
      }

      // Play/Stop: Spacebar
      if (e.code === 'Space') {
        e.preventDefault();
        if (isPlaying) {
          handleStop();
        } else {
          handlePlay();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPlaying, handlePlay, handleStop, undo, redo, handleRandomize, selection, handleDeleteSelection, clearSelection, notation]);

  return (
    <LabsKeyboardShortcutsHost sections={drumsKeyboardShortcutSections} theme="drums">
    <div className="app-layout">
      <SkipToMain />
      {/* Main content area */}
      <main id="main" className="main-content">
        <header className="header-inline">
          <h1>Darbuka Rhythm Trainer</h1>
        </header>

        {/* Playback Controls Bar */}
        <PlaybackControls
          bpm={bpm}
          onBpmChange={setBpm}
          timeSignature={timeSignature}
          onTimeSignatureChange={setTimeSignature}
          isPlaying={isPlaying}
          onPlay={handlePlay}
          onStop={handleStop}
          metronomeEnabled={metronomeEnabled}
          onMetronomeToggle={(enabled) => {
            setMetronomeEnabled(enabled);
            handleMetronomeToggle(enabled);
          }}
          onSettingsClick={() => setShowSettings(prev => !prev)}
          showSettings={showSettings}
          playbackSettings={playbackSettings}
          onSettingsChange={setPlaybackSettings}
          onSettingsClose={() => setShowSettings(false)}
          metronomePreferences={metronomePreferences}
          onMetronomePreferencesChange={setMetronomePreferences}
        />

        <div className="main-workspace">


          <RhythmInput
            notation={notation}
            onNotationChange={(newNotation) => {
              addToHistory(notation);
              setNotationWithoutHistory(newNotation);
            }}
            timeSignature={timeSignature}
            onTimeSignatureChange={setTimeSignature}
            parsedRhythm={parsedRhythm}
            bpm={bpm}
            playbackSettings={playbackSettings}
            metronomeEnabled={metronomeEnabled}
            onClear={handleClear}
            onDeleteLast={handleDeleteLast}
            onUndo={undo}
            onRedo={redo}
            onRandomize={handleRandomize}
            onShare={handleShare}
            canUndo={canUndo}
            canRedo={canRedo}
          />



          <RhythmDisplay
            ref={noteDisplayRef}
            rhythm={parsedRhythm}
            currentNote={currentNote}
            metronomeEnabled={metronomeEnabled}
            metronomeSubdivisionLevel={metronomePreferences.subdivisionLevel}
            currentMetronomeBeat={currentMetronomeBeat}
            onDropPattern={handleDropPattern}
            notation={notation}
            timeSignature={timeSignature}
            selection={selection}
            onSelectionChange={handleSelectionChange}
            onMoveSelection={handleMoveSelection}
            onDeleteSelection={handleDeleteSelection}
            onPastePattern={handlePastePattern}
            onRequestPaletteFocus={handleRequestPaletteFocus}
            autoScrollDuringPlayback={playbackSettings.autoScrollDuringPlayback}
          />

          {/* Sequencer section */}
          <CollapsibleSection title="Sequencer" defaultExpanded={false}>
            <RhythmSequencer
              notation={notation}
              onNotationChange={(newNotation) => {
                addToHistory(notation);
                setNotationWithoutHistory(newNotation);
              }}
              timeSignature={timeSignature}
              parsedRhythm={parsedRhythm}
              currentNote={currentNote}
              currentMetronomeBeat={currentMetronomeBeat}
            />
          </CollapsibleSection>

          {/* Show rhythm info card if a rhythm is recognized */}
          {recognizedRhythm && (
            <RhythmInfoCard
              rhythm={recognizedRhythm.rhythm}
              currentNotation={notation}
              onSelectVariation={(newNotation, newTimeSignature) => {
                addToHistory(notation);
                setNotationWithoutHistory(newNotation);
                setTimeSignature(newTimeSignature);
              }}
            />
          )}
        </div>

      </main>

      {/* Right sidebar: Note Palette (full height). Under 900px it becomes a bottom sheet so the
          staff stays in view while you tap notes in; the toggle is hidden on desktop. */}
      <aside
        ref={paletteSidebarRef}
        className={`palette-sidebar${paletteSheetOpen ? ' palette-sheet-open' : ''}`}
        aria-label="Note palette"
      >
        <button
          type="button"
          className="palette-sheet-toggle"
          aria-expanded={paletteSheetOpen}
          aria-controls="drums-palette-sheet-body"
          onClick={handleTogglePaletteSheet}
        >
          <span>Note palette</span>
          {/* The sheet opens upward, so the closed arrow points up. */}
          <LabsDisclosureChevron open={!paletteSheetOpen} />
        </button>
        <div id="drums-palette-sheet-body" className="palette-sheet-body">
          <NotePalette
            ref={notePaletteRef}
            onInsertPattern={handleInsertPattern}
            remainingBeats={remainingBeats}
            timeSignature={timeSignature}
            selection={selection}
            selectionDuration={selectionDuration}
            onReplaceSelection={handleReplaceSelection}
            onRequestNotationFocus={handleRequestNotationFocus}
          />
        </div>
      </aside>

      {/* Share feedback toast */}
      {drumsDebugMode && (
        <LabsDebugDock appId="drums" accentColor="#a855f7" title="Darbuka" defaultCollapsed>
          <div style={{ padding: '10px 12px', color: '#94a3b8', lineHeight: 1.55, fontSize: 11 }}>
            <p style={{ margin: '0 0 8px' }}>
              Add <code style={{ color: '#e2e8f0' }}>?debug</code> or <code style={{ color: '#e2e8f0' }}>?dev</code>{' '}
              to mirror <code style={{ color: '#e2e8f0' }}>ServerLogger</code> <strong>info/debug</strong> lines to the
              Vite dev terminal. Errors and warnings still stream without these flags.
            </p>
            <p style={{ margin: 0 }}>
              Use <strong>Copy bundle</strong> above to capture URL, user agent, and optional{' '}
              <code style={{ color: '#e2e8f0' }}>window.__LABS_DEBUG__</code> for an LLM or bug report.
            </p>
          </div>
        </LabsDebugDock>
      )}

      {showShareFeedback && shareFeedbackPosition && (
        <div
          className="share-feedback-toast"
          role="status"
          style={{
            position: 'fixed',
            top: `${shareFeedbackPosition.top}px`,
            // Centred on the control, but never past the edge: on a phone it is next to it
            left: `clamp(9rem, ${shareFeedbackPosition.left}px, calc(100vw - 9rem))`,
            // Not `transform`: the fade animates that, and would drop the centring
            translate: '-50% 0',
            backgroundColor: 'var(--primary-purple)',
            color: 'white',
            padding: '0.75rem 1.25rem',
            borderRadius: '0.5rem',
            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)',
            zIndex: 10000,
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            animation: 'fadeInOut 2s ease-in-out',
            whiteSpace: 'nowrap',
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: '1.25rem' }}>check_circle</span>
          <span style={{ fontWeight: 500 }}>Link copied</span>
        </div>
      )}
    </div>
    </LabsKeyboardShortcutsHost>
  );
};

export default App;

