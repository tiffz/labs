import DiceIcon from '../../shared/components/DiceIcon';
import LabsSelect from '../../shared/components/LabsSelect';
import MusicValueStrip, {
  KeyCell,
  MusicValueAction,
  TempoCell,
} from '../../shared/components/music/MusicValueStrip';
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

/** Tempo, key and meter on a phone. A desktop has room for the full fields. */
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
  return (
    <MusicValueStrip label="Song settings" className="words-song-strip">
      <TempoCell
        bpm={bpm}
        onChange={onBpmChange}
        min={40}
        max={220}
        dropdownClassName="words-bpm-dropdown"
        sliderClassName="words-bpm-slider"
      >
        <MusicValueAction
          icon={<DiceIcon variant="single" size={20} />}
          onClick={onRandomizeBpm}
        >
          Random tempo
        </MusicValueAction>
      </TempoCell>

      <KeyCell
        songKey={songKey}
        onChange={onKeyChange}
        dropdownClassName="words-key-dropdown"
      >
        <MusicValueAction
          icon={<DiceIcon variant="single" size={20} />}
          onClick={onRandomizeKey}
        >
          Random key
        </MusicValueAction>
      </KeyCell>

      <LabsSelect
        className="music-value-cell"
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
    </MusicValueStrip>
  );
}
