import React, { useState } from 'react';
import ReactDOM from 'react-dom';
import MaterialIcon from '../../icons/MaterialIcon';
import CostDisplay from '../ui/CostDisplay';
import FishIcon from '../../icons/FishIcon';
import HeartIcon from '../../icons/HeartIcon';
import { type ThingData, getThingPrice, getThingTotalEffect } from '../../data/thingsData';

interface ThingCardProps {
  thing: ThingData;
  quantity: number;
  currentTreats: number;
  /** Multiplies the effect shown, as it does the real one. */
  boost: number;
  /** The love each second that one more would add, if it is not a fixed number. */
  adds?: number;
  /** Why buying it would do nothing right now. */
  useless?: string;
  /** It is not for sale right now, and a price would say it is. */
  hidePrice?: boolean;
  onPurchase: (thingId: string) => void;
}

/** On the card itself, because a phone has no hover. */
const EFFECT_LABELS: Record<ThingData['effectType'], (effect: string) => string> = {
  auto_love_rate: (effect) => `+${effect} love/s`,
  love_per_treat: (effect) => `+${effect} love per treat`,
  treat_consumption_rate: (effect) => `+${effect} love/s`,
};

const ThingCard: React.FC<ThingCardProps> = ({
  thing,
  quantity,
  currentTreats,
  boost,
  adds,
  useless,
  hidePrice = false,
  onPurchase,
}) => {
  const [showTooltip, setShowTooltip] = useState(false);
  const [tooltipPosition, setTooltipPosition] = useState({ top: 0, left: 0 });
  const price = getThingPrice(thing, quantity);
  const canAfford = currentTreats >= price && !useless;
  const round = (effect: number) => effect.toLocaleString('en-US', { maximumFractionDigits: effect < 10 ? 1 : 0 });
  const format = (effect: number) => round(effect * boost);
  /** What one more adds, counting what it does for the ones you have. */
  const next = getThingTotalEffect(thing, quantity + 1) - getThingTotalEffect(thing, quantity);

  const handleClick = () => {
    if (canAfford) {
      onPurchase(thing.id);
    }
  };

  const renderEffectWithIcons = (effect: string, isTotal: boolean = false) => {
    const prefix = isTotal ? 'Total: ' : '';
    
    if (adds === undefined && thing.effectType === 'love_per_treat') {
      return (
        <span className="thing-tooltip-effect">
          {prefix}+{effect} <HeartIcon className="tooltip-breakdown-icon" /> per <FishIcon className="tooltip-breakdown-icon" />
        </span>
      );
    } else if (adds === undefined && thing.effectType === 'treat_consumption_rate') {
      return (
        <span className="thing-tooltip-effect">
          {prefix}+{effect} <FishIcon className="tooltip-breakdown-icon" /> eaten/sec
        </span>
      );
    } else {
      return (
        <span className="thing-tooltip-effect">
          {prefix}+{effect} <HeartIcon className="tooltip-breakdown-icon" />/sec
        </span>
      );
    }
  };

  const handleMouseEnter = (e: React.MouseEvent<HTMLDivElement> | React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const tooltipWidth = 240; // max-width of tooltip
    const tooltipHeight = 120; // reduced estimate for more accurate positioning
    const spaceAbove = rect.top;
    
    // Always show tooltip on the left side for consistency
    
    // Simple, conservative positioning - align with top of Thing by default
    let top = rect.top + window.scrollY;
    
    // Only adjust vertically if we'd go off screen
    if (top + tooltipHeight > window.innerHeight + window.scrollY) {
      // Position above the Thing if tooltip would go below viewport
      if (spaceAbove > tooltipHeight + 10) {
        top = rect.top + window.scrollY - tooltipHeight - 8;
      } else {
        // Otherwise just position to fit in viewport
        top = window.innerHeight + window.scrollY - tooltipHeight - 10;
      }
    }
    
    // Always position on the left side with extra spacing
    const horizontalGap = 16;
    // Beside the whole shop, so it never hides another card.
    const shopLeft = e.currentTarget.closest('.side-panel-fixed')?.getBoundingClientRect().left ?? rect.left;
    const left = shopLeft + window.scrollX - tooltipWidth - horizontalGap;
    
    setTooltipPosition({ top, left });
    setShowTooltip(true);
  };

  const handleMouseLeave = () => {
    setShowTooltip(false);
  };

  return (
    <div
      className="thing-card-wrapper"
      onPointerEnter={handleMouseEnter}
      onPointerLeave={handleMouseLeave}
    >
      <button
        className={`thing-card ${canAfford ? 'affordable' : 'expensive'}`}
        onClick={handleClick}
        aria-disabled={!canAfford}
      >
        <div className="thing-card-icon">
          <MaterialIcon icon={thing.icon} />
        </div>
        <div className="thing-card-info">
          <div className="thing-card-name">{thing.name}{quantity > 0 && ` ×${quantity}`}</div>
          <div className="thing-card-quantity">{useless ?? (adds === undefined ? EFFECT_LABELS[thing.effectType](format(next)) : EFFECT_LABELS.auto_love_rate(round(adds)))}</div>
        </div>
        {/* Keeps its place, so the card stays the same size. */}
        <div className="thing-card-cost" style={hidePrice ? { visibility: 'hidden' } : undefined}>
          <CostDisplay
            treatCost={price}
            currentTreats={currentTreats}
            inline={true}
          />
        </div>
      </button>

      {showTooltip && ReactDOM.createPortal(
        <div 
          className="thing-card-tooltip left-side"
          style={{
            position: 'fixed',
            top: `${tooltipPosition.top}px`,
            left: `${tooltipPosition.left}px`,
          }}
        >
          <div className="thing-tooltip-header">
            <MaterialIcon icon={thing.icon} className="thing-tooltip-icon" />
            <h4 className="thing-tooltip-title">{thing.name}</h4>
          </div>
          <p className="thing-tooltip-description">{thing.description}</p>
          <div className="thing-tooltip-effects">
            <div className="thing-tooltip-effect">
              {useless ?? (
                <>
                  <strong>{quantity > 0 ? 'One more' : 'Effect'}:</strong> {renderEffectWithIcons(adds === undefined ? format(next) : round(adds))}
                </>
              )}
            </div>
            {quantity > 0 && adds === undefined && (
              <div className="thing-tooltip-effect">
                {renderEffectWithIcons(format(getThingTotalEffect(thing, quantity)), true)}
              </div>
            )}
            {!hidePrice && (
              <div className="thing-tooltip-price">
                <strong>Cost:</strong> {price.toLocaleString('en-US')} <FishIcon className="tooltip-breakdown-icon" />
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default ThingCard;
