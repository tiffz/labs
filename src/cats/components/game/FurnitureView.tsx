import React from 'react';
import { ART_SCALE, type PlacedFurniture } from '../../furniture/room';
import type { Shape } from '../../furniture/shapes';
import { useCoordinateSystem } from '../../hooks/useCoordinateSystem';
import { catCoordinateSystem } from '../../services/CatCoordinateSystem';
import { layerForZ } from '../rendering/zLayer';

const SHADOW = 'rgba(0, 0, 0, 0.16)';

function ShapeView({ shape }: { shape: Shape }) {
  const { fill, at } = shape;
  const transform = at && `translate(${at.x} ${at.y}) rotate(${at.turn})`;
  if (shape.type === 'rect') {
    const { x, y, w, h, r } = shape;
    return (
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={r}
        fill={fill}
        transform={transform}
      />
    );
  }
  if (shape.type === 'ellipse') {
    const { cx, cy, rx, ry } = shape;
    return (
      <ellipse
        cx={cx}
        cy={cy}
        rx={rx}
        ry={ry}
        fill={fill}
        transform={transform}
      />
    );
  }
  return (
    <path
      d={shape.d.map((command) => command.join(' ')).join('')}
      fill={fill}
      transform={transform}
    />
  );
}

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
 * Draws one piece. Its size comes from the drawing's own bounds. Memoized because the app re-renders
 * many times a second while the cat runs, and a bookshelf is a hundred shapes.
 */
const FurnitureView: React.FC<FurnitureViewProps> = ({ item, x, y, z }) => {
  useCoordinateSystem();
  const { kind, mount, piece } = item;
  const { left, right, top, bottom } = piece.bounds;
  const screen =
    mount === 'wall'
      ? catCoordinateSystem.wallToScreen({ x, y, z })
      : catCoordinateSystem.catToScreen({ x, y: 0, z });
  const scale = screen.scale * ART_SCALE;
  const width = right - left;
  const height = bottom - top;
  const glowId = React.useId();

  return (
    <svg
      role="img"
      aria-label={kind}
      data-furniture={kind}
      viewBox={`${left} ${top} ${width} ${height}`}
      style={{
        position: 'absolute',
        left: screen.x + left * scale,
        bottom: screen.y,
        width: width * scale,
        height: height * scale,
        zIndex: layerOf(mount, z),
        overflow: 'visible',
        pointerEvents: 'none',
      }}
    >
      {mount === 'floor' && (
        <ellipse
          cx={(left + right) / 2}
          cy={bottom}
          rx={width / 2}
          ry={Math.min(8, width / 5)}
          fill={SHADOW}
        />
      )}
      {piece.glow && (
        <>
          <radialGradient id={glowId}>
            <stop offset="0%" stopColor="rgba(255, 240, 200, 0.7)" />
            <stop offset="100%" stopColor="rgba(255, 240, 200, 0)" />
          </radialGradient>
          <circle
            cx={piece.glow.x}
            cy={piece.glow.y}
            r={piece.glow.r}
            fill={`url(#${glowId})`}
          />
        </>
      )}
      <g data-art>
        {piece.shapes.map((shape, i) => (
          <ShapeView key={i} shape={shape} />
        ))}
      </g>
    </svg>
  );
};

export default React.memo(FurnitureView);
