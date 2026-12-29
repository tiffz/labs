import React, { useMemo, useRef, useEffect } from 'react';
import { catCoordinateSystem, catLift } from '../../services/CatCoordinateSystem';
import { computeShadowLayout, SHADOW_OFFSET_X } from '../../services/ShadowLayout';
import { layerForZ } from '../rendering/zLayer';
import { isOverlayEnabled } from '../debug/overlayFlags';
import { MassBoxOverlay } from '../debug/overlay.tsx';
import { useWorld } from '../../context/useWorld';
import type { EntityId } from '../../engine';

type WorldCoords = { x: number; y: number; z: number };

interface CatViewProps {
  catWorldCoords: WorldCoords;
  shadowCenterOverride?: number;
  catRef: React.RefObject<SVGSVGElement>;
  catElement: React.ReactElement;
  walking?: boolean;
  entityId?: EntityId;
}

// Visual constants (kept here to isolate math)
const VIEWBOX_W = 220;
const VIEWBOX_H = 200;
const FEET_LINE_Y = 185;
const MASS_LEFT = 48;
const MASS_RIGHT = 162;
const MASS_TOP = 62;
const MASS_BOTTOM = 182;
/** The rug's own pink, one step deeper. The only shadow in the room: see DESIGN.md, rule 10. */
const CAT_SHADOW = 'rgba(215, 86, 154, 0.35)';

