import React, { useMemo, useRef, useState } from 'react';
import LabsDisclosureChevron from '../LabsDisclosureChevron';
import AnchoredPopover from '../AnchoredPopover';
import type { Key } from '../../music/chordTypes';
import { progressionToChordsInSongKey, songKeyToTonic } from '../../music/chordTheory';
import { COMMON_CHORD_PROGRESSIONS, type CommonChordProgression } from '../../music/commonChordProgressions';
import { normalizeProgressionSeparators } from '../../music/chordProgressionSeparators';
import { parseProgressionText } from '../../music/chordProgressionText';
import {
  CHORD_PROGRESSION_DROPDOWN_CLASS,
  chordProgressionPopoverRootClassName,
} from './chordProgressionPopover';
import './chordProgressionInput.css';

interface ChordProgressionInputProps {
  value: string;
  onChange: (next: string) => void;
  onCommit?: (next: string) => void;
  onSelectPreset?: (index: number) => void;
  selectedPresetIndex?: number | null;
  presets?: CommonChordProgression[];
  keyContext?: string;
  showResolvedForKey?: boolean;
  keyAware?: boolean;
  inferKey?: boolean;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  dropdownClassName?: string;
  inlineMenuClassName?: string;
  inputInDropdown?: boolean;
  showInputInPopover?: boolean;
  menuMode?: 'popover' | 'inline';
  appearance?: 'default' | 'piano' | 'words' | 'chords';
  presetColumns?: 1 | 2 | 'auto';
  error?: string;
  warning?: string;
  disabled?: boolean;
}

const QUALITY_SUFFIX: Record<string, string> = {
  major: '',
  minor: 'm',
  diminished: 'dim',
  augmented: 'aug',
  sus2: 'sus2',
  sus4: 'sus4',
  dominant7: '7',
  major7: 'maj7',
  minor7: 'm7',
};

function progressionToChordLabel(progression: CommonChordProgression, songKey: string): string {
  const chords = progressionToChordsInSongKey(progression.progression, songKey);
  return chords
    .map((chord) => `${chord.root}${QUALITY_SUFFIX[chord.quality] ?? ''}`)
    .join('–');
}

function normalizeProgressionText(value: string): string {
  return normalizeProgressionSeparators(value).toLowerCase().replace(/\s+/g, '');
}

/**
 * Shared chord progression editor with preset picking and key-aware resolution.
 */
