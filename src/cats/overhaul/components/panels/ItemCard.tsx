import AnchoredPopover from '../../../../shared/components/AnchoredPopover';
import type { CardAnchor } from '../../hooks/usePickedItem';
import type { OwnedItem } from '../../game/items';
import { kitLook } from '../../furniture/look';
import CostDisplay from '../ui/CostDisplay';

interface ItemCardProps {
  item: OwnedItem;
  anchor: CardAnchor;
  treats: number;
  rollPrice: number;
  sellPrice: number;
  onRoll: () => void;
  onSell: () => void;
  /** Set after a roll, so that nobody loses a favourite to one click too many. */
  onTakeBack?: () => void;
  onClose: () => void;
}

/** What you can do with one box or bowl. It stays put while you roll, so the button stays under your hand. */
export default function ItemCard({
  item,
  anchor,
  treats,
  rollPrice,
  sellPrice,
  onRoll,
  onSell,
  onTakeBack,
  onClose,
}: ItemCardProps) {
  const { name } = kitLook(item.thing, item.traits);
  const canRoll = treats >= rollPrice;
  return (
    <AnchoredPopover
      open
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={anchor}
      placement={anchor.isBelow ? 'bottom-start' : 'top-center'}
      // Over the love and treats at the top
      style={{ zIndex: 2500 }}
      paperClassName="yours-card"
      disableScrollLock
      transitionDuration={0}
      slotProps={{ paper: { role: 'dialog', 'aria-labelledby': 'yours-card-name' } }}
    >
      <h2 id="yours-card-name" className="yours-card-name">{name[0].toUpperCase() + name.slice(1)}</h2>
      <div className="yours-card-actions">
        <button
          type="button"
          className="yours-card-button is-main"
          aria-disabled={!canRoll}
          onClick={() => canRoll && onRoll()}
        >
          Surprise swap
          <span>
            <CostDisplay treatCost={rollPrice} currentTreats={treats} inline />
          </span>
        </button>
        <button type="button" className="yours-card-button" onClick={onSell}>
          Sell it
          <span>
            +<CostDisplay treatCost={sellPrice} currentTreats={treats} inline />
          </span>
        </button>
      </div>
      <button
        type="button"
        className="yours-card-back"
        // Keeps its place, so the card never changes size under your hand.
        style={{ visibility: onTakeBack ? 'visible' : 'hidden' }}
        onClick={onTakeBack}
      >
        Take the last one back
      </button>
    </AnchoredPopover>
  );
}