const CatView: React.FC<CatViewProps> = ({ catWorldCoords, shadowCenterOverride, catRef, catElement, walking, entityId }) => {
  const lastMassBoxVBRef = useRef<{ x: number; y: number; width: number; height: number } | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const shadowContainerRef = useRef<HTMLDivElement | null>(null);
  const bobberRef = useRef<HTMLDivElement | null>(null);
  const world = useWorld();
  const overlayEnabled = isOverlayEnabled();
  // Speed debug refs (screen-space)
  const prevScreenCenterXRef = useRef<number | null>(null);
  const lastTickTsRef = useRef<number>(performance.now());
  const smoothedScreenSpeedRef = useRef<number>(0);

  const {
    catLeftPx,
    catBottomPx,
    catWidthPx,
    catHeightPx,
    catInnerTranslateY,
    shadowLeft,
    shadowBottom,
    shadowWidth,
    shadowHeight,
    feetLinePx,
    containerBottom,
  } = useMemo(() => {
    const catScreen = catCoordinateSystem.catToScreen(catWorldCoords);
    const ground = catCoordinateSystem.catToScreen({ x: catWorldCoords.x, y: 0, z: catWorldCoords.z });
    const baselineY = shadowCenterOverride ?? ground.y;
    // const floorRatio = catCoordinateSystem.getFloorRatio(); // Removed unused variable
    const shadowLayout = computeShadowLayout({ x: catScreen.x, y: baselineY, scale: ground.scale }, catWorldCoords.y);

    const widthPx = 300 * ground.scale;
    // Avoid rounding X so horizontal motion stays smooth without 1px jitter
    // Apply sub-pixel smoothing for smoother movement
    const leftPx = catScreen.x - widthPx / 2;
    const heightPx = widthPx * (VIEWBOX_H / VIEWBOX_W);
    const footGapPx = ((VIEWBOX_H - FEET_LINE_Y) / VIEWBOX_H) * heightPx;
    // Scale jump height based on z position for perspective depth
    const jumpDeltaPx = catLift(catWorldCoords.y, catScreen.scale);
    const baselineRounded = Math.round(baselineY);
    const containerBottom = Math.max(0, baselineRounded);
    const clampDelta = containerBottom - baselineRounded;

    // Optional live mass box measurement
    let massVB = lastMassBoxVBRef.current || { x: MASS_LEFT, y: MASS_TOP, width: MASS_RIGHT - MASS_LEFT, height: MASS_BOTTOM - MASS_TOP };
    // Measure once to avoid animation-induced jitter in mass box
    if (!lastMassBoxVBRef.current) {
      try {
        if (catRef.current) {
          const svg = catRef.current as unknown as SVGSVGElement;
          const bodyNode = svg.querySelector('#body') as SVGGElement | null;
          const headNode = svg.querySelector('#head') as SVGGElement | null;
          if (bodyNode && headNode && typeof (bodyNode as unknown as { getBBox?: () => DOMRect }).getBBox === 'function' && typeof (headNode as unknown as { getBBox?: () => DOMRect }).getBBox === 'function') {
            const b1 = (bodyNode as unknown as { getBBox: () => DOMRect }).getBBox();
            const b2 = (headNode as unknown as { getBBox: () => DOMRect }).getBBox();
            const x = Math.min(b1.x, b2.x);
            const y = Math.min(b1.y, b2.y);
            const right = Math.max(b1.x + b1.width, b2.x + b2.width);
            const bottom = Math.max(b1.y + b1.height, b2.y + b2.height);
            massVB = { x, y, width: right - x, height: bottom - y };
            lastMassBoxVBRef.current = massVB;
          }
        }
      } catch {
        // ignore
      }
    }

    const scaleY = heightPx / VIEWBOX_H;
    const deltaMassFromFeetPx = (FEET_LINE_Y - (massVB.y + massVB.height)) * scaleY;
    const massBottomOffsetPx = footGapPx + deltaMassFromFeetPx;
    const innerTranslateY = massBottomOffsetPx + clampDelta - jumpDeltaPx;
    const visualBottomPx = containerBottom - innerTranslateY;

    const massCenterOffsetPx = (((massVB.x + massVB.width / 2) - VIEWBOX_W / 2) / VIEWBOX_W) * widthPx;
    const sLeftRaw = catScreen.x - shadowLayout.width / 2 + massCenterOffsetPx;
    const sLeft = sLeftRaw; // Use sub-pixel precision for smoother movement
    const sBottom = Math.round((baselineRounded) - Math.round(shadowLayout.height) / 2);

    const feetPx = Math.round(visualBottomPx + footGapPx);
    const massBottomPx = Math.round(visualBottomPx + (footGapPx + ((FEET_LINE_Y - (massVB.y + massVB.height)) * scaleY)));

    return {
      catLeftPx: leftPx,
      catBottomPx: visualBottomPx,
      catWidthPx: widthPx,
      catHeightPx: heightPx,
      catInnerTranslateY: innerTranslateY,
      shadowLeft: sLeft,
      shadowBottom: sBottom,
      shadowWidth: shadowLayout.width,
      shadowHeight: shadowLayout.height,
      feetLinePx: feetPx,
      massBottomLinePx: massBottomPx,
      containerBottom,
    };
  }, [catWorldCoords, shadowCenterOverride, catRef]);

  // Direct DOM mutation on every world-tick for smooth frame-by-frame updates.
  // Uses sub-pixel precision throughout to avoid 1px snapping jitter.
  useEffect(() => {
    if (!entityId) return;
    const onTick = () => {
      const t = world.transforms.get(entityId);
      if (!t) return;
      const shadow = world.shadows.get(entityId);
      const catScreen = catCoordinateSystem.catToScreen(t);
      const ground = catCoordinateSystem.catToScreen({ x: t.x, y: 0, z: t.z });
      const baselineY = shadow?.centerY ?? ground.y;
      const massVB = lastMassBoxVBRef.current || { x: MASS_LEFT, y: MASS_TOP, width: MASS_RIGHT - MASS_LEFT, height: MASS_BOTTOM - MASS_TOP };
      const shadowLayout = computeShadowLayout({ x: catScreen.x, y: baselineY, scale: ground.scale }, t.y);
      const widthPx = 300 * ground.scale;
      const leftPx = catScreen.x - widthPx / 2;
      const heightPx = widthPx * (VIEWBOX_H / VIEWBOX_W);
      const footGapPx = ((VIEWBOX_H - FEET_LINE_Y) / VIEWBOX_H) * heightPx;
      const jumpDeltaPx = catLift(t.y, catScreen.scale);
      const cBottom = Math.max(0, baselineY);
      const scaleY = heightPx / VIEWBOX_H;
      const deltaMassFromFeetPx = (FEET_LINE_Y - (massVB.y + massVB.height)) * scaleY;
      const massBottomOffsetPx = footGapPx + deltaMassFromFeetPx;
      const innerTranslateY = massBottomOffsetPx - jumpDeltaPx;
      const massCenterOffsetPx = (((massVB.x + massVB.width / 2) - VIEWBOX_W / 2) / VIEWBOX_W) * widthPx;
      const sLeft = catScreen.x - shadowLayout.width / 2 + massCenterOffsetPx;
      const sBottom = baselineY - shadowLayout.height / 2;

      if (containerRef.current) {
        containerRef.current.style.transform = `translate3d(${leftPx.toFixed(2)}px, 0, 0)`;
        containerRef.current.style.bottom = `${cBottom.toFixed(2)}px`;
        containerRef.current.style.width = `${widthPx.toFixed(2)}px`;
        containerRef.current.style.zIndex = String(layerForZ(t.z, 'entity'));
      }
      if (bobberRef.current) {
        const seat = world.seats.get(entityId);
        const pose =
          seat?.use !== 'in' ? '' : world.catWishes.get(entityId)?.asleep ? 'curled' : 'squeezed';
        if (bobberRef.current.dataset.pose !== pose) bobberRef.current.dataset.pose = pose;
      }
      if (innerRef.current) {
        innerRef.current.style.transform = `translate3d(0, ${innerTranslateY.toFixed(2)}px, 0)`;
      }
      if (shadowContainerRef.current) {
        shadowContainerRef.current.style.transform = `translate3d(${sLeft.toFixed(2)}px, 0, 0)`;
        shadowContainerRef.current.style.bottom = `${sBottom.toFixed(2)}px`;
        shadowContainerRef.current.style.width = `${shadowLayout.width.toFixed(2)}px`;
        shadowContainerRef.current.style.zIndex = String(layerForZ(t.z, 'shadow'));
        // Up on something, the floor is too far away for a shadow.
        shadowContainerRef.current.style.opacity = (world.seats.get(entityId)?.y ?? 0) > 1 ? '0' : '1';
      }
    };
    window.addEventListener('world-tick', onTick);
    return () => window.removeEventListener('world-tick', onTick);
  }, [entityId, world]);

  const shadowStyle: React.CSSProperties = {
    position: 'absolute',
    left: '0px',
    bottom: `${shadowBottom}px`,
    transform: `translate3d(${shadowLeft.toFixed(2)}px, 0, 0)`,
    width: `${shadowWidth}px`,
    height: 'auto',
    zIndex: layerForZ(catWorldCoords.z ?? 0, 'shadow'),
    willChange: 'transform',
  };

  const catContainerStyle: React.CSSProperties = {
    position: 'absolute',
    left: '0px',
    bottom: `${Math.round(containerBottom)}px`,
    transform: `translate3d(${catLeftPx.toFixed(2)}px, 0, 0)`,
    width: `${catWidthPx}px`,
    height: 'auto',
    zIndex: layerForZ(catWorldCoords.z ?? 0, 'entity'),
    willChange: 'transform',
  };

  // Dev-only: publish screen-space speed and DOM animation state for HUD/DevPanel.
  // Merged into a single world-tick listener (no separate RAF chain in production).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const onTick = () => {
      const now = performance.now();
      const rect = containerRef.current?.getBoundingClientRect?.();
      const centerX = rect ? Math.round(rect.left + rect.width / 2) : 0;
      const prevX = prevScreenCenterXRef.current ?? centerX;
      const dtMs = Math.max(1, now - (lastTickTsRef.current || now));
      let dx = Math.abs(centerX - prevX);
      if (dx < 0.99) dx = 0;
      const inst = (dx / dtMs) * 1000;
      const alpha = 0.25;
      smoothedScreenSpeedRef.current = smoothedScreenSpeedRef.current * (1 - alpha) + inst * alpha;
      prevScreenCenterXRef.current = centerX;
      lastTickTsRef.current = now;
      try {
        world.debug.walkSpeedInst = inst;
        world.debug.walkSpeedScreen = smoothedScreenSpeedRef.current;
        const innerEl = innerRef.current;
        const bobEl = bobberRef.current;
        const cs = bobEl ? getComputedStyle(bobEl) : null;
        const domWalking = Boolean(innerEl?.classList.contains('walking'));
        world.debug.walkingProp = Boolean(walking);
        world.debug.domWalkingClass = domWalking;
        world.debug.domBobAnimating = Boolean(cs && cs.animationName && cs.animationName !== 'none');
        world.debug.domBobAnimationName = cs?.animationName || null;
        world.debug.domBobPlayState = cs?.animationPlayState || null;
        const ampl = bobEl ? getComputedStyle(bobEl).getPropertyValue('--bob-ampl') : '';
        world.debug.domBobAmpl = ampl?.trim?.() || '';
        world.debug.walking = domWalking;
      } catch {
        // no-op
      }
    };
    window.addEventListener('world-tick', onTick);
    return () => window.removeEventListener('world-tick', onTick);
  }, [world, walking]);

  return (
    <>
      <div ref={shadowContainerRef} className="cat-shadow-container" style={shadowStyle}>
        <div
          className="cat-shadow-simple"
          style={{
            position: 'relative',
            width: '100%',
            height: `${shadowHeight}px`,
            borderRadius: '50%',
            background: CAT_SHADOW,
            transform: `translate(${SHADOW_OFFSET_X}px, 0px)`,
            zIndex: 1,
          }}
        />
      </div>
      <div ref={containerRef} className={`cat-container cat-tight`} style={catContainerStyle}>
        <div ref={innerRef} className={`cat-inner${walking ? ' walking' : ''}`} style={{ transform: `translate3d(0, ${catInnerTranslateY.toFixed(2)}px, 0)`, ['--bob-ampl' as unknown as string]: walking ? '3px' : '0px' }}>
          <div ref={bobberRef} className="cat-walk-bobber">
            {React.cloneElement(catElement, { ref: catRef } as React.RefAttributes<SVGSVGElement>)}
          </div>
        </div>
      </div>

      {overlayEnabled && (
        <>
          {/* Baseline (shadow center) */}
          <div
            style={{
              position: 'absolute',
              left: `${Math.round(catLeftPx + catWidthPx / 2) - 120}px`,
              bottom: `${Math.round(containerBottom)}px`,
              width: '240px',
              height: '2px',
              background: '#0096ff',
              zIndex: layerForZ(catWorldCoords.z ?? 0) + 10,
              pointerEvents: 'none',
            }}
          />
          {(() => {
            const vb = lastMassBoxVBRef.current || { x: MASS_LEFT, y: MASS_TOP, width: MASS_RIGHT - MASS_LEFT, height: MASS_BOTTOM - MASS_TOP };
            const leftPx = Math.round(catLeftPx + (vb.x / VIEWBOX_W) * catWidthPx);
            const widthPx = Math.round((vb.width / VIEWBOX_W) * catWidthPx);
            const scaleY = catHeightPx / VIEWBOX_H;
            const bottomPx = Math.round(catBottomPx + ((FEET_LINE_Y - (vb.y + vb.height)) * scaleY) + ((VIEWBOX_H - FEET_LINE_Y) / VIEWBOX_H) * catHeightPx);
            const heightPx = Math.round(vb.height * scaleY);
            return <MassBoxOverlay left={leftPx} bottom={bottomPx} width={widthPx} height={heightPx} />;
          })()}
          {/* Feet line for reference */}
          <div
            style={{
              position: 'absolute',
              left: `${Math.round(catLeftPx + catWidthPx / 2) - 120}px`,
              bottom: `${Math.round(feetLinePx)}px`,
              width: '240px',
              height: '2px',
              background: '#ff5050',
              zIndex: layerForZ(catWorldCoords.z ?? 0) + 10,
              pointerEvents: 'none',
            }}
          />
        </>
      )}
    </>
  );
};

export default CatView;


