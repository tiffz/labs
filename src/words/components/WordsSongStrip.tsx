import { useRef, useState } from 'react';
import AnchoredPopover from '../../shared/components/AnchoredPopover';
import DiceIcon from '../../shared/components/DiceIcon';
import LabsDisclosureChevron from '../../shared/components/LabsDisclosureChevron';
import LabsSelect from '../../shared/components/LabsSelect';
import BpmInput from '../../shared/components/music/BpmInput';
import { KeyInputPicker } from '../../shared/components/music/KeyInputPicker';
import { formatSongKeyButtonLabel } from '../../shared/music/songKeyFormat';
import type { WordsPlaybackRailProps } from './WordsPlaybackRail';

type WordsSongStripProps = Pick<
  WordsPlaybackRailProps,
  | 'bpm'
  | 'onBpmChange'
  | 'onRandomizeBpm'
  | 'songKey'
  | 'onKeyChange'
  | 'onRandomizeKey'
  | 'timeSignature'
  | 'timeSignatureOptions'
  | 'onTimeSignatureChange'
>;

/**
 * Tempo, key and meter on a phone: three equal cells that show a value and open its picker.
 *
 * The steppers, ½× and 2×, and dice that sit beside these values on a desktop live in the pickers
 * here, where there is room to tap them.
 */
export default function WordsSongStrip({
  bpm,
  onBpmChange,
  onRandomizeBpm,
  songKey,
  onKeyChange,
  onRandomizeKey,
  timeSignature,
  timeSignatureOptions,
  onTimeSignatureChange,
}: WordsSongStripProps) {
  const tempoRef = useRef<HTMLButtonElement | null>(null);
  const keyRef = useRef<HTMLButtonElement | null>(null);
  const [openPicker, setOpenPicker] = useState<'tempo' | 'key' | null>(null);
  const close = () => setOpenPicker(null);
  const keyLabel = formatSongKeyButtonLabel(songKey);

  return (
    <div className="words-song-strip" role="group" aria-label="Song settings">
      <button
        ref={tempoRef}
        type="button"
        className="words-song-cell"
        aria-label={`Tempo, ${bpm} bpm`}
        aria-haspopup="dialog"
        aria-expanded={openPicker === 'tempo'}
        onClick={() => setOpenPicker('tempo')}
      >
        <span>
          {bpm} <span className="words-song-cell-unit">bpm</span>
        </span>
        <LabsDisclosureChevron open={openPicker === 'tempo'} />
      </button>
      <AnchoredPopover
        open={openPicker === 'tempo'}
        anchorEl={() => tempoRef.current}
        onClose={close}
        paperClassName="words-song-picker"
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Tempo' } }}
      >
        <BpmInput
          value={bpm}
          onChange={onBpmChange}
          min={40}
          max={220}
          layout="block"
          presetPanel="inline"
          className="words-song-tempo-input"
          dropdownClassName="words-bpm-dropdown"
          sliderClassName="words-bpm-slider"
        />
        <button
          type="button"
          className="words-menu-item"
          onClick={onRandomizeBpm}
        >
          <DiceIcon variant="single" size={20} />
          Random tempo
        </button>
      </AnchoredPopover>

      <button
        ref={keyRef}
        type="button"
        className="words-song-cell"
        aria-label={`Key, ${keyLabel}`}
        aria-haspopup="dialog"
        aria-expanded={openPicker === 'key'}
        onClick={() => setOpenPicker('key')}
      >
        <span>{keyLabel}</span>
        <LabsDisclosureChevron open={openPicker === 'key'} />
      </button>
      <KeyInputPicker
        open={openPicker === 'key'}
        anchorEl={keyRef.current}
        onClose={close}
        value={songKey}
        onChange={onKeyChange}
        dropdownClassName="words-key-dropdown"
        footer={
          <button
            type="button"
            className="words-menu-item"
            onClick={onRandomizeKey}
          >
            <DiceIcon variant="single" size={20} />
            Random key
          </button>
        }
      />

      <LabsSelect
        className="words-song-cell"
        aria-label="Meter"
        value={`${timeSignature.numerator}/${timeSignature.denominator}`}
        onChange={(event) => {
          const [numerator, denominator] = event.target.value
            .split('/')
            .map(Number);
          onTimeSignatureChange({ numerator, denominator });
        }}
      >
        {timeSignatureOptions.map(({ numerator, denominator }) => (
          <option
            key={`${numerator}/${denominator}`}
            value={`${numerator}/${denominator}`}
          >
            {numerator}/{denominator}
          </option>
        ))}
      </LabsSelect>
    </div>
  );
}
