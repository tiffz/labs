import React, { useRef } from 'react';
import './bpmInput.css';
import LabsDisclosureChevron from '../LabsDisclosureChevron';
import { useHoldToRepeat } from '../../hooks/useHoldToRepeat';

export interface NumericStepperFieldProps {
  /** Committed numeric value (arrow disabled state). */
  value: number;
  inputValue: string;
  onInputChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onInputFocus?: () => void;
  onInputBlur?: (event: React.FocusEvent<HTMLInputElement>) => void;
  onInputKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  inputAriaLabel: string;
  stepperAriaLabel: string;
  min: number;
  max: number;
  step?: number;
  /** Optional suffix rendered between the value and arrow buttons (e.g. "×"). */
  valueSuffix?: React.ReactNode;
  stepperClassName?: string;
  /** Apply one step in semitones/BPM units; parent clamps and updates state. */
  onBump: (delta: number) => void;
  incrementAriaLabel: string;
  decrementAriaLabel: string;
  disabled?: boolean;
  /** When true, press-and-hold on ▲/▼ repeats steps (tempo control). */
  enableHoldToStep?: boolean;
}

interface StepperArrowProps {
  label: string;
  disabled: boolean;
  hold: boolean;
  onStep: () => void;
  children: React.ReactNode;
}

/**
 * Steps on press, then repeats. Mouse events on purpose: a touch sends them only once it lifts, so
 * a tap is one step and a finger resting here while scrolling does nothing.
 */
function StepperArrow({ label, disabled, hold, onStep, children }: StepperArrowProps): React.ReactElement {
  const { start, stop } = useHoldToRepeat(onStep, { delayMs: 260, intervalMs: 70, disabled });
  const pressSteppedRef = useRef(false);
  const holdHandlers: React.ButtonHTMLAttributes<HTMLButtonElement> = {
    onMouseDown: (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      pressSteppedRef.current = true;
      onStep();
      start();
    },
    onMouseUp: stop,
    onMouseLeave: stop,
    // The menu can swallow the release.
    onContextMenu: stop,
  };

  return (
    <button
      type="button"
      className="shared-bpm-arrow"
      aria-label={label}
      disabled={disabled}
      {...(hold ? holdHandlers : {})}
      onClick={(event) => {
        // The press already stepped. A keyboard click (detail 0) has no press behind it, whatever an
        // earlier press that ended off the button left here.
        const pressStepped = pressSteppedRef.current && event.detail !== 0;
        pressSteppedRef.current = false;
        if (!pressStepped) onStep();
      }}
    >
      {children}
    </button>
  );
}

/**
 * Value + ▲▼ stepper row used inside {@link ./BpmInput.tsx} shells (`shared-bpm-stepper`, `shared-bpm-value`, `shared-bpm-arrows`).
 * BPM-agnostic chrome only — domain copy and clamping live in the parent.
 */
export function NumericStepperField({
  value,
  inputValue,
  onInputChange,
  onInputFocus,
  onInputBlur,
  onInputKeyDown,
  inputRef,
  inputMode = 'numeric',
  inputAriaLabel,
  stepperAriaLabel,
  min,
  max,
  step = 1,
  valueSuffix,
  stepperClassName,
  onBump,
  incrementAriaLabel,
  decrementAriaLabel,
  disabled = false,
  enableHoldToStep = false,
}: NumericStepperFieldProps): React.ReactElement {
  const incDisabled = disabled || value >= max;
  const decDisabled = disabled || value <= min;

  return (
    <div
      className={[
        'shared-bpm-stepper',
        valueSuffix ? 'has-value-suffix' : '',
        stepperClassName,
      ]
        .filter(Boolean)
        .join(' ')}
      role="group"
      aria-label={stepperAriaLabel}
    >
      <input
        ref={inputRef}
        className="shared-bpm-value"
        type="text"
        inputMode={inputMode}
        aria-label={inputAriaLabel}
        value={inputValue}
        onChange={onInputChange}
        onFocus={onInputFocus}
        onBlur={onInputBlur}
        onKeyDown={onInputKeyDown}
        disabled={disabled}
      />
      {valueSuffix ? (
        <span className="shared-bpm-value-suffix" aria-hidden>
          {valueSuffix}
        </span>
      ) : null}
      <div className="shared-bpm-arrows">
        <StepperArrow
          label={incrementAriaLabel}
          disabled={incDisabled}
          hold={enableHoldToStep}
          onStep={() => onBump(step)}
        >
          <LabsDisclosureChevron open />
        </StepperArrow>
        <StepperArrow
          label={decrementAriaLabel}
          disabled={decDisabled}
          hold={enableHoldToStep}
          onStep={() => onBump(-step)}
        >
          <LabsDisclosureChevron />
        </StepperArrow>
      </div>
    </div>
  );
}
