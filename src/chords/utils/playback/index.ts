/**
 * Playback System - Public API
 * 
 * This module provides a robust, modular playback system with:
 * - Sample-accurate timing using Web Audio API
 * - Multi-track support for layered instruments
 * - Live editing capabilities
 * - Pluggable instrument architecture
 * - Sampled piano with real piano sounds
 */

// Main engine
export { 
  getPlaybackEngine, 
  disposePlaybackEngine,
  type PlaybackUpdateCallback,
  type SampleLoadingCallback,
} from './playbackEngine';

// Transport

// Track

// Instruments
export { 
  type Instrument, 
  type PlayNoteParams, 
  type WaveformType,
  type SampleLoadingState,
} from '../../../shared/playback/instruments';

// Types
export type { 
  NoteEvent, 
  NoteParams, 
  ScheduledNote, 
  ActiveNotes,
  PlaybackConfig,
  PendingChanges,
  PlaybackStateCallback 
} from './types';
