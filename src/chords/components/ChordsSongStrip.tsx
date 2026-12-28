import DiceIcon from '../../shared/components/DiceIcon';
import MusicValueStrip, {
  KeyCell,
  MusicValueAction,
  MusicValueCell,
  TempoCell,
} from '../../shared/components/music/MusicValueStrip';
import type { ChordProgressionState, LockedOptions } from '../types';
import { randomKey, randomTempo } from '../utils/randomization';
import {
  AVAILABLE_TIME_SIGNATURES,
  isSameTimeSignature,
  timeSignatureChange,
  timeSignatureRandomChange,
} from '../utils/timeSignatures';

type SongValue = 'tempo' | 'key' | 'timeSignature';

type ChordsSongStripProps = {
  state: ChordProgressionState;
  lockedOptions: LockedOptions;
  onStateChange: (updates: Partial<ChordProgressionState>) => void;
  onLockChange: (option: keyof LockedOptions, locked: boolean) => void;
};

/** Tempo, key and meter on a phone or tablet. On a desktop they sit in the side panel. */
export default function ChordsSongStrip({
  state,
  lockedOptions,
  onStateChange,
  onLockChange,
}: ChordsSongStripProps) {
  const { numerator, denominator } = state.timeSignature;

  /** What the dice and the lock beside each value do on a desktop, in words. */
  const actions = (
    option: SongValue,
    randomLabel: string,
    onRandomize: () => void
  ) => {
    const locked = Boolean(lockedOptions[option]);
    return (
      <>
        <MusicValueAction
          icon={<DiceIcon variant="single" size={20} />}
          onClick={onRandomize}
          disabled={locked}
        >
          {randomLabel}
        </MusicValueAction>
        <MusicValueAction
          icon={
            <span className="material-symbols-outlined" aria-hidden="true">
              {locked ? 'lock_open' : 'lock'}
            </span>
          }
          onClick={() => onLockChange(option, !locked)}
        >
          {locked ? 'Unlock' : 'Lock from randomizing'}
        </MusicValueAction>
      </>
    );
  };

  return (
    <MusicValueStrip label="Song settings" className="chords-song-strip">
      <TempoCell
        bpm={state.tempo}
        onChange={(tempo) =>
          onStateChange({ tempo: Math.max(20, Math.min(300, Math.round(tempo))) })
        }
        min={20}
        max={300}
        locked={lockedOptions.tempo}
        dropdownClassName="chords-bpm-dropdown"
        sliderClassName="chords-bpm-slider"
      >
        {actions('tempo', 'Random tempo', () =>
          onStateChange({ tempo: randomTempo() })
        )}
      </TempoCell>
      <KeyCell
        songKey={state.key}
        onChange={(key) => onStateChange({ key })}
        locked={lockedOptions.key}
        dropdownClassName="chords-key-dropdown"
      >
        {actions('key', 'Random key', () => onStateChange({ key: randomKey() }))}
      </KeyCell>
      <MusicValueCell
        name="Meter"
        spoken={`${numerator}/${denominator}`}
        value={`${numerator}/${denominator}`}
        locked={lockedOptions.timeSignature}
      >
        <div className="chords-meter-options" role="group" aria-label="Meter">
          {AVAILABLE_TIME_SIGNATURES.map((option) => {
            const active = isSameTimeSignature(option, state.timeSignature);
            return (
              <button
                key={`${option.numerator}/${option.denominator}`}
                type="button"
                className={`time-signature-tab ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => {
                  if (!active) onStateChange(timeSignatureChange(state, option));
                }}
              >
                {option.numerator}/{option.denominator}
              </button>
            );
          })}
        </div>
        {actions('timeSignature', 'Random meter', () =>
          onStateChange(timeSignatureRandomChange(state, lockedOptions))
        )}
      </MusicValueCell>
    </MusicValueStrip>
  );
}
