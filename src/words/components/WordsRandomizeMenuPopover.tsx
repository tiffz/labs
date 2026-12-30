import type { RefObject } from 'react';
import { useCallback, useRef } from 'react';
import AnchoredPopover from '../../shared/components/AnchoredPopover';
import AppTooltip from '../../shared/components/AppTooltip';
import {
  getFocusableElements,
  handleMenuListKeyDown,
} from '../../shared/a11y/focusable';
import { useFocusMenuOnOpen } from '../../shared/a11y/useFocusMenuOnOpen';
import {
  RANDOMIZE_MODE_OPTIONS,
  type RandomizeMode,
} from '../utils/randomizeModes';

type WordsRandomizeMenuPopoverProps = {
  open: boolean;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  onSelect: (mode: RandomizeMode) => void;
  /** The mode that is set. Without one, each row runs its mode at once. */
  activeMode?: RandomizeMode;
  paperRef?: RefObject<HTMLDivElement | null>;
  menuId?: string;
  /** Phones reach the generation settings from here; wider screens have a button beside the menu. */
  onOpenGenerationSettings?: () => void;
};

/** Randomization mode picker shared by global and per-section menus. */
export default function WordsRandomizeMenuPopover({
  open,
  anchorEl,
  onClose,
  onSelect,
  activeMode,
  paperRef,
  menuId = 'words-randomize-mode-menu',
  onOpenGenerationSettings,
}: WordsRandomizeMenuPopoverProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  useFocusMenuOnOpen(open, listRef);

  const handleListKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!listRef.current) return;
      handleMenuListKeyDown(event, getFocusableElements(listRef.current), { onEscape: onClose });
    },
    [onClose],
  );

  return (
    <AnchoredPopover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      placement="bottom-end"
      paperClassName="words-randomize-menu"
      slotProps={{
        paper: paperRef ? { ref: paperRef, id: menuId } : { id: menuId },
      }}
    >
      <div
        ref={listRef}
        className="words-randomize-menu-list"
        role="menu"
        tabIndex={-1}
        aria-label="Randomization mode"
        onKeyDown={handleListKeyDown}
      >
        {RANDOMIZE_MODE_OPTIONS.map((option) => (
          <AppTooltip key={option.mode} title={option.tooltip}>
            <button
              type="button"
              role={activeMode ? 'menuitemradio' : 'menuitem'}
              aria-checked={activeMode ? option.mode === activeMode : undefined}
              className={`words-button words-randomize-option${
                option.mode === activeMode ? ' active' : ''
              }`}
              onClick={() => onSelect(option.mode)}
            >
              {option.label}
            </button>
          </AppTooltip>
        ))}
        {onOpenGenerationSettings ? (
          <button
            type="button"
            role="menuitem"
            className="words-button words-randomize-option words-randomize-settings"
            onClick={onOpenGenerationSettings}
          >
            Generation settings…
          </button>
        ) : null}
      </div>
    </AnchoredPopover>
  );
}
