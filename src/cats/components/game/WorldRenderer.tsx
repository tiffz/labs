import React from 'react';
import { useWorld } from '../../context/useWorld';
import type { EconomyCalculations } from '../../services/GameEconomyService';
import type { MouseState } from '../../hooks/useMouseTracking';
import Actor from './Actor';
import FurnitureView from './FurnitureView';

interface WorldRendererProps {
  economy: EconomyCalculations;
  mouseState: MouseState;
  ui: Parameters<typeof Actor>[0]['ui'];
}

const WorldRenderer: React.FC<WorldRendererProps> = ({
  economy,
  mouseState,
  ui,
}) => {
  const world = useWorld(); // Re-renders when furniture moves, but not when the cat does

  return (
    <>
      {Array.from(
        world.renderables.entries(),
        ([entityId, { kind, furniture }]) => {
          if (kind === 'cat') {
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
          return furniture && position ? (
            <FurnitureView
              key={entityId}
              item={furniture}
              x={position.x}
              y={position.y}
              z={position.z}
            />
          ) : null;
        }
      )}
    </>
  );
};

export default WorldRenderer;
