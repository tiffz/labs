/**
 * URL state synchronization for Chord Progression Generator
 * Syncs progression, key, tempo, time signature, and styling to URL parameters
 */

import { useCallback, useRef } from 'react';
import type {
  ChordProgressionState,
  Key,
  ChordStylingStrategy,
} from '../types';
import { COMMON_CHORD_PROGRESSIONS } from '../data/chordProgressions';
import { CHORD_STYLING_STRATEGIES } from '../data/chordStylingStrategies';
import { ALL_KEYS } from '../utils/randomization';
import {
  cancelPendingHistoryUpdates,
  flushPendingHistoryUpdates,
  getHistoryUpdateStrategy,
  throttledReplaceState,
  throttledPushState,
} from '../../shared/utils/urlHistory';
import { subscribeToPopState } from '../../shared/utils/urlRouting';
import {
  needsNumeralsMark,
  NUMERALS_MARK,
  NUMERALS_PARAM,
  parseProgressionText,
  readUnmarkedNumerals,
} from '../../shared/music/chordProgressionText';

/**
 * Parse URL parameters into app state
 */
function parseUrlParams(): Partial<ChordProgressionState> | null {
  const params = new URLSearchParams(window.location.search);

  const result: Partial<ChordProgressionState> = {};

  // Parse progression
  const progressionParam = params.get('progression');
  const progressionTextParam = params.get('progressionText');
  if (progressionParam) {
    const progression = COMMON_CHORD_PROGRESSIONS.find(
      (p) => p.name === progressionParam
    );
    if (progression) {
      result.progression = progression;
    }
  }

  // Parse key
  const keyParam = params.get('key');
  if (keyParam && ALL_KEYS.includes(keyParam as Key)) {
    result.key = keyParam as Key;
  }

  // Parse custom progression text (supports roman numerals or chord symbols).
  if (progressionTextParam) {
    const parsed = parseProgressionText(
      params.get(NUMERALS_PARAM) === NUMERALS_MARK
        ? progressionTextParam
        : readUnmarkedNumerals(progressionTextParam),
      (result.key ?? 'C') as Key
    );
    if (parsed.isValid && parsed.romanNumerals.length >= 2) {
      result.progression = {
        name: 'Custom progression',
        progression: parsed.romanNumerals,
      };
      if (parsed.inferredKey) {
        result.key = parsed.inferredKey;
      }
    }
  }

  // Parse tempo
  const tempoParam = params.get('tempo');
  if (tempoParam) {
    const tempo = parseInt(tempoParam, 10);
    if (!isNaN(tempo) && tempo >= 20 && tempo <= 300) {
      result.tempo = tempo;
    }
  }

  // Parse time signature (format: "4/4")
  const timeSigParam = params.get('time');
  if (timeSigParam) {
    const parts = timeSigParam.split('/');
    if (parts.length === 2) {
      const numerator = parseInt(parts[0], 10);
      const denominator = parseInt(parts[1], 10);
      if (!isNaN(numerator) && !isNaN(denominator) && denominator > 0) {
        result.timeSignature = { numerator, denominator };
      }
    }
  }

  // Parse styling strategy
  const stylingParam = params.get('styling');
  if (stylingParam && stylingParam in CHORD_STYLING_STRATEGIES) {
    result.stylingStrategy = stylingParam as ChordStylingStrategy;
  }

  // Parse measures per chord
  const measuresPerChordParam = params.get('measuresPerChord');
  if (measuresPerChordParam) {
    const measuresPerChord = parseInt(measuresPerChordParam, 10);
    if (
      !isNaN(measuresPerChord) &&
      measuresPerChord >= 1 &&
      measuresPerChord <= 4
    ) {
      result.measuresPerChord = measuresPerChord;
    }
  }

  return Object.keys(result).length > 0 ? result : null;
}

const DEBOUNCE_MS = 800;
const REPLACE_DEBOUNCE_PARAMS = new Set(['tempo']);

const SONG_PARAMS = [
  'progression',
  'progressionText',
  NUMERALS_PARAM,
  'key',
  'tempo',
  'time',
  'styling',
  'measuresPerChord',
];

