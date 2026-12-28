import type { ReactNode, RefObject } from 'react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import {
  getFocusableElements,
  handleMenuListKeyDown,
} from '../../shared/a11y/focusable';
import { useFocusMenuOnOpen } from '../../shared/a11y/useFocusMenuOnOpen';
import AnchoredPopover from '../../shared/components/AnchoredPopover';
import DiceIcon from '../../shared/components/DiceIcon';

type WordsSectionMoreMenuProps = {
  triggerRef: RefObject<HTMLButtonElement | null>;
  sectionDisplayName: string;
  isLocked: boolean;
  isFirst: boolean;
  isLast: boolean;
  onRandomize: () => void;
  onToggleLock: () => void;
  onScrollIntoNotation: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
};

const symbol = (name: string) => (
  <span className="material-symbols-outlined" aria-hidden="true">
    {name}
  </span>
);

/** A section's less common tools, with their names. Phones only: a desktop shows them in a row. */
export default function WordsSectionMoreMenu({
  triggerRef,
  sectionDisplayName,
  isLocked,
  isFirst,
  isLast,
  onRandomize,
  onToggleLock,
  onScrollIntoNotation,
  onMoveUp,
  onMoveDown,
  onRemove,
}: WordsSectionMoreMenuProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  useFocusMenuOnOpen(open, listRef);

  const item = (
    icon: ReactNode,
    label: string,
    onSelect: () => void,
    disabled = false
  ) => (
    <button
      type="button"
      role="menuitem"
      className="words-menu-item"
      disabled={disabled}
      onClick={() => {
        // Closing gives the focus back to ⋯, which scrolls to it. Let that finish first.
        flushSync(close);
        onSelect();
      }}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="words-button words-button-icon"
        aria-label={`More for ${sectionDisplayName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <MoreHorizIcon aria-hidden />
      </button>
      <AnchoredPopover
        open={open}
        anchorEl={() => triggerRef.current}
        onClose={close}
        placement="bottom-end"
      >
        <div
          ref={listRef}
          className="words-more-menu"
          role="menu"
          tabIndex={-1}
          aria-label={`More for ${sectionDisplayName}`}
          onKeyDown={(event) => {
            if (!listRef.current) return;
            handleMenuListKeyDown(
              event,
              getFocusableElements(listRef.current),
              { onEscape: close }
            );
          }}
        >
          {item(
            <DiceIcon variant="single" size={20} />,
            'Randomize…',
            onRandomize,
            isLocked
          )}
          {item(
            symbol(isLocked ? 'lock_open' : 'lock'),
            isLocked ? 'Unlock' : 'Lock from randomizing',
            onToggleLock
          )}
          {item(symbol('visibility'), 'Show in notation', onScrollIntoNotation)}
          {item(symbol('arrow_upward'), 'Move up', onMoveUp, isFirst)}
          {item(symbol('arrow_downward'), 'Move down', onMoveDown, isLast)}
          <hr />
          {item(
            symbol('delete'),
            'Delete section',
            onRemove,
            isFirst && isLast
          )}
        </div>
      </AnchoredPopover>
    </>
  );
}
