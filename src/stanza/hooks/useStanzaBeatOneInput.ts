import { useState, type ChangeEvent } from 'react';
import { parseNumericFieldDraft } from '../../shared/components/music/numericFieldDraftUtils';
import { clampBeatOneOffsetSec } from '../utils/stanzaMetronome';

/**
 * Text state for a "Beat 1 (ms)" box. The rail, Detect tempo and Tap tempo all show one.
 *
 * While the box has focus the text is the user's own. Outside it, the text follows `offsetSec`.
 * The rail saves while you type, and writing the saved number back into the box moved the cursor
 * ("0504" became "504") and refilled a box you had just cleared.
 *
 * `onOffsetChange` only ever gets a value inside {@link clampBeatOneOffsetSec}'s range. Blank or
 * half-typed text puts back the value the box had when you clicked in, like the BPM box.
 */
export function useStanzaBeatOneInput(opts: {
  offsetSec: number;
  bpm: number;
  /** Length of the song or section Beat 1 is measured in; 0 while unknown. */
  scopeLengthSec: number;
  onOffsetChange: (offsetSec: number) => void;
}) {
  const { offsetSec, bpm, scopeLengthSec, onOffsetChange } = opts;
  const [edit, setEdit] = useState<{ text: string; startSec: number } | null>(null);
  const shown = String(Math.round(offsetSec * 1000));

  return {
    value: edit?.text ?? shown,
    onFocus: () => setEdit({ text: shown, startSec: offsetSec }),
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const text = event.target.value;
      const startSec = edit?.startSec ?? offsetSec;
      setEdit({ text, startSec });
      const ms = parseNumericFieldDraft(text);
      const next = ms == null ? startSec : clampBeatOneOffsetSec(Math.round(ms) / 1000, bpm, scopeLengthSec);
      if (next !== offsetSec) onOffsetChange(next);
    },
    onBlur: () => setEdit(null),
  };
}
