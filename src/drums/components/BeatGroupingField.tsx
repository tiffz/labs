import React, { useEffect, useState } from 'react';
import type { TimeSignature } from '../types';
import AppTooltip from '../../shared/components/AppTooltip';
import {
  formatBeatGrouping,
  getDefaultBeatGrouping,
  parseBeatGrouping,
  validateBeatGrouping,
} from '../utils/timeSignatureUtils';

interface BeatGroupingFieldProps {
  timeSignature: TimeSignature;
  onTimeSignatureChange: (timeSignature: TimeSignature) => void;
  disabled?: boolean;
}

/** How a compound, asymmetric or /16 measure splits into beats, such as 3+3+2. */
const BeatGroupingField: React.FC<BeatGroupingFieldProps> = ({
  timeSignature,
  onTimeSignatureChange,
  disabled = false,
}) => {
  const [beatGroupingInput, setBeatGroupingInput] = useState<string>(() =>
    formatBeatGrouping(getDefaultBeatGrouping(timeSignature))
  );
  const [beatGroupingError, setBeatGroupingError] = useState<string>('');

  // Update beat grouping input when time signature changes
  useEffect(() => {
    const defaultGrouping = getDefaultBeatGrouping(timeSignature);
    setBeatGroupingInput(formatBeatGrouping(defaultGrouping));
    setBeatGroupingError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeSignature.numerator, timeSignature.denominator]);

  const handleBeatGroupingChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setBeatGroupingInput(value);
    // Clear error while typing
    setBeatGroupingError('');
  };

  const handleBeatGroupingBlur = () => {
    // Only validate on blur to avoid distracting the user while typing
    const parsed = parseBeatGrouping(beatGroupingInput);
    if (!parsed) {
      setBeatGroupingError('Invalid format. Use numbers separated by + (e.g., 3+3+2)');
      return;
    }

    if (!validateBeatGrouping(parsed, timeSignature)) {
      setBeatGroupingError(`Must add up to ${timeSignature.numerator}`);
      return;
    }

    // Valid grouping
    setBeatGroupingError('');
    onTimeSignatureChange({
      ...timeSignature,
      beatGrouping: parsed,
    });
  };

  return (
    <div className="beat-grouping-control-inline">
      <label htmlFor="beat-grouping-input" className="drums-beat-grouping-inline-label">
        Groups
      </label>
      <input
        id="beat-grouping-input"
        type="text"
        className={`beat-grouping-input ${beatGroupingError ? 'input-error' : ''}`}
        value={beatGroupingInput}
        onChange={handleBeatGroupingChange}
        onBlur={handleBeatGroupingBlur}
        disabled={disabled}
        placeholder="3+3+2"
        aria-label="Beat grouping"
        aria-invalid={beatGroupingError ? true : undefined}
        aria-describedby={beatGroupingError ? 'beat-grouping-error' : undefined}
        title={beatGroupingError || 'Enter beat grouping (e.g., 3+3+2)'}
      />
      <span className="beat-grouping-help">
        <AppTooltip
          interactive
          placement="bottom"
          popperClassName="drums-help-tooltip"
          title={
            <>
              <div className="tooltip-title">Beat Grouping</div>
              <div className="tooltip-content">
                <p>
                  <strong>Compound rhythms</strong> (ie: 6/8, 9/8, 12/8) are grouped into sets of 3 eighth
                  notes by default. For example, 12/8 defaults to 3+3+3+3.
                </p>
                <p>
                  <strong>Asymmetric rhythms</strong> (ie: 5/8, 7/8, 11/8) can have different groupings. For
                  example, 11/8 can be 3+3+3+2 or 2+3+3+3.
                </p>
                <p>You can adjust the grouping for any /8 or /16 time signature to create custom patterns.</p>
              </div>
              <a
                href="https://en.wikipedia.org/wiki/Additive_rhythm_and_divisive_rhythm#Additive_rhythm"
                target="_blank"
                rel="noopener noreferrer"
                className="tooltip-link"
              >
                Learn more about additive rhythm →
              </a>
            </>
          }
        >
          <button className="help-button" type="button" aria-label="Help for beat grouping">
            ?
          </button>
        </AppTooltip>
      </span>
      {beatGroupingError ? (
        <div id="beat-grouping-error" className="beat-grouping-error-message" role="alert">
          {beatGroupingError}
        </div>
      ) : null}
    </div>
  );
};

export default BeatGroupingField;
