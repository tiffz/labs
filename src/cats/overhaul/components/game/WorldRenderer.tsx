import React from 'react';
import { useWorld } from '../../context/useWorld';
import type { EconomyCalculations } from '../../services/GameEconomyService';
import type { MouseState } from '../../hooks/useMouseTracking';
import Actor from './Actor';
import FurnitureView, { type PickItem } from './FurnitureView';

interface WorldRendererProps {
  economy: EconomyCalculations;
  mouseState: MouseState;
  ui: Parameters<typeof Actor>[0]['ui'];
  /** Leave it out while clicks belong to something else, such as the wand. */
  onPickItem?: PickItem;
}

const WorldRenderer: React.FC<WorldRendererProps> = ({
  economy,
  mouseState,
  ui,
  onPickItem,
}) => {
  const world = useWorld(); // Re-renders when furniture moves, but not when the cat does

  const inside = new Set(
    [...world.seats.entries()].flatMap(([, { entity, use }]) =>
      use === 'in' ? [entity] : []
    )
  );

  const taken = new Set([...world.seats.entries()].map(([, { entity }]) => entity));

  return (
    <>
      {Array.from(
        world.renderables.entries(),
        ([entityId, item]) => {
          if (item.kind === 'cat') {
            return (
              <Actor
                key={entityId}
                entityId={entityId}
                economy={economy}
                mouseState={mouseState}
                ui={ui}
              />
            );
          }
          const position = world.transforms.get(entityId);
          return position ? (
            <FurnitureView
              key={entityId}
              item={item}
              x={position.x}
              y={position.y}
              z={position.z}
              isOccupied={inside.has(entityId)}
              isTaken={taken.has(entityId)}
              onPick={item.owned && onPickItem}
            />
          ) : null;
        }
      )}
    </>
  );
};

export default WorldRenderer;
