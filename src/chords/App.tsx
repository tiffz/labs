import React, { useState, useCallback, useEffect, useLayoutEffect, useRef, useMemo, lazy, Suspense } from 'react';
import SkipToMain from '../shared/components/SkipToMain';
import AnchoredPopover from '../shared/components/AnchoredPopover';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import useMediaQuery from '@mui/material/useMediaQuery';
import type { ChordProgressionState, LockedOptions } from './types';
import { randomChordProgression, randomKey, randomTimeSignature, randomTempo, randomStylingStrategy } from './utils/randomization';
import { progressionToChordsInSongKey } from '../shared/music/chordTheory';
import { generateVoicing } from '../shared/music/chordVoicing';
import { generateStyledChordNotes, type StyledChordNotes } from './utils/chordStyling';
import { getPlaybackEngine, disposePlaybackEngine, type ActiveNotes } from './utils/playback';
import ChordsSongStrip from './components/ChordsSongStrip';
import ManualControls from './components/ManualControls';
import {
  IDLE_SAMPLED_PIANO_LOAD_STATE,
  type SampledPianoLoadState,
} from '../shared/music/sampledPianoLoadState';
import { PlaybackSoundSelect } from '../shared/components/music/PlaybackSoundSelect';
import { useSampledPianoPreload } from '../shared/hooks/useSampledPianoPreload';
import { useUrlState } from './hooks/useUrlState';
import { CHORD_STYLING_STRATEGIES } from './data/chordStylingStrategies';
import { MetronomeSplitControl, useMetronomePreferences } from '../shared/audio/platform/metronome';
import { GridMetronomeScheduler } from '../shared/audio/metronome/gridMetronomePlayback';
import { CHART_BACKGROUND_LOOK_AHEAD_SEC, CHART_LOOK_AHEAD_SEC } from '../shared/audio/platform/scheduling';
import Stack from '@mui/material/Stack';
import AppTooltip from '../shared/components/AppTooltip';
import DiceIcon from '../shared/components/DiceIcon';
import LabsMoreMenu from '../shared/components/LabsMoreMenu';
import { PlaybackVolumeRow } from '../shared/components/music/PlaybackVolumeRow';
import type { ExportSourceAdapter } from '../shared/music/exportTypes';
import type { MidiNoteEvent } from '../shared/music/midiBuilder';
import { buildLabsDownloadFileName } from '../shared/utils/labsDownloadFileName';
import { createAppAnalytics } from '../shared/utils/analytics';

const ChordScoreRenderer = lazy(() => import('./components/ChordScoreRenderer'));
const SharedExportPopover = lazy(() => import('../shared/components/music/SharedExportPopover'));

const analytics = createAppAnalytics('chords');

// Loading state for piano samples
interface LoadingState {
  isLoading: boolean;
  progress: number;  // 0-100
  total: number;
}

function chordDurationToBeats(duration: string): number {
  const map: Record<string, number> = {
    'w': 4,
    'hd': 3,
    'h': 2,
    'qd': 1.5,
    'q': 1,
    '8': 0.5,
    '16': 0.25,
  };
  return map[duration] ?? 1;
}

