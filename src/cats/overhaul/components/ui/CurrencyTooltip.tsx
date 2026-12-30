import React, { useState, useEffect } from 'react';
import HeartIcon from '../../icons/HeartIcon';
import FishIcon from '../../icons/FishIcon';
import type { EconomyCalculations } from '../../services/GameEconomyService';
import { lovePerPet } from '../../systems/lovePerInteractionSystem';
import { TooltipManager } from './TooltipManager';

interface CurrencyTooltipProps {
  children: React.ReactNode;
  type: 'treats' | 'love';
  economy: EconomyCalculations;
}

const rate = (amount: number) =>
  amount.toLocaleString('en-US', { maximumFractionDigits: amount < 10 ? 1 : 0 });

const CurrencyTooltip: React.FC<CurrencyTooltipProps> = ({ children, type, economy }) => {
  const [isVisible, setIsVisible] = useState(false);
  const [timeoutId, setTimeoutId] = useState<NodeJS.Timeout | null>(null);
  const tooltipId = `tooltip-${type}`;

  // Subscribe to tooltip manager to handle exclusive visibility
  useEffect(() => {
    const unsubscribe = TooltipManager.subscribe((activeTooltip) => {
      // Only hide if another tooltip becomes active and this one is currently visible
      if (activeTooltip && activeTooltip !== tooltipId) {
        setIsVisible(false);
        // Clear any pending timeout when another tooltip takes over
        setTimeoutId((currentTimeoutId) => {
          if (currentTimeoutId) {
            clearTimeout(currentTimeoutId);
          }
          return null;
        });
      }
    });

    return () => {
      unsubscribe();
    };
  }, [tooltipId]); // Only depend on tooltipId, not the changing state

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
  }, [timeoutId]);

  const { treatsPerSecond, treatsEaten, autoLovePerSecond, lovePerSecond, baseLovePerInteraction } = economy;
  const Icon = type === 'treats' ? FishIcon : HeartIcon;
  const total = type === 'treats' ? treatsPerSecond - treatsEaten : lovePerSecond;
  const lines: [string, string][] =
    type === 'treats'
      ? [
          ['From work', `${rate(treatsPerSecond)}/sec`],
          ['Eaten', `${rate(treatsEaten)}/sec`],
        ]
      : [
          ['From treats', `${rate(lovePerSecond - autoLovePerSecond)}/sec`],
          ['From the room', `${rate(autoLovePerSecond)}/sec`],
          ['Each pet', `${rate(lovePerPet(baseLovePerInteraction, economy.meritMultipliers))}`],
        ];

  const renderTooltipContent = () => (
    <div className="currency-tooltip-content">
      <div className="tooltip-total">
        <Icon className="tooltip-total-icon" />
        <span className="tooltip-total-text">
          <strong>{rate(total)}</strong> {type} per second
        </span>
      </div>
      <div className="tooltip-breakdown">
        {lines.map(([label, amount]) => (
          <div key={label} className="tooltip-breakdown-line">
            <span>{label}: <strong>{amount}</strong></span>
          </div>
        ))}
      </div>
    </div>
  );

  const handleMouseEnter = () => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      setTimeoutId(null);
    }
    // Set this tooltip as active in the manager
    TooltipManager.setActiveTooltip(tooltipId);
    setIsVisible(true);
  };

  const handleMouseLeave = (event: React.PointerEvent) => {
    const id = setTimeout(() => {
      // Only clear if this tooltip is still the active one
      if (TooltipManager.getActiveTooltip() === tooltipId) {
        TooltipManager.setActiveTooltip(null);
      }
      setIsVisible(false);
      // A finger leaves the moment it lifts, so give a tap time to be read.
    }, event.pointerType === 'touch' ? 3000 : 200);
    setTimeoutId(id);
  };

  return (
    <div 
      className="currency-tooltip-wrapper"
      onPointerEnter={handleMouseEnter}
      onPointerLeave={handleMouseLeave}
    >
      <div className="currency-tooltip-container">
        {children}
      </div>
      {isVisible && (
        <div 
          className="currency-tooltip"
          onPointerEnter={handleMouseEnter}
          onPointerLeave={handleMouseLeave}
        >
          {renderTooltipContent()}
        </div>
      )}
    </div>
  );
};

export default CurrencyTooltip; 