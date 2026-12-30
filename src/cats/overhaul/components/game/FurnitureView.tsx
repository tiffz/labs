import React from 'react';
import { lookOf, type Look } from '../../furniture/look';
import { KitArt } from '../../furniture/kit/KitArt';
import type { Renderable } from '../../engine';
import { useCoordinateSystem } from '../../hooks/useCoordinateSystem';
import { catCoordinateSystem } from '../../services/CatCoordinateSystem';
import { layerForZ } from '../rendering/zLayer';

type Mount = 'floor' | 'wall' | 'rug';

/** Rugs lie flat, so everything standing in the room is in front of them. */
const layerOf = (mount: Mount, z: number) =>
  mount === 'rug' ? 1 : mount === 'wall' ? 0 : Math.max(2, layerForZ(z));

/** Small enough to hit with a thumb. */
const SMALLEST_TARGET = 36;

export type PickItem = (id: string, target: HTMLElement) => void;

interface FurnitureViewProps {
  item: Renderable;
  /** Where the entity stands now. */
  x: number;
  y: number;
  z: number;
  /** The cat is inside, so the front of the thing goes over it. */
  isOccupied: boolean;
  /** The cat is in, on or right behind it. */
  isTaken: boolean;
  /** Set for things you can sell or trade. */
  onPick?: PickItem;
}

function Art({ part, isFlat = false, hasEdge }: { part: Look['whole']; isFlat?: boolean; hasEdge: boolean }) {
  const Drawn = part;
  const drawn = typeof Drawn === 'function' ? <Drawn /> : <KitArt shapes={Drawn} />;
  return (
    // The art is drawn with y pointing up, so a piece stands on y = 0.
    <g transform="scale(1 -1)">
      {/* The same drawing, a little fatter and all cream, so that things of one colour never merge. */}
      {hasEdge && <g className="pale-edge">{drawn}</g>}
      <g data-art={isFlat ? undefined : ''}>{drawn}</g>
    </g>
  );
}

/**
 * Draws one piece. Memoized because the app re-renders many times a second while the cat runs, and
 * a bookshelf is dozens of shapes.
 */
const FurnitureView: React.FC<FurnitureViewProps> = ({ item, x, y, z, isOccupied, isTaken, onPick }) => {
  useCoordinateSystem();
  const look = lookOf(item);
  if (!look) return null;
  const { label, bounds, scale: pieceScale, whole, front } = look;
  const mount = item.furniture?.mount ?? (look.hangs ? 'wall' : 'floor');
  const { left, right, bottom, top } = bounds;
  const screen =
    mount === 'wall'
      ? catCoordinateSystem.wallToScreen({ x, y, z })
      : catCoordinateSystem.catToScreen({ x, y: 0, z });
  const lift =
    mount === 'floor'
      ? y * catCoordinateSystem.getFloorDimensions().worldScale
      : 0;
  const scale = screen.scale * pieceScale;
  const width = (right - left) * scale;
  const height = (top - bottom) * scale;
  const box: React.CSSProperties = {
    position: 'absolute',
    left: screen.x - width / 2,
    bottom: screen.y + lift - (mount === 'rug' ? height / 2 : 0),
    width,
    height,
    overflow: 'visible',
  };
  const viewBox = `${left} ${-top} ${right - left} ${top - bottom}`;
  const { owned } = item;
  // The door, window and pictures have frames of their own, and the rug has its border.
  const hasEdge = (mount === 'floor' || owned !== undefined) && item.kind !== 'door';

  return (
    <>
      <svg
        // A new look is a new thing, so it arrives again.
        key={owned && JSON.stringify(owned.traits)}
        className={owned && 'owned-item'}
        role="img"
        aria-hidden={onPick ? true : undefined}
        aria-label={label}
        data-furniture={item.kind}
        viewBox={viewBox}
        style={{ ...box, zIndex: layerOf(mount, z), pointerEvents: 'none' }}
      >
        <Art part={whole} hasEdge={hasEdge} />
      </svg>
      {isOccupied && front && (
        <svg
          aria-hidden
          data-front={item.kind}
          viewBox={viewBox}
          style={{ ...box, zIndex: layerOf(mount, z) + 2, pointerEvents: 'none' }}
        >
          <Art part={front} isFlat hasEdge={false} />
        </svg>
      )}
      {/* While the cat is in it, a tap there means the cat. */}
      {owned && onPick && !isTaken && (
        <button
          type="button"
          className="owned-item-button"
          data-item={owned.id}
          aria-label={label}
          aria-haspopup="dialog"
          onClick={(event) => onPick(owned.id, event.currentTarget)}
          style={{
            ...box,
            left: screen.x - Math.max(width, SMALLEST_TARGET) / 2,
            width: Math.max(width, SMALLEST_TARGET),
            height: Math.max(height, SMALLEST_TARGET),
            zIndex: layerOf(mount, z),
          }}
        />
      )}
    </>
  );
};

export default React.memo(FurnitureView);
