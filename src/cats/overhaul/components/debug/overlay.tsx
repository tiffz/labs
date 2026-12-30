import React from 'react';
import { OverlayColors, isOverlayEnabled } from './overlayFlags';

type MassBoxProps = { left: number; bottom: number; width: number; height: number };
export const MassBoxOverlay: React.FC<MassBoxProps> = ({ left, bottom, width, height }) => {
  if (!isOverlayEnabled()) return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: `${Math.round(left)}px`,
        bottom: `${Math.round(bottom)}px`,
        width: `${Math.round(width)}px`,
        height: `${Math.round(height)}px`,
        border: `1px dashed ${OverlayColors.massBox}`,
        zIndex: 9999,
        pointerEvents: 'none',
      }}
    />
  );
};