/** Whatever else is in the address, such as `debug` or a campaign tag. Not ours to drop. */
function otherParams(): string {
  const params = new URLSearchParams(window.location.search);
  for (const name of SONG_PARAMS) params.delete(name);
  return params.toString();
}

function buildUrl(state: ChordProgressionState): string {
  const params: string[] = [];

  if (state.progression?.name) {
    const isPreset = COMMON_CHORD_PROGRESSIONS.some(
      (p) => p.name === state.progression.name
    );
    if (isPreset) {
      params.push(`progression=${encodeURIComponent(state.progression.name)}`);
    } else if (state.progression.progression.length > 0) {
      const text = state.progression.progression.join('–');
      params.push(`progressionText=${encodeURIComponent(text)}`);
      if (needsNumeralsMark(text)) params.push(`${NUMERALS_PARAM}=${NUMERALS_MARK}`);
    }
  }

  if (state.key) {
    params.push(`key=${encodeURIComponent(state.key)}`);
  }

  if (state.tempo) {
    params.push(`tempo=${state.tempo}`);
  }

  if (state.timeSignature) {
    const timeSigString = `${state.timeSignature.numerator}/${state.timeSignature.denominator}`;
    params.push(`time=${encodeURIComponent(timeSigString)}`);
  }

  if (state.stylingStrategy) {
    params.push(`styling=${encodeURIComponent(state.stylingStrategy)}`);
  }

  if (state.measuresPerChord && state.measuresPerChord !== 1) {
    params.push(`measuresPerChord=${state.measuresPerChord}`);
  }

  const others = otherParams();
  if (others) params.push(others);

  return params.length > 0
    ? `${window.location.pathname}?${params.join('&')}`
    : window.location.pathname;
}

/**
 * Custom hook to sync app state with URL parameters
 */
export function useUrlState() {
  const lastPushTimeRef = useRef(0);

  const getInitialState =
    useCallback((): Partial<ChordProgressionState> | null => {
      return parseUrlParams();
    }, []);

  /**
   * Put the song the page opened with in its address. A page opened without a song picks one at
   * random, and an address without it has nothing for Back to return to. Written at once: after a
   * reload, Back can come before a delayed write, which would then rename the entry it went to.
   */
  const recordOpenedState = useCallback((state: ChordProgressionState): void => {
    throttledReplaceState(buildUrl(state));
    flushPendingHistoryUpdates();
  }, []);

  /**
   * Sync current state to URL. Uses pushState to support back/forward navigation,
   * with a debounce window so rapid changes (e.g. typing tempo) don't flood history.
   */
  const syncToUrl = useCallback((state: ChordProgressionState): void => {
    const newUrl = buildUrl(state);
    const currentUrl = window.location.pathname + window.location.search;
    const now = Date.now();
    const strategy = getHistoryUpdateStrategy({
      currentUrl,
      newUrl,
      now,
      lastPushTime: lastPushTimeRef.current,
      debounceMs: DEBOUNCE_MS,
      replaceDebounceParams: REPLACE_DEBOUNCE_PARAMS,
    });

    if (strategy === 'skip') {
      // The address is already right. A write still waiting would make it wrong.
      cancelPendingHistoryUpdates();
      return;
    }
    if (strategy === 'replace') {
      throttledReplaceState(newUrl);
    } else {
      throttledPushState(newUrl);
      lastPushTimeRef.current = now;
    }
  }, []);

  /**
   * Listen for browser back/forward navigation
   */
  const setupPopStateListener = useCallback(
    (onStateChange: (state: Partial<ChordProgressionState> | null) => void) => {
      const handlePopState = () => {
        const newState = parseUrlParams();
        // The address leaves out one measure per chord, so a missing one means 1.
        onStateChange(newState && { measuresPerChord: 1, ...newState });
      };

      return subscribeToPopState(handlePopState);
    },
    []
  );

  return {
    getInitialState,
    recordOpenedState,
    syncToUrl,
    setupPopStateListener,
  };
}
