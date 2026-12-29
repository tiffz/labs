/**
 * Currency Display Component
 * 
 * Displays love and treats with tooltips. Extracted from App.tsx to improve
 * component organization and reusability.
 */

import React from 'react';
import HeartIcon from '../../icons/HeartIcon';
import FishIcon from '../../icons/FishIcon';
import CurrencyTooltip from './CurrencyTooltip';
import { formatAmount } from '../../utils/formatAmount';
import type { EconomyCalculations } from '../../services/GameEconomyService';

interface CurrencyDisplayProps {
  love: number;
  treats: number;
  economy: EconomyCalculations;
}

const CurrencyDisplay: React.FC<CurrencyDisplayProps> = ({
  love,
  treats,
  economy
}) => {
  return (
    <div className="currency-display">
      <CurrencyTooltip type="love" economy={economy}>
        <div className="currency-chip">
          <HeartIcon className="currency-icon" />
          <span className="currency-value">{formatAmount(love)}</span>
        </div>
      </CurrencyTooltip>
      <CurrencyTooltip type="treats" economy={economy}>
        <div className="currency-chip">
          <FishIcon className="currency-icon" />
          <span className="currency-value" data-testid="treats-amount">{formatAmount(treats)}</span>
        </div>
      </CurrencyTooltip>
    </div>
  );
};

export default CurrencyDisplay;
