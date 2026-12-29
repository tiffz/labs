import React from 'react';
import { PIECES } from '../../furniture/pieces';
import type { PlacedFurniture } from '../../furniture/room';
import { useCoordinateSystem } from '../../hooks/useCoordinateSystem';
import { catCoordinateSystem } from '../../services/CatCoordinateSystem';
import { layerForZ } from '../rendering/zLayer';

const SHADOW = 'rgba(122, 68, 38, 0.25)';

/** Rugs lie flat, so everything standing in the room is in front of them. */
const layerOf = (mount: PlacedFurniture['mount'], z: number) =>
  mount === 'rug' ? 1 : mount === 'wall' ? 0 : Math.max(2, layerForZ(z));

interface FurnitureViewProps {
  item: PlacedFurniture;
  /** Where the entity stands now. */
  x: number;
  y: number;
  z: number;
}

/**
 * Draws one piece. Memoized because the app re-renders many times a second while the cat runs, and
 * a bookshelf is dozens of shapes.
 */
const FurnitureView: React.FC<FurnitureViewProps> = ({ item, x, y, z }) => {
  useCoordinateSystem();
  const { kind, mount } = item;
  const { Art, bounds, scale: pieceScale, shadow } = PIECES[kind];
  const { left, right, bottom, top } = bounds;
  const screen =
    mount === 'wall'
      ? catCoordinateSystem.wallToScreen({ x, y, z })
      : catCoordinateSystem.catToScreen({ x, y: 0, z });
  const lift =
    mount === 'floor'
      ? y * catCoordinateSystem.getFloorDimensions().worldScale
      : 0;
  const width = right - left;
  const height = top - bottom;
  const scale = screen.scale * pieceScale;

  return (
    <svg
      role="img"
      aria-label={kind}
      data-furniture={kind}
      viewBox={`${left} ${-top} ${width} ${height}`}
      style={{
        position: 'absolute',
        left: screen.x - (width * scale) / 2,
        bottom: screen.y + lift - (mount === 'rug' ? (height * scale) / 2 : 0),
        width: width * scale,
        height: height * scale,
        zIndex: layerOf(mount, z),
        overflow: 'visible',
        pointerEvents: 'none',
      }}
    >
      {/* The art is drawn with y pointing up, so a piece stands on y = 0. */}
      <g transform="scale(1 -1)">
        {shadow && (
          <ellipse
            cx={(left + right) / 2}
            cy={0}
            rx={width / 2}
            ry={Math.min(14.7, width / 8)}
            fill={SHADOW}
          />
        )}
        <g data-art>
          <Art />
        </g>
      </g>
    </svg>
  );
};

export default React.memo(FurnitureView);
