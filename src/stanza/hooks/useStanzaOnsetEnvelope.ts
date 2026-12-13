import { useEffect, useState } from 'react';
import { onsetEnvelope } from '../utils/stanzaBeatLane';

export type StanzaOnsetEnvelope = ReturnType<typeof onsetEnvelope>;

const ENVELOPE_SAMPLE_RATE = 22050;

/**
 * Onset envelope of a local upload, for the beat lane. Decodes once per blob.
 *
 * Decodes with an `OfflineAudioContext`, not a live `AudioContext`: it never plays, so it never
 * holds an output device, and it is garbage-collected with the buffer.
 *
 * Returns `null` while decoding, without a blob (YouTube), or when the browser cannot decode the
 * file. The lane then draws the grid alone — an empty envelope would read as silent audio.
 */
export function useStanzaOnsetEnvelope(blob: Blob | undefined, enabled: boolean): StanzaOnsetEnvelope | null {
  const [state, setState] = useState<{ blob: Blob; envelope: StanzaOnsetEnvelope | null } | null>(null);

  useEffect(() => {
    if (!enabled || !blob || state?.blob === blob) return;
    let cancelled = false;
    void (async () => {
      let envelope: StanzaOnsetEnvelope | null = null;
      try {
        const bytes = await blob.arrayBuffer();
        const ctx = new OfflineAudioContext(1, 1, ENVELOPE_SAMPLE_RATE);
        const decoded = await ctx.decodeAudioData(bytes);
        envelope = onsetEnvelope(decoded.getChannelData(0), decoded.sampleRate);
      } catch (err) {
        console.warn('[Stanza] Beat lane could not decode audio; showing the grid only', err);
      }
      if (!cancelled) setState({ blob, envelope });
    })();
    return () => {
      cancelled = true;
    };
  }, [blob, enabled, state?.blob]);

  return state && state.blob === blob ? state.envelope : null;
}
