import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import AnchoredPopover from '../AnchoredPopover';
import { COMMON_BPMS, DEFAULT_BPM_MAX, DEFAULT_BPM_MIN } from '../../music/musicInputConstants';
import AppSlider from '../AppSlider';
import { NumericStepperField } from './NumericStepperField';
import { parseNumericFieldDraft } from './numericFieldDraftUtils';
import { buildSliderMilestones, pickBpmSliderMilestones } from './sliderMilestoneUtils';
import SliderMilestoneLabels from './sliderMilestoneLabels';
import {
  musicInputRootClass,
  type MusicInputAppearance,
} from './musicInputAppearance';
import './bpmInput.css';

interface BpmInputProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  appearance?: MusicInputAppearance;
  /** `inline` keeps the shell only as wide as the stepper; `block` fills the row (default). */
  layout?: 'inline' | 'block';
  /**
   * Where the slider + presets render.
   * - `popover` (default): behind a focus-triggered `AnchoredPopover` (portable toolbar use).
   * - `inline`: as a panel body directly under the stepper, no popover of its own — use this
   *   when embedding inside another popover/menu (e.g. a chip) so you never nest popovers.
   *   See SHARED_UI_CONVENTIONS § Embedding a control inside a chip or menu.
   */
  presetPanel?: 'popover' | 'inline';
  disabled?: boolean;
  showRandomize?: boolean;
  showPresetDropdown?: boolean;
  showRateActions?: boolean;
  leadingActions?: React.ReactNode;
  trailingActions?: React.ReactNode;
  randomizeLabel?: string;
  dropdownClassName?: string;
  dropdownOffsetPx?: number;
  sliderClassName?: string;
  /** Where the preset popover anchors horizontally (`right` keeps the rail readable). */
  presetPanelHorizontal?: 'left' | 'right';
  /**
   * Decimal places kept and shown (trailing zeros trimmed). Default 0 rounds to whole BPM.
   * Raise it where a whole BPM is too coarse — a metronome laid over a 4-minute recording.
   */
  fractionDigits?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, fractionDigits: number): number {
  const scale = 10 ** fractionDigits;
  return Math.round(value * scale) / scale;
}

function formatBpm(value: number, fractionDigits: number): string {
  return String(roundTo(value, fractionDigits));
}

/**
 * Shared tempo input with stepper, slider, and optional preset menu.
 */
