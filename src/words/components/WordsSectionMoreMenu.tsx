import type { RefObject } from 'react';
import DiceIcon from '../../shared/components/DiceIcon';
import LabsMoreMenu from '../../shared/components/LabsMoreMenu';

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
  return (
    <LabsMoreMenu
      triggerRef={triggerRef}
      triggerClassName="words-button words-button-icon"
      label={`More for ${sectionDisplayName}`}
      items={[
        {
          icon: <DiceIcon variant="single" size={20} />,
          label: 'Randomize…',
          onSelect: onRandomize,
          disabled: isLocked,
        },
        {
          icon: symbol(isLocked ? 'lock_open' : 'lock'),
          label: isLocked ? 'Unlock' : 'Lock from randomizing',
          onSelect: onToggleLock,
        },
        {
          icon: symbol('visibility'),
          label: 'Show in notation',
          onSelect: onScrollIntoNotation,
        },
        {
          icon: symbol('arrow_upward'),
          label: 'Move up',
          onSelect: onMoveUp,
          disabled: isFirst,
        },
        {
          icon: symbol('arrow_downward'),
          label: 'Move down',
          onSelect: onMoveDown,
          disabled: isLast,
        },
        {
          icon: symbol('delete'),
          label: 'Delete section',
          onSelect: onRemove,
          disabled: isFirst && isLast,
          separated: true,
        },
      ]}
    />
  );
}
