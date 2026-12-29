import type { ReactNode, RefObject } from 'react';
import { Fragment, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { getFocusableElements, handleMenuListKeyDown } from '../a11y/focusable';
import { useFocusMenuOnOpen } from '../a11y/useFocusMenuOnOpen';
import AnchoredPopover from './AnchoredPopover';
import './labsMenuItem.css';

export type LabsMoreMenuItem = {
  icon: ReactNode;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  /** Draw a line above, to set a risky row apart. */
  separated?: boolean;
};

type LabsMoreMenuProps = {
  /** Names the button and the menu, such as "More for Verse". */
  label: string;
  items: ReadonlyArray<LabsMoreMenuItem>;
  /** The button takes the app's own icon-button class. */
  triggerClassName: string;
  /** Pass one to anchor what a row opens, or to hand the button the focus. */
  triggerRef?: RefObject<HTMLButtonElement | null>;
};

/**
 * ⋯ and the tools behind it, each with its name.
 *
 * For a phone, where a row of more than three icons is a puzzle
 * (docs/RESPONSIVE_DESIGN.md § Rank first, then lay out).
 */
export default function LabsMoreMenu({
  label,
  items,
  triggerClassName,
  triggerRef,
}: LabsMoreMenuProps) {
  const ownTriggerRef = useRef<HTMLButtonElement | null>(null);
  const buttonRef = triggerRef ?? ownTriggerRef;
  const listRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  useFocusMenuOnOpen(open, listRef);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={triggerClassName}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <MoreHorizIcon aria-hidden />
      </button>
      <AnchoredPopover
        open={open}
        anchorEl={() => buttonRef.current}
        onClose={close}
        placement="bottom-end"
      >
        <div
          ref={listRef}
          className="labs-more-menu"
          role="menu"
          tabIndex={-1}
          aria-label={label}
          onKeyDown={(event) => {
            if (!listRef.current) return;
            handleMenuListKeyDown(event, getFocusableElements(listRef.current), {
              onEscape: close,
            });
          }}
        >
          {items.map((item) => (
            <Fragment key={item.label}>
              {item.separated ? <hr /> : null}
              <button
                type="button"
                role="menuitem"
                className="labs-menu-item"
                disabled={item.disabled}
                onClick={() => {
                  // Closing gives the focus back to ⋯, which scrolls to it. Let that finish first.
                  flushSync(close);
                  item.onSelect();
                }}
              >
                {item.icon}
                {item.label}
              </button>
            </Fragment>
          ))}
        </div>
      </AnchoredPopover>
    </>
  );
}
