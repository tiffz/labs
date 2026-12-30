import { useContext } from 'react';
import type { UseChartChordPlaybackResult } from '../../../shared/hooks/useChartChordPlayback';
import { OriginalsChartPlaybackContext } from './originalsChartPlaybackContextStore';

export function useOptionalOriginalsChartPlayback(): UseChartChordPlaybackResult | null {
  return useContext(OriginalsChartPlaybackContext);
}