const App: React.FC = () => {
  const { getInitialState, recordOpenedState, syncToUrl, setupPopStateListener } = useUrlState();
  
  const [state, setState] = useState<ChordProgressionState>(() => {
    // Try to get initial state from URL
    const urlState = getInitialState();
    
    if (urlState) {
      // Use URL state, fill in defaults for missing values
      const timeSignature = urlState.timeSignature || randomTimeSignature();
      return {
        progression: urlState.progression || randomChordProgression(),
        key: urlState.key || randomKey(),
        tempo: urlState.tempo || randomTempo(),
        timeSignature,
        stylingStrategy: urlState.stylingStrategy || randomStylingStrategy(timeSignature),
        voicingOptions: {
          useInversions: false,
          useOpenVoicings: false,
          randomizeOctaves: false,
        },
        soundType: 'piano',
        measuresPerChord: urlState.measuresPerChord || 1,
      };
    }
    
    // No URL state, use random defaults
    const timeSignature = randomTimeSignature();
    return {
      progression: randomChordProgression(),
      key: randomKey(),
      tempo: randomTempo(),
      timeSignature,
      stylingStrategy: randomStylingStrategy(timeSignature),
      voicingOptions: {
        useInversions: false,
        useOpenVoicings: false,
        randomizeOctaves: false,
      },
      soundType: 'piano',
      measuresPerChord: 1,
    };
  });

  const openedStateRef = useRef(state);
  // Layout effects, here and for Back below: Back can come between the first paint and a later effect.
  useLayoutEffect(() => recordOpenedState(openedStateRef.current), [recordOpenedState]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [metronomeEnabled, setMetronomeEnabled] = useState(false);
  const { preferences: metronomePreferences, setPreferences: setMetronomePreferences } =
    useMetronomePreferences({
      storageKey: 'chords-metronome-prefs',
      timeSignature: state.timeSignature,
    });
  const [currentChordIndex, setCurrentChordIndex] = useState<number | null>(null);
  const [activeNoteGroups, setActiveNoteGroups] = useState<Set<string>>(new Set());
  const [lockedOptions, setLockedOptions] = useState<LockedOptions>({});
  const [loadingState, setLoadingState] = useState<LoadingState>({ isLoading: false, progress: 0, total: 0 });
  const [sampledPianoLoad, setSampledPianoLoad] = useState<SampledPianoLoadState>(
    IDLE_SAMPLED_PIANO_LOAD_STATE,
  );
  useSampledPianoPreload(state.soundType, setSampledPianoLoad);
  const [masterVolume, setMasterVolume] = useState(0.9);
  const [pianoVolume, setPianoVolume] = useState(0.9);
  const [metronomeVolume, setMetronomeVolume] = useState(0.75);
  const [playbackSettingsOpen, setPlaybackSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const currentLoopIdRef = useRef<number>(0);
  const metronomeEnabledRef = useRef(metronomeEnabled);
  const masterVolumeRef = useRef(masterVolume);
  const metronomeVolumeRef = useRef(metronomeVolume);
  const settingsButtonRef = useRef<HTMLButtonElement | null>(null);
  const exportButtonRef = useRef<HTMLButtonElement | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const isResponsiveLayout = useMediaQuery('(max-width:980px)');
  const metronomeSchedulerRef = useRef(new GridMetronomeScheduler());
  const metronomePrefsRef = useRef(metronomePreferences);
  const tempoRef = useRef(state.tempo);

  const [exportOpen, setExportOpen] = useState(false);

  // Helper function to generate styled chords
  const generateExpandedStyledChords = useCallback((currentState: ChordProgressionState): StyledChordNotes[] => {
    const chords = progressionToChordsInSongKey(currentState.progression.progression, currentState.key);
    const trebleVoicings = chords.map(chord => generateVoicing(chord, currentState.voicingOptions, 'treble'));
    const bassVoicings = chords.map(chord => generateVoicing(chord, currentState.voicingOptions, 'bass'));
    
    const styledChords = chords.map((chord, index) => 
      generateStyledChordNotes(chord, trebleVoicings[index], bassVoicings[index], currentState.stylingStrategy, currentState.timeSignature)
    );
    
    // Expand chords across multiple measures based on measuresPerChord
    const measuresPerChord = currentState.measuresPerChord || 1;
    const expandedStyledChords: StyledChordNotes[] = [];
    styledChords.forEach((styledChord) => {
      for (let i = 0; i < measuresPerChord; i++) {
        expandedStyledChords.push(styledChord);
      }
    });
    
    return expandedStyledChords;
  }, []);
  const exportAdapter = useMemo<ExportSourceAdapter>(() => ({
    id: 'chords',
    title: 'Export Chord Progression',
    fileBaseName: buildLabsDownloadFileName([state.key, state.progression.name, 'Chord Progression']),
    stems: [
      { id: 'treble', label: 'Treble', defaultSelected: true },
      { id: 'bass', label: 'Bass', defaultSelected: true },
    ],
    defaultFormat: 'wav',
    supportsFormat: (format) => ['midi', 'wav', 'mp3', 'ogg', 'flac'].includes(format),
    estimateDurationSeconds: (loopCount) => {
      const styled = generateExpandedStyledChords(state);
      const beatsPerLoop = styled.reduce((sum, measure) => {
        const trebleBeats = measure.trebleNotes.reduce((acc, item) => acc + chordDurationToBeats(item.duration), 0);
        const bassBeats = measure.bassNotes.reduce((acc, item) => acc + chordDurationToBeats(item.duration), 0);
        return sum + Math.max(trebleBeats, bassBeats);
      }, 0);
      return ((beatsPerLoop * loopCount) / Math.max(1, state.tempo)) * 60;
    },
    renderMidi: async ({ loopCount, selectedStemIds }) => {
      const includeTreble = selectedStemIds.length === 0 || selectedStemIds.includes('treble');
      const includeBass = selectedStemIds.length === 0 || selectedStemIds.includes('bass');
      const styled = generateExpandedStyledChords(state);
      const ticksPerQuarter = 480;
      const measureTicks = state.timeSignature.numerator * ticksPerQuarter;
      const events: MidiNoteEvent[] = [];
      for (let loopIndex = 0; loopIndex < loopCount; loopIndex += 1) {
        styled.forEach((measure, measureIndex) => {
          const loopOffset = loopIndex * styled.length * measureTicks;
          const measureStart = loopOffset + (measureIndex * measureTicks);
          if (includeTreble) {
            let cursor = measureStart;
            measure.trebleNotes.forEach((group) => {
              const durationTicks = Math.max(30, Math.round(chordDurationToBeats(group.duration) * ticksPerQuarter));
              group.notes.forEach((pitch) => {
                events.push({
                  midi: pitch,
                  startTick: cursor,
                  durationTicks,
                  velocity: 84,
                  channel: 0,
                });
              });
              cursor += durationTicks;
            });
          }
          if (includeBass) {
            let cursor = measureStart;
            measure.bassNotes.forEach((group) => {
              const durationTicks = Math.max(30, Math.round(chordDurationToBeats(group.duration) * ticksPerQuarter));
              group.notes.forEach((pitch) => {
                events.push({
                  midi: pitch,
                  startTick: cursor,
                  durationTicks,
                  velocity: 92,
                  channel: 1,
                });
              });
              cursor += durationTicks;
            });
          }
        });
      }
      const { buildSingleTrackMidi } = await import('../shared/music/midiBuilder');
      return buildSingleTrackMidi(events, state.tempo);
    },
    renderAudio: async ({ loopCount, selectedStemIds }) => {
      const { renderMidiEventsToAudioBuffer } = await import('../shared/music/midiAudioRender');
      const includeTreble = selectedStemIds.length === 0 || selectedStemIds.includes('treble');
      const includeBass = selectedStemIds.length === 0 || selectedStemIds.includes('bass');
      const styled = generateExpandedStyledChords(state);
      const ticksPerQuarter = 480;
      const measureTicks = state.timeSignature.numerator * ticksPerQuarter;
      const trebleEvents: MidiNoteEvent[] = [];
      const bassEvents: MidiNoteEvent[] = [];
      for (let loopIndex = 0; loopIndex < loopCount; loopIndex += 1) {
        styled.forEach((measure, measureIndex) => {
          const loopOffset = loopIndex * styled.length * measureTicks;
          const measureStart = loopOffset + (measureIndex * measureTicks);
          if (includeTreble) {
            let cursor = measureStart;
            measure.trebleNotes.forEach((group) => {
              const durationTicks = Math.max(30, Math.round(chordDurationToBeats(group.duration) * ticksPerQuarter));
              group.notes.forEach((pitch) => {
                trebleEvents.push({
                  midi: pitch,
                  startTick: cursor,
                  durationTicks,
                  velocity: 84,
                  channel: 0,
                });
              });
              cursor += durationTicks;
            });
          }
          if (includeBass) {
            let cursor = measureStart;
            measure.bassNotes.forEach((group) => {
              const durationTicks = Math.max(30, Math.round(chordDurationToBeats(group.duration) * ticksPerQuarter));
              group.notes.forEach((pitch) => {
                bassEvents.push({
                  midi: pitch,
                  startTick: cursor,
                  durationTicks,
                  velocity: 92,
                  channel: 1,
                });
              });
              cursor += durationTicks;
            });
          }
        });
      }
      const stems: Record<string, AudioBuffer> = {};
      if (trebleEvents.length > 0) {
        stems.treble = await renderMidiEventsToAudioBuffer(trebleEvents, { bpm: state.tempo });
      }
      if (bassEvents.length > 0) {
        stems.bass = await renderMidiEventsToAudioBuffer(bassEvents, { bpm: state.tempo });
      }
      const mixEvents = [...trebleEvents, ...bassEvents];
      const mix = await renderMidiEventsToAudioBuffer(mixEvents, { bpm: state.tempo });
      return { mix, stems };
    },
  }), [generateExpandedStyledChords, state]);

  useEffect(() => {
    metronomePrefsRef.current = metronomePreferences;
  }, [metronomePreferences]);

  useEffect(() => {
    tempoRef.current = state.tempo;
  }, [state.tempo]);

  useEffect(() => {
    metronomeSchedulerRef.current.configure(
      state.tempo,
      state.timeSignature,
      metronomePreferences,
      0,
    );
  }, [state.tempo, state.timeSignature, metronomePreferences]);

  useEffect(() => {
    metronomeEnabledRef.current = metronomeEnabled;
  }, [metronomeEnabled]);

  // Loaded when the metronome turns on: beat 1's click sounds late if Play has to load it first.
  useEffect(() => {
    if (!metronomeEnabled) return;
    void metronomeSchedulerRef.current
      .warm(getPlaybackEngine().getAudioContext(), metronomePreferences)
      .catch(() => undefined); // The first poll tries again.
  }, [metronomeEnabled, metronomePreferences]);

  useEffect(() => {
    masterVolumeRef.current = masterVolume;
  }, [masterVolume]);

  useEffect(() => {
    metronomeVolumeRef.current = metronomeVolume;
  }, [metronomeVolume]);

  useEffect(() => {
    const playbackEngine = getPlaybackEngine();
    playbackEngine.setVolume(Math.max(0, Math.min(1, masterVolume * pianoVolume)));
  }, [masterVolume, pianoVolume]);

  // Create playback update callback
  const createPlaybackCallback = useCallback((timeSignature: ChordProgressionState['timeSignature']) => {
    let startedAt = -1;
    return (positionInBeats: number, activeNotes: Map<number, ActiveNotes>, playing: boolean) => {
      if (!playing) {
        setIsPlaying(false);
        setCurrentChordIndex(null);
        setActiveNoteGroups(new Set());
        metronomeSchedulerRef.current.reset();
        return;
      }
      
      // Convert activeNotes map to Set<string> format expected by renderer
      const noteGroups = new Set<string>();
      
      activeNotes.forEach((notes, measureIndex) => {
        notes.treble.forEach(groupIndex => {
          noteGroups.add(`${measureIndex}:treble:${groupIndex}`);
        });
        notes.bass.forEach(groupIndex => {
          noteGroups.add(`${measureIndex}:bass:${groupIndex}`);
        });
      });
      
      // Calculate current chord index from current beat
      const beatsPerMeasure = timeSignature.numerator;
      const currentChordIdx = Math.floor(positionInBeats / beatsPerMeasure);

      if (metronomeEnabledRef.current) {
        const clock = getPlaybackEngine().getMetronomeClock();
        if (clock) {
          // Beat 1 moved after a slow start: its click plays again, with the chord.
          if (clock.startedAt !== startedAt) metronomeSchedulerRef.current.reset();
          startedAt = clock.startedAt;
          void metronomeSchedulerRef.current.pollTimeline(
            clock.context,
            clock.beats * (60 / tempoRef.current),
            metronomePrefsRef.current,
            Math.round(metronomeVolumeRef.current * masterVolumeRef.current * 100),
            0,
            document.hidden ? CHART_BACKGROUND_LOOK_AHEAD_SEC : CHART_LOOK_AHEAD_SEC,
            { trustFrozen: true, audioTime: clock.audioTime },
          );
        }
      } else {
        // Turned off mid-play: call off the clicks already queued.
        metronomeSchedulerRef.current.reset();
      }
      setCurrentChordIndex(currentChordIdx);
      // Runs every frame: a new but equal set would redraw the whole app each time, and on a slow
      // device that holds up the clicks and notes.
      setActiveNoteGroups((shown) =>
        shown.size === noteGroups.size && [...noteGroups].every((group) => shown.has(group)) ? shown : noteGroups,
      );
    };
  }, []);

  const handleRandomize = () => {
    analytics.trackEvent('randomize');
    const wasPlaying = isPlaying;
    const progressionChanged = !lockedOptions.progression;
    const playbackEngine = getPlaybackEngine();
    
    if (isPlaying) {
      playbackEngine.stop();
      setIsPlaying(false);
      setCurrentChordIndex(null);
      setActiveNoteGroups(new Set());
    }
    
    const updates: Partial<ChordProgressionState> = {};
    
    // Only randomize unlocked options
    if (!lockedOptions.progression) {
      updates.progression = randomChordProgression();
    }
    if (!lockedOptions.key) {
      updates.key = randomKey();
    }
    if (!lockedOptions.tempo) {
      updates.tempo = randomTempo();
    }
    if (!lockedOptions.timeSignature) {
      // If styling is locked, only randomize compatible time signatures
      if (lockedOptions.stylingStrategy) {
        const strategyConfig = CHORD_STYLING_STRATEGIES[state.stylingStrategy];
        const compatibleTimeSigs = strategyConfig.compatibleTimeSignatures;
        if (compatibleTimeSigs.length > 0) {
          const randomCompatibleTs = compatibleTimeSigs[Math.floor(Math.random() * compatibleTimeSigs.length)];
          updates.timeSignature = randomCompatibleTs;
        }
      } else {
        updates.timeSignature = randomTimeSignature();
      }
    }
    if (!lockedOptions.stylingStrategy) {
      const newTimeSig = updates.timeSignature || state.timeSignature;
      updates.stylingStrategy = randomStylingStrategy(newTimeSig);
    }
    
    // Always keep voicing options and sound type
    const newState = {
      ...state,
      ...updates,
      voicingOptions: state.voicingOptions,
      soundType: state.soundType,
    };
    
    setState(newState);
    // Sync to URL when randomizing
    syncToUrl(newState);
    
    // If playback was active and progression changed, restart immediately
    if (wasPlaying && progressionChanged) {
      // Use setTimeout with a small delay to ensure stop() fully completes
      // This prevents layered sounds from previous playback
      setTimeout(() => {
        const expandedStyledChords = generateExpandedStyledChords(newState);

        setIsPlaying(true);
        setCurrentChordIndex(null);
        setActiveNoteGroups(new Set());
        currentLoopIdRef.current = 0;

        playbackEngine.start(
          {
            styledChords: expandedStyledChords,
            tempo: newState.tempo,
            timeSignature: newState.timeSignature,
            soundType: newState.soundType,
          },
          createPlaybackCallback(newState.timeSignature)
        );
      }, 50);
    }
  };

  /** Change the song, and the music if it is playing. */
  const changeSong = useCallback((
    updates: Partial<ChordProgressionState>,
    onChanged?: (newState: ChordProgressionState) => void,
  ) => {
    const playbackEngine = getPlaybackEngine();
    
    setState(prevState => {
      const newState = {
        ...prevState,
        ...updates,
        voicingOptions: updates.voicingOptions !== undefined ? updates.voicingOptions : prevState.voicingOptions,
        soundType: updates.soundType !== undefined ? updates.soundType : prevState.soundType,
      };
      
      // If playback is active and settings that affect playback have changed,
      // handle updates dynamically based on the type of change
      if (isPlaying) {
        // Tempo changes should apply immediately
        if (updates.tempo !== undefined && updates.tempo !== prevState.tempo) {
          playbackEngine.setTempo(newState.tempo);
        }
        
        // Sound type changes apply immediately with crossfade
        if (updates.soundType !== undefined && updates.soundType !== prevState.soundType) {
          playbackEngine.setSoundType(updates.soundType);
        }
        
        // Other playback-affecting changes should wait for measure end
        const playbackAffectingKeys: (keyof ChordProgressionState)[] = [
          'progression', 'key', 'timeSignature', 'stylingStrategy', 'voicingOptions', 'measuresPerChord'
        ];
        const hasPlaybackChanges = playbackAffectingKeys.some(key => 
          updates[key] !== undefined && updates[key] !== prevState[key]
        );
        
        if (hasPlaybackChanges) {
          // Regenerate chords with new settings and update content (queued for measure boundary)
          const expandedStyledChords = generateExpandedStyledChords(newState);
          playbackEngine.updateContent(expandedStyledChords);
          
          // Handle time signature changes separately
          if (updates.timeSignature !== undefined && 
              (updates.timeSignature.numerator !== prevState.timeSignature.numerator ||
               updates.timeSignature.denominator !== prevState.timeSignature.denominator)) {
            playbackEngine.setTimeSignature(updates.timeSignature);
          }
        }
      }
      
      onChanged?.(newState);
      return newState;
    });
  }, [isPlaying, generateExpandedStyledChords]);

  const handleStateChange = useCallback(
    (updates: Partial<ChordProgressionState>) => changeSong(updates, syncToUrl),
    [changeSong, syncToUrl],
  );
  
  // Set up browser navigation listener
  useLayoutEffect(() => {
    return setupPopStateListener((urlState) => {
      if (urlState) changeSong(urlState);
    });
  }, [setupPopStateListener, changeSong]);

  useEffect(() => {
    if (state.soundType !== 'piano-sampled') return;
    const playbackEngine = getPlaybackEngine();
    if (playbackEngine.areSamplesLoaded()) return;
    let cancelled = false;
    const preload = async () => {
      playbackEngine.setSampleLoadingCallback((loaded, total) => {
        if (cancelled) return;
        setLoadingState({ isLoading: loaded < total, progress: loaded, total });
      });
      await playbackEngine.loadSamples();
      if (!cancelled) {
        setLoadingState({ isLoading: false, progress: 0, total: 0 });
      }
      playbackEngine.setSampleLoadingCallback(null);
    };
    void preload();
    return () => {
      cancelled = true;
      playbackEngine.setSampleLoadingCallback(null);
    };
  }, [state.soundType]);

  const handleLockChange = (option: keyof LockedOptions, locked: boolean) => {
    setLockedOptions({ ...lockedOptions, [option]: locked });
  };

  const chordsPlayStartRef = useRef<number>(0);

  const handlePlay = useCallback(async () => {
    const playbackEngine = getPlaybackEngine();
    
    if (isPlaying) {
      playbackEngine.stop();
      setIsPlaying(false);
      setCurrentChordIndex(null);
      setActiveNoteGroups(new Set());
      analytics.trackSessionEnd(chordsPlayStartRef.current);
      return;
    }

    // If using sampled piano, show loading state while samples load
    if (state.soundType === 'piano-sampled' && !playbackEngine.areSamplesLoaded()) {
      setLoadingState({ isLoading: true, progress: 0, total: 0 });
      
      // Set up progress callback
      playbackEngine.setSampleLoadingCallback((loaded, total) => {
        setLoadingState({ isLoading: true, progress: loaded, total });
      });
      
      // Load samples
      const loaded = await playbackEngine.loadSamples();
      
      // Clear loading callback
      playbackEngine.setSampleLoadingCallback(null);
      setLoadingState({ isLoading: false, progress: 0, total: 0 });
      
      if (!loaded) {
        console.warn('Failed to load piano samples');
        // Continue anyway - it will fall back to synth
      }
    }

    // Generate styled chords
    const expandedStyledChords = generateExpandedStyledChords(state);

    setIsPlaying(true);
    setCurrentChordIndex(null);
    setActiveNoteGroups(new Set());
    currentLoopIdRef.current = 0;
    chordsPlayStartRef.current = Date.now();
    analytics.trackEvent('playback_start', {
      key: state.key,
      progression_length: state.progression.progression.length,
    });

    if (metronomeEnabled) {
      metronomeSchedulerRef.current.reset();
      metronomeSchedulerRef.current.configure(
        state.tempo,
        state.timeSignature,
        metronomePreferences,
        0,
      );
    }

    // Start playback with new engine
    await playbackEngine.start(
      {
        styledChords: expandedStyledChords,
        tempo: state.tempo,
        timeSignature: state.timeSignature,
        soundType: state.soundType,
      },
      createPlaybackCallback(state.timeSignature)
    );
  }, [state, isPlaying, generateExpandedStyledChords, createPlaybackCallback, metronomeEnabled, metronomePreferences]);
  
  // Cleanup on unmount
  useEffect(() => {
    return () => {
      disposePlaybackEngine();
    };
  }, []);

  useEffect(() => {
    if (!isResponsiveLayout && sidebarOpen) {
      setSidebarOpen(false);
    }
  }, [isResponsiveLayout, sidebarOpen]);

  // Calculate loading progress percentage
  const loadingPercent = loadingState.total > 0 
    ? Math.round((loadingState.progress / loadingState.total) * 100) 
    : 0;

  const openExport = () => {
    setExportOpen(true);
    analytics.trackEvent('export_open');
  };

  const soundSelect = (
    <PlaybackSoundSelect
      appearance="chords"
      value={state.soundType}
      onChange={(soundType) => handleStateChange({ soundType })}
      sampledPianoLoad={sampledPianoLoad}
      aria-label="Chord sound"
      disabled={loadingState.isLoading}
      fullWidth={isResponsiveLayout}
    />
  );

  return (
    <div className="chords-app">
      <SkipToMain />
      <header className="chords-header">
        <h1>Chord Progression Generator</h1>
        {isResponsiveLayout ? (
          <button
            type="button"
            className="chords-customize-button"
            aria-haspopup="dialog"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(true)}
          >
            <span className="material-symbols-outlined" aria-hidden="true">
              tune
            </span>
            Customize
          </button>
        ) : null}
      </header>
      
      <main id="main" className="chords-main">
        {isResponsiveLayout ? (
          <Drawer
            anchor="right"
            open={sidebarOpen}
            onClose={() => setSidebarOpen(false)}
            slotProps={{
              paper: {
                className: 'chords-sidebar-drawer',
                role: 'dialog',
                'aria-label': 'Customize',
              },
            }}
          >
            <div className="chords-sidebar-drawer-header">
              <strong>Customize</strong>
              <IconButton
                aria-label="Close customization controls"
                onClick={() => setSidebarOpen(false)}
                size="small"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </IconButton>
            </div>
            <div className="chords-sidebar-drawer-content">
              <ManualControls
                state={state}
                lockedOptions={lockedOptions}
                onStateChange={(updates) => {
                  handleStateChange(updates);
                }}
                onLockChange={handleLockChange}
                onRandomize={handleRandomize}
                showSongValues={false}
              />
            </div>
          </Drawer>
        ) : (
          <aside className="chords-sidebar">
            <ManualControls
              state={state}
              lockedOptions={lockedOptions}
              onStateChange={(updates) => {
                handleStateChange(updates);
              }}
              onLockChange={handleLockChange}
              onRandomize={handleRandomize}
            />
          </aside>
        )}

        <div className="chords-main-content">
          <div className="chords-playback-controls">
            <button 
              onClick={handlePlay} 
              className="play-button"
              disabled={loadingState.isLoading}
              aria-label={loadingState.isLoading ? `Loading ${loadingPercent}%` : undefined}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                {loadingState.isLoading ? 'hourglass_empty' : isPlaying ? 'stop' : 'play_arrow'}
              </span>
              {loadingState.isLoading ? (
                <>
                  <span className="chords-play-loading-word">Loading</span> {loadingPercent}%
                </>
              ) : isPlaying ? 'Stop' : 'Play'}
            </button>
            {isResponsiveLayout ? (
              <>
                <button
                  type="button"
                  className="chords-randomize-button"
                  onClick={handleRandomize}
                >
                  <DiceIcon variant="multiple" size={20} />
                  Randomize
                </button>
                <ChordsSongStrip
                  state={state}
                  lockedOptions={lockedOptions}
                  onStateChange={handleStateChange}
                  onLockChange={handleLockChange}
                />
              </>
            ) : null}
            <MetronomeSplitControl
                  enabled={metronomeEnabled}
                  onToggle={() => setMetronomeEnabled((previous) => !previous)}
                  preferences={metronomePreferences}
                  onPreferencesChange={setMetronomePreferences}
                  timeSignature={state.timeSignature}
                  appearance="chords"
                  toggleClassName="chords-metronome-toggle"
                  toggleActiveClassName="active"
                />
            {isResponsiveLayout ? (
              <LabsMoreMenu
                triggerRef={moreButtonRef}
                triggerClassName="chords-settings-button"
                label="More"
                items={[
                  {
                    icon: <span className="material-symbols-outlined" aria-hidden="true">volume_up</span>,
                    label: 'Sound and volume',
                    onSelect: () => setPlaybackSettingsOpen(true),
                  },
                  {
                    icon: <span className="material-symbols-outlined" aria-hidden="true">download</span>,
                    label: 'Export…',
                    onSelect: openExport,
                  },
                ]}
              />
            ) : (
              <>
                <div className="sound-control">{soundSelect}</div>
                <AppTooltip title="Export">
                  <button
                    ref={exportButtonRef}
                    type="button"
                    className={`chords-settings-button ${exportOpen ? 'active' : ''}`}
                    onClick={openExport}
                    aria-label="Export progression"
                  >
                    <span className="material-symbols-outlined">download</span>
                  </button>
                </AppTooltip>
                <AppTooltip title="Playback settings">
                  <button
                    ref={settingsButtonRef}
                    type="button"
                    className={`chords-settings-button ${playbackSettingsOpen ? 'active' : ''}`}
                    onClick={() => setPlaybackSettingsOpen((previous) => !previous)}
                    aria-label="Playback settings"
                    aria-haspopup="dialog"
                    aria-expanded={playbackSettingsOpen}
                  >
                    <span className="material-symbols-outlined">tune</span>
                  </button>
                </AppTooltip>
              </>
            )}
            {exportOpen && (
              <Suspense fallback={null}>
                <SharedExportPopover
                  open={exportOpen}
                  onClose={() => setExportOpen(false)}
                  anchorEl={(isResponsiveLayout ? moreButtonRef : exportButtonRef).current}
                  adapter={exportAdapter}
                  persistKey="chords"
                />
              </Suspense>
            )}
            <AnchoredPopover
              open={playbackSettingsOpen}
              onClose={() => setPlaybackSettingsOpen(false)}
              anchorEl={(isResponsiveLayout ? moreButtonRef : settingsButtonRef).current}
              placement="bottom-end"
              paperClassName="chords-playback-settings-popover"
            >
              <div className="chords-playback-settings-menu">
                <Stack spacing={1.25} sx={{ p: 1.5, minWidth: 280 }}>
                  {isResponsiveLayout ? soundSelect : null}
                  <PlaybackVolumeRow
                    label="Master"
                    volume={Math.round(masterVolume * 100)}
                    muted={false}
                    onVolumeChange={(value) => setMasterVolume(value / 100)}
                    onMutedChange={() => {}}
                    aria-label="Master volume"
                  />
                  <PlaybackVolumeRow
                    label="Piano"
                    volume={Math.round(pianoVolume * 100)}
                    muted={false}
                    onVolumeChange={(value) => setPianoVolume(value / 100)}
                    onMutedChange={() => {}}
                    aria-label="Piano volume"
                  />
                  <PlaybackVolumeRow
                    label="Metronome"
                    volume={Math.round(metronomeVolume * 100)}
                    muted={false}
                    onVolumeChange={(value) => setMetronomeVolume(value / 100)}
                    onMutedChange={() => {}}
                    aria-label="Metronome volume"
                  />
                </Stack>
              </div>
            </AnchoredPopover>
          </div>
          <div className="chords-score">
            {/* On a desktop the side panel shows it. */}
            {isResponsiveLayout ? (
              <h2 className="chords-score-progression">
                {lockedOptions.progression ? (
                  <span className="material-symbols-outlined" role="img" aria-label="Locked">
                    lock
                  </span>
                ) : null}
                {state.progression.progression.join('–')}
              </h2>
            ) : null}
            <Suspense fallback={<div className="chords-score-loading" aria-busy="true">Loading score…</div>}>
              <ChordScoreRenderer
                state={state}
                currentChordIndex={currentChordIndex}
                activeNoteGroups={activeNoteGroups}
                isPlaying={isPlaying}
              />
            </Suspense>
          </div>
          
          <footer className="chords-footer">
            <span className="footer-attribution">
              Piano samples: &ldquo;Salamander Grand Piano&rdquo; by Alexander Holm, licensed under{' '}
              <a 
                href="https://creativecommons.org/licenses/by/3.0/" 
                target="_blank" 
                rel="noopener noreferrer"
              >
                CC BY 3.0
              </a>
            </span>
          </footer>
        </div>
      </main>
    </div>
  );
};

export default App;