const BpmInput: React.FC<BpmInputProps> = ({
  value,
  onChange,
  min = DEFAULT_BPM_MIN,
  max = DEFAULT_BPM_MAX,
  step = 1,
  className,
  appearance = 'default',
  layout = 'block',
  presetPanel = 'popover',
  disabled = false,
  showRandomize = false,
  showPresetDropdown = true,
  showRateActions = true,
  leadingActions,
  trailingActions,
  randomizeLabel = 'Random',
  dropdownClassName,
  dropdownOffsetPx,
  sliderClassName,
  presetPanelHorizontal = 'left',
  fractionDigits = 0,
}) => {
  // Typed and stepped values keep full precision at the default, as they always have.
  const roundEntry = (v: number): number => (fractionDigits > 0 ? roundTo(v, fractionDigits) : v);
  const isInlinePanel = presetPanel === 'inline';
  const [draft, setDraft] = useState(String(value));
  const [isEditing, setIsEditing] = useState(false);
  const [isPresetOpen, setIsPresetOpen] = useState(false);
  const anchorRef = React.useRef<HTMLDivElement | null>(null);
  const dropdownPaperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const suppressPresetOpenOnFocusRef = useRef(false);
  const valueRef = useRef(value);
  /** Characters right of the cursor when an arrow key steps the tempo; see `bumpFromKeyboard`. */
  const caretFromEndRef = useRef<number | null>(null);
  const presets = useMemo(() => COMMON_BPMS.filter((candidate) => candidate >= min && candidate <= max), [max, min]);
  const filteredPresets = useMemo(() => presets, [presets]);
  const sliderMarkValues = useMemo(() => {
    const majorMilestones = [20, 50, 100, 150, 200, 300];
    const rawMarks = [...majorMilestones, min, max]
      .filter((mark) => mark >= min && mark <= max);
    return Array.from(new Set(rawMarks)).sort((a, b) => a - b);
  }, [max, min]);
  const sliderMarks = useMemo(
    () => sliderMarkValues.map((mark) => ({ value: mark })),
    [sliderMarkValues]
  );
  const milestoneLabels = useMemo(() => {
    return buildSliderMilestones(pickBpmSliderMilestones(min, max), min, max);
  }, [max, min]);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    if (isEditing) return;
    setDraft(formatBpm(value, fractionDigits));
  }, [fractionDigits, isEditing, value]);

  const commit = (raw: string): void => {
    const parsed = parseNumericFieldDraft(raw);
    if (parsed === null) {
      setDraft(formatBpm(value, fractionDigits));
      return;
    }
    const next = roundEntry(clamp(parsed, min, max));
    setDraft(fractionDigits > 0 ? formatBpm(next, fractionDigits) : String(next));
    if (next !== value) {
      onChange(next);
    }
  };

  const bump = (delta: number): void => {
    const next = roundEntry(clamp(valueRef.current + delta, min, max));
    onChange(next);
    setDraft(fractionDigits > 0 ? formatBpm(next, fractionDigits) : String(next));
  };

  // The browser puts the cursor at the end when the text is replaced. Counting from the right keeps
  // it on the same digit when 99 becomes 100.
  const bumpFromKeyboard = (delta: number, input: HTMLInputElement): void => {
    caretFromEndRef.current = input.value.length - (input.selectionStart ?? input.value.length);
    bump(delta);
  };

  useLayoutEffect(() => {
    const fromEnd = caretFromEndRef.current;
    caretFromEndRef.current = null;
    const input = inputRef.current;
    if (fromEnd == null || !input || document.activeElement !== input) return;
    const at = Math.max(0, input.value.length - fromEnd);
    input.setSelectionRange(at, at);
  }, [draft]);

  const isInsidePresetPanel = (target: Node): boolean => {
    if (dropdownPaperRef.current?.contains(target)) return true;
    if (target instanceof Element && target.closest('.shared-bpm-dropdown')) return true;
    return false;
  };

  const dismissPresetPanel = (): void => {
    suppressPresetOpenOnFocusRef.current = true;
    setIsPresetOpen(false);
    setIsEditing(false);
  };

  const restoreInputFocusAfterDismiss = (): void => {
    suppressPresetOpenOnFocusRef.current = true;
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const closePresetPanelFromPopover = (): void => {
    dismissPresetPanel();
    restoreInputFocusAfterDismiss();
  };

  const handlePresetPanelKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePresetPanelFromPopover();
    }
  };

  useEffect(() => {
    if (!isPresetOpen) return;

    const handlePointerDownOutside = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (anchorRef.current?.contains(target)) return;
      if (isInsidePresetPanel(target)) return;
      dismissPresetPanel();
      inputRef.current?.blur();
    };

    if (isInlinePanel) return;
    document.addEventListener('pointerdown', handlePointerDownOutside, true);
    return () => document.removeEventListener('pointerdown', handlePointerDownOutside, true);
  }, [isPresetOpen, isInlinePanel]);

  // The slider + presets body, shared by the popover (default) and inline (embedded) modes.
  const pickerPanel = (
    <div className="shared-bpm-dropdown-list" aria-label="Common BPM options">
      <div className="shared-bpm-slider-wrap">
        <AppSlider
          className={['shared-bpm-slider', sliderClassName].filter(Boolean).join(' ')}
          min={min}
          max={max}
          step={step}
          value={Math.round(value)}
          marks={sliderMarks}
          aria-label="Tempo slider"
          onChange={(event) => {
            const next = clamp(Number(event.target.value), min, max);
            onChange(next);
            setDraft(String(next));
          }}
        />
        <SliderMilestoneLabels milestones={milestoneLabels} />
      </div>
      <div className="shared-bpm-presets-section">
        <span className="shared-bpm-presets-label">Common BPMs</span>
        <div className="shared-bpm-presets-row" role="group" aria-label="Common BPM presets">
          {filteredPresets.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`shared-bpm-preset-chip ${Math.round(value) === preset ? 'active' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChange(preset);
                setDraft(String(preset));
                setIsEditing(false);
                setIsPresetOpen(false);
                if (!isInlinePanel) inputRef.current?.blur();
              }}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <div
      className={[
        musicInputRootClass('bpm', appearance),
        layout === 'inline' ? 'shared-bpm-input--inline' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="shared-bpm-dropdown-anchor" ref={anchorRef}>
        <div className="shared-bpm-main-row">
          <div className={`shared-bpm-shell ${isEditing ? 'is-editing' : 'is-idle'}`}>
            {leadingActions ? (
              <div className="shared-bpm-leading-actions">{leadingActions}</div>
            ) : null}
            <NumericStepperField
              value={value}
              inputValue={draft}
              onInputChange={(event) => {
                caretFromEndRef.current = null;
                setDraft(event.target.value);
              }}
              onInputFocus={() => {
                if (disabled) return;
                setDraft(formatBpm(value, fractionDigits));
                setIsEditing(true);
                // Inline mode shows the panel always, so focus must not open a second popover.
                if (showPresetDropdown && !isInlinePanel && !suppressPresetOpenOnFocusRef.current) {
                  setIsPresetOpen(true);
                }
                suppressPresetOpenOnFocusRef.current = false;
              }}
              onInputBlur={(event) => {
                if (disabled) return;
                commit(draft);
                const nextTarget = event.relatedTarget;
                const movingIntoDropdown =
                  nextTarget instanceof Node && isInsidePresetPanel(nextTarget);
                setIsEditing(movingIntoDropdown);
                // Only close on blur — never reopen (focus handler opens the panel).
                if (!movingIntoDropdown) {
                  setIsPresetOpen(false);
                }
              }}
              inputRef={inputRef}
              disabled={disabled}
              onInputKeyDown={(event) => {
                if (disabled) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commit(draft);
                  setIsEditing(false);
                  setIsPresetOpen(false);
                }
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setDraft(formatBpm(value, fractionDigits));
                  // Inline mode has no popover to dismiss; let Escape bubble so a host
                  // menu/dialog (e.g. EncoreBpmChip) can close on it.
                  if (!isInlinePanel) {
                    event.stopPropagation();
                    dismissPresetPanel();
                    if (document.activeElement !== inputRef.current) {
                      restoreInputFocusAfterDismiss();
                    }
                  }
                }
                if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  // Keep arrows on the stepper — don't let a host MenuList arrow-nav steal focus.
                  if (isInlinePanel) event.stopPropagation();
                  bumpFromKeyboard(step, event.currentTarget);
                }
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  if (isInlinePanel) event.stopPropagation();
                  bumpFromKeyboard(-step, event.currentTarget);
                }
              }}
              min={min}
              max={max}
              step={step}
              onBump={bump}
              incrementAriaLabel="Increase BPM"
              decrementAriaLabel="Decrease BPM"
              inputAriaLabel="Tempo in BPM"
              stepperAriaLabel="BPM stepper"
              enableHoldToStep
            />
            {showRateActions && (
              <div className="shared-bpm-rate-inline" role="group" aria-label="BPM scale actions">
                <button
                  type="button"
                  className="shared-bpm-rate-btn inline"
                  onClick={() => onChange(clamp(roundTo(value / 2, fractionDigits), min, max))}
                  aria-label="Halve BPM, ½×"
                  disabled={disabled}
                >
                  ½×
                </button>
                <button
                  type="button"
                  className="shared-bpm-rate-btn inline"
                  onClick={() => onChange(clamp(roundTo(value * 2, fractionDigits), min, max))}
                  aria-label="Double BPM, 2×"
                  disabled={disabled}
                >
                  2×
                </button>
              </div>
            )}
            {showRandomize && (
              <button
                type="button"
                className="shared-bpm-inline-action"
                onClick={() => {
                  const random = presets[Math.floor(Math.random() * presets.length)] ?? min;
                  onChange(random);
                  setDraft(String(random));
                }}
                disabled={disabled}
              >
                {randomizeLabel}
              </button>
            )}
            {trailingActions ? (
              <div className="shared-bpm-trailing-actions">{trailingActions}</div>
            ) : null}
          </div>
        </div>
        {isInlinePanel ? (
          showPresetDropdown ? (
            <div className="shared-bpm-inline-panel">{pickerPanel}</div>
          ) : null
        ) : (
          <AnchoredPopover
            open={Boolean(showPresetDropdown && isPresetOpen && anchorRef.current && !disabled)}
            anchorEl={anchorRef.current}
            onClose={(_, reason) => {
              dismissPresetPanel();
              if (reason === 'escapeKeyDown') {
                restoreInputFocusAfterDismiss();
              } else if (reason === 'backdropClick') {
                suppressPresetOpenOnFocusRef.current = true;
                inputRef.current?.blur();
              }
            }}
            disableScrollLock
            placement={presetPanelHorizontal === 'right' ? 'bottom-end' : 'bottom-start'}
            paperClassName={['shared-bpm-dropdown', dropdownClassName].filter(Boolean).join(' ')}
            slotProps={{
              paper: {
                style: dropdownOffsetPx !== undefined ? { marginTop: `${dropdownOffsetPx}px` } : undefined,
                ref: (node: HTMLDivElement | null) => {
                  dropdownPaperRef.current = node;
                },
                onKeyDownCapture: handlePresetPanelKeyDown,
              },
            }}
          >
            {pickerPanel}
          </AnchoredPopover>
        )}
      </div>
    </div>
  );
};

export default BpmInput;
