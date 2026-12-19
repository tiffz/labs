import { useEffect, useState } from 'react';

import {
  clearStanzaLocalMainDecodeCache,
  getStanzaLocalMainDecodedBuffer,
} from '../audio/stanzaLocalMainDecodeCache';

/**
 * Decodes the local main blob once per media identity so transport can trust
 * {@link AudioBuffer.duration} when HTML5 metadata is short (common VBR MP3).
 *
 * Shares the decode cache with transpose playback (`getStanzaLocalMainDecodedBuffer`).
 */
export function useStanzaLocalDecodedDuration(opts: {
  enabled: boolean;
  mediaKey: string;
  blob: Blob | null | undefined;
  mediaUrl: string | null;
  title: string;
  isVideo: boolean;
}): number {
  const { enabled, mediaKey, blob, mediaUrl, title, isVideo } = opts;
  // Tagged with the file it measured. A bare number outlived its file: after a song switch it still
  // said the old length until the new decode finished, the transport grew to it, and the clock is
  // grow-only — so Unwritten (3:45) kept Michael Jackson's 4:41 and "Loop whole song" never wrapped.
  const [measured, setMeasured] = useState<{ key: string; durationSec: number } | null>(null);

  useEffect(() => {
    if (!enabled || !mediaKey || !blob || !mediaUrl) return;

    let cancelled = false;
    void (async () => {
      try {
        const buf = await getStanzaLocalMainDecodedBuffer({
          mediaKey,
          blob,
          title: title || 'Stanza track',
          mediaUrl,
          isVideo,
        });
        if (cancelled) return;
        const d = buf.duration;
        setMeasured({ key: mediaKey, durationSec: Number.isFinite(d) && d > 0 ? d : 0 });
      } catch (err) {
        if (!cancelled) {
          console.warn('[stanza] local duration decode failed', err);
          setMeasured({ key: mediaKey, durationSec: 0 });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, mediaKey, blob, mediaUrl, title, isVideo]);

  useEffect(() => {
    return () => {
      clearStanzaLocalMainDecodeCache(mediaKey || undefined);
    };
  }, [mediaKey]);

  // Derived, not stored: a measurement of another file, or of this file while disabled, is no answer.
  return enabled && measured != null && measured.key === mediaKey ? measured.durationSec : 0;
}
