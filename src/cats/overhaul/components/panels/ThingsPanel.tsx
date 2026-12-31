import React from 'react';
import { getThingsByCategory, type ThingData } from '../../data/thingsData';
import { isTrying } from '../../game/tries';
import type { EconomyCalculations } from '../../services/GameEconomyService';
import ThingCard from './ThingCard';

interface ThingsPanelProps {
  thingQuantities: { [key: string]: number };
  onPurchaseThing: (thingId: string) => void;
  currentTreats: number;
  economy: EconomyCalculations;
  /** The room cannot show another, so the shop does not sell it. */
  isRoomFull: (thingId: string) => boolean;
  /** What one more would add each second, when the card cannot work it out. */
  loveFrom: (thingId: string) => number | undefined;
}

const ThingsPanel: React.FC<ThingsPanelProps> = ({
  thingQuantities,
  onPurchaseThing,
  currentTreats,
  economy: { boosts, isCatFull },
  isRoomFull,
  loveFrom,
}) => {
  const hasBowl = (thingQuantities.ceramic_bowl ?? 0) > 0;
  const card = (thing: ThingData) => {
    const isBowl = thing.effectType === 'treat_consumption_rate';
    const noRoom = isRoomFull(thing.id);
    return (
      <ThingCard
        key={thing.id}
        thing={thing}
        quantity={thingQuantities[thing.id] || 0}
        currentTreats={currentTreats}
        adds={loveFrom(thing.id)}
        boost={
          isBowl ? 1 : thing.category === 'feeding' ? boosts.food : boosts.room
        }
        useless={
          isBowl && isCatFull
            ? 'Enough bowls for now'
            : !isBowl && thing.category === 'feeding' && !hasBowl
              ? 'Needs a bowl'
              : noRoom
                ? 'Enough of these for now'
                : undefined
        }
        hidePrice={noRoom || (isBowl && isCatFull && isTrying('rules'))}
        onPurchase={onPurchaseThing}
      />
    );
  };

  return (
    <div className="panel">
      <div className="things-section">
        <h4 className="section-title">Food</h4>
        <div className="things-grid">
          {getThingsByCategory('feeding').map(card)}
        </div>
      </div>

      <div className="things-section">
        <h4 className="section-title">Room</h4>
        <div className="things-grid">
          {getThingsByCategory('environment').map(card)}
        </div>
      </div>
    </div>
  );
};

export default ThingsPanel;