const ChordProgressionInput: React.FC<ChordProgressionInputProps> = ({
  value,
  onChange,
  onCommit,
  onSelectPreset,
  selectedPresetIndex = null,
  presets = COMMON_CHORD_PROGRESSIONS,
  keyContext,
  showResolvedForKey = false,
  keyAware = true,
  inferKey = true,
  placeholder = 'I–V–vi–IV or Dm → Bbmaj7/D → Gm/D',
  className,
  inputClassName,
  dropdownClassName,
  inlineMenuClassName,
  inputInDropdown = false,
  showInputInPopover = false,
  menuMode = 'popover',
  appearance = 'default',
  presetColumns = 'auto',
  error,
  warning,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dropdownInputRef = useRef<HTMLInputElement | null>(null);
  /** Suppress focus→open after close (MUI restoreFocus / blur→refocus loops). */
  const suppressOpenOnFocusRef = useRef(false);
  const latestValueRef = useRef(value);
  latestValueRef.current = value;
  const parsed = useMemo(
    () =>
      parseProgressionText(value, (keyContext ? songKeyToTonic(keyContext) : 'C') as Key, {
        keyAware,
        inferKey,
      }),
    [inferKey, keyAware, keyContext, value],
  );
  const resolvedKey = keyContext ?? parsed.inferredKey ?? null;
  const query = value.trim().toLowerCase();
  const orderedPresets = useMemo(() => {
    if (!query) return presets;
    const score = (preset: CommonChordProgression): number => {
      const name = preset.name.toLowerCase();
      const progression = preset.progression.join('–').toLowerCase();
      if (name === query || progression === query) return 0;
      if (name.startsWith(query) || progression.startsWith(query)) return 1;
      if (name.includes(query) || progression.includes(query)) return 2;
      return 3;
    };
    return [...presets].sort((a, b) => {
      const sa = score(a);
      const sb = score(b);
      if (sa !== sb) return sa - sb;
      return a.name.localeCompare(b.name);
    });
  }, [presets, query]);
  const selectedByValueIndex = useMemo(() => {
    if (selectedPresetIndex !== null) return selectedPresetIndex;
    const normalizedValue = normalizeProgressionText(value);
    if (!normalizedValue) return null;
    const matchedIndex = presets.findIndex(
      (preset) => normalizeProgressionText(preset.progression.join('–')) === normalizedValue,
    );
    return matchedIndex >= 0 ? matchedIndex : null;
  }, [presets, selectedPresetIndex, value]);

  const commit = () => {
    onCommit?.(latestValueRef.current);
  };
  const preview = (next: string) => {
    latestValueRef.current = next;
    onChange(next);
  };
  const useInputInDropdown = inputInDropdown && menuMode === 'popover';
  const showPopoverInput = menuMode === 'popover' && (useInputInDropdown || showInputInPopover);

  const openMenu = (opts?: { force?: boolean }) => {
    if (disabled) return;
    if (suppressOpenOnFocusRef.current && !opts?.force) return;
    suppressOpenOnFocusRef.current = false;
    setOpen(true);
    window.setTimeout(() => {
      if (showPopoverInput) dropdownInputRef.current?.focus();
    }, 0);
  };

  const closeMenu = () => {
    // Keep suppress long enough to absorb MUI restoreFocus / host remount focus races.
    suppressOpenOnFocusRef.current = true;
    setOpen(false);
    if (showPopoverInput && !useInputInDropdown) {
      inputRef.current?.focus({ preventScroll: true });
    }
    window.setTimeout(() => {
      suppressOpenOnFocusRef.current = false;
    }, 400);
  };

  return (
    <div
      className={[
        'shared-chord-progression-input',
        `shared-chord-progression-input--${appearance}`,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="shared-chord-progression-anchor" ref={anchorRef}>
        {useInputInDropdown ? (
          <button
            type="button"
            className="shared-chord-progression-trigger"
            onClick={() => openMenu()}
            disabled={disabled}
          >
            <span className="shared-chord-progression-trigger-text">
              {value || placeholder}
            </span>
            <LabsDisclosureChevron />
          </button>
        ) : (
          <input
            ref={inputRef}
            type="text"
            value={value}
            className={['shared-chord-progression-text', inputClassName].filter(Boolean).join(' ')}
            onFocus={() => {
              if (menuMode === 'popover') openMenu();
            }}
            onClick={() => {
              // closeMenu leaves focus on this field — a later click does not
              // re-fire focus, so open must also be available from click.
              if (menuMode === 'popover') openMenu({ force: true });
            }}
            onChange={(event) => preview(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commit();
                if (menuMode === 'popover') closeMenu();
              }
              if (event.key === 'Escape' && menuMode === 'popover') {
                event.preventDefault();
                event.stopPropagation();
                closeMenu();
              }
            }}
            onBlur={() => commit()}
            placeholder={placeholder}
            disabled={disabled}
          />
        )}
      </div>
      {menuMode === 'popover' ? (
        <AnchoredPopover
          open={Boolean(open && anchorRef.current)}
          anchorEl={anchorRef.current}
          onClose={closeMenu}
          placement="bottom-start"
          disableScrollLock
          paperClassName={[
            CHORD_PROGRESSION_DROPDOWN_CLASS,
            `${CHORD_PROGRESSION_DROPDOWN_CLASS}--${appearance}`,
            dropdownClassName,
          ]
            .filter(Boolean)
            .join(' ')}
          slotProps={{
            root: {
              className: chordProgressionPopoverRootClassName(dropdownClassName),
            },
          }}
        >
          <div className="shared-chord-progression-dropdown-list">
            {showPopoverInput ? (
              <input
                ref={dropdownInputRef}
                type="text"
                className={['shared-chord-progression-text', inputClassName].filter(Boolean).join(' ')}
                value={value}
                onChange={(event) => preview(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commit();
                    closeMenu();
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    closeMenu();
                  }
                }}
                placeholder={placeholder}
                disabled={disabled}
              />
            ) : null}
            <div
              className={[
                'shared-chord-progression-preset-list',
                presetColumns === 1
                  ? 'shared-chord-progression-preset-list--cols-1'
                  : presetColumns === 2
                    ? 'shared-chord-progression-preset-list--cols-2'
                    : null,
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {orderedPresets.map((preset) => {
                const presetIndex = presets.findIndex((entry) => entry.name === preset.name);
                const isSelected = selectedByValueIndex === presetIndex;
                const resolvedText =
                  showResolvedForKey && resolvedKey
                    ? progressionToChordLabel(preset, resolvedKey)
                    : null;
                return (
                  <button
                    key={`${preset.name}-${preset.progression.join('-')}`}
                    type="button"
                    className={`shared-chord-progression-preset ${isSelected ? 'active' : ''}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (disabled) return;
                      if (presetIndex >= 0) {
                        const next = preset.progression.join('–');
                        onSelectPreset?.(presetIndex);
                        if (!onSelectPreset) {
                          preview(next);
                          onCommit?.(next);
                        }
                      }
                      closeMenu();
                    }}
                  >
                    <span className="shared-chord-progression-name">{preset.name}</span>
                    {preset.description ? (
                      <span className="shared-chord-progression-description">{preset.description}</span>
                    ) : null}
                    {resolvedText ? (
                      <span className="shared-chord-progression-resolved">{resolvedText}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </AnchoredPopover>
      ) : (
        <div
          className={[
            'shared-chord-progression-inline-content',
            `shared-chord-progression-inline-content--${appearance}`,
            inlineMenuClassName,
          ]
            .filter(Boolean)
            .join(' ')}
        >
          <div className="shared-chord-progression-inline-list">
            <div
              className={[
                'shared-chord-progression-preset-list',
                presetColumns === 1
                  ? 'shared-chord-progression-preset-list--cols-1'
                  : presetColumns === 2
                    ? 'shared-chord-progression-preset-list--cols-2'
                    : null,
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {orderedPresets.map((preset) => {
                const presetIndex = presets.findIndex((entry) => entry.name === preset.name);
                const isSelected = selectedByValueIndex === presetIndex;
                const resolvedText =
                  showResolvedForKey && resolvedKey
                    ? progressionToChordLabel(preset, resolvedKey)
                    : null;
                return (
                  <button
                    key={`${preset.name}-${preset.progression.join('-')}`}
                    type="button"
                    className={`shared-chord-progression-preset ${isSelected ? 'active' : ''}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      if (disabled) return;
                      if (presetIndex >= 0) {
                        const next = preset.progression.join('–');
                        onSelectPreset?.(presetIndex);
                        if (!onSelectPreset) {
                          preview(next);
                          onCommit?.(next);
                        }
                      }
                    }}
                  >
                    <span className="shared-chord-progression-name">{preset.name}</span>
                    {preset.description ? (
                      <span className="shared-chord-progression-description">{preset.description}</span>
                    ) : null}
                    {resolvedText ? (
                      <span className="shared-chord-progression-resolved">{resolvedText}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {error ? <p className="shared-chord-progression-error">{error}</p> : null}
      {!error && warning ? <p className="shared-chord-progression-warning">{warning}</p> : null}
    </div>
  );
};

export default ChordProgressionInput;
