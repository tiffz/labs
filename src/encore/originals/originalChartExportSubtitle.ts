import { formatTimeSignatureDisplay } from '../../shared/music/timeSignaturePresets';
import { originalSongTimeSignature, type EncoreOriginalSong } from './types';

export function originalChartExportSubtitle(song: EncoreOriginalSong): string {
  return `Key: ${song.key} · ${formatTimeSignatureDisplay(originalSongTimeSignature(song))} · ${song.tempo} BPM`;
}
