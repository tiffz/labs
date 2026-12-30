import { catCoordinateSystem } from '../../services/CatCoordinateSystem';
import { computeShadowLayout } from '../../services/ShadowLayout';

export interface MassBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface OverlayFrameInput {
  catWorldCoords: { x: number; y: number; z: number };
  shadowCenterOverride?: number;
  svg: SVGSVGElement | null;
  /** The last measured body, for when the drawing cannot be measured. */
  lastMassBox: MassBox | null;
  shadowContainer: HTMLElement | null;
  catContainer: HTMLElement | null;
}

// Fixed geometry from SVG viewBox for stable anchors (avoid animation-induced drift)
// Pull from central constants to keep consistency across systems
const VIEWBOX_W = 220;
const VIEWBOX_H = 200;
const FEET_LINE_Y = 185; // stable feet line in viewBox coords
// const FOOT_GAP_RATIO = (VIEWBOX_H - FEET_LINE_Y) / VIEWBOX_H; // kept for reference
// Default logical mass box for perceived body (ignored if SVG-driven box available)
const MASS_LEFT = 48;   // viewBox units
const MASS_RIGHT = 162; // viewBox units
const MASS_TOP = 62;    // viewBox units
const MASS_BOTTOM = 182; // viewBox units
const MASS_CENTER_X = (MASS_LEFT + MASS_RIGHT) / 2;

/**
 * Works out where the cat, its feet and its shadow should be, and leaves the numbers on
 * `window.__CAT_LAST_OVERLAY__` for debug snapshots. Returns the measured body. CatView draws the cat.
 */
export function recordOverlayFrame({
  catWorldCoords,
  shadowCenterOverride,
  svg,
  lastMassBox,
  shadowContainer,
  catContainer,
}: OverlayFrameInput): MassBox | null {
  // SHADOW SYSTEM CONFIG comes from shared ShadowLayout for test parity

  // Convert cat coordinates to screen position
  // Use world X directly (camera is applied by world transform),
  // and use projected Y/scale from the coordinate system
  const catScreenPosition = catCoordinateSystem.catToScreen(catWorldCoords);
  const scale = catScreenPosition.scale;

  // No runtime measurement; use fixed geometry to avoid drift from animations

  // Compute shadow from ground projection (y locked at 0) or use override from ECS
  const groundScreen = catCoordinateSystem.catToScreen({ x: catWorldCoords.x, y: 0, z: catWorldCoords.z });
  const baselineY = shadowCenterOverride ?? groundScreen.y;
  const shadowLayout = computeShadowLayout({ x: catScreenPosition.x, y: baselineY, scale: groundScreen.scale }, 0);


  const roundedCatLeft = Math.round(catScreenPosition.x);
  // Shadow dimensions - scale already calculated
  const SHADOW_WIDTH = Math.round(shadowLayout.width);
  const SHADOW_HEIGHT = Math.round(shadowLayout.height);
  // Remove ratio-based coupling; we will anchor feet to ground baseline
  // Compute absolute-positioned cat container without transforms
  const catWidthPx = 300 * scale;
  const catLeftPx = Math.round(roundedCatLeft - catWidthPx / 2);
  // Use SVG foot anchor so feet meet baseline irrespective of extra viewBox padding
  const catHeightPx = catWidthPx * (VIEWBOX_H / VIEWBOX_W);
  // Foot gap must scale with vertical dimension (height), not width
  const footGapPx = (VIEWBOX_H - FEET_LINE_Y) / VIEWBOX_H * catHeightPx;
  // Apply current jump delta (cat y above ground) to keep vertical movement visible
  const jumpDeltaPx = Math.max(0, catScreenPosition.y - groundScreen.y); // no rounding for invariance
  // Body center bias set to 0 to avoid perceived horizontal shift scaling with Z
  // Minimal model: no clamps, no rims – pure math from coordinate system
  // Visibility-safe render: clamp container and translate inner so on-screen top stays at baseline
  const groundY = baselineY;
  // Maintain constant visual overlap across scales at all Z:
  // Align the bottom of the visual mass box (body/head envelope) to the shadow center
  // Strategy:
  // - Place container bottom at the baseline (shadow center)
  // - Shift inner SVG up by the offset from container-bottom → mass-bottom so mass-bottom sits on the baseline
  const FEET_OFFSET_PX = 0;
  const baseline = groundY + FEET_OFFSET_PX;
  // Snap baseline to whole pixels to eliminate subpixel gaps in screenshots
  const baselineRounded = Math.round(baseline);
  // Container anchored to baseline; clamp to viewport bottom for safety
  const unclampedContainerBottom = baselineRounded;
  const catContainerBottomPx = Math.max(0, unclampedContainerBottom);
  const clampDelta = catContainerBottomPx - unclampedContainerBottom; // >= 0 when clamped
  // Compute mass-bottom offset from container-bottom in pixels
  const vbForMass = lastMassBox || { x: MASS_LEFT, y: MASS_TOP, width: MASS_RIGHT - MASS_LEFT, height: MASS_BOTTOM - MASS_TOP };
  const scaleY = catHeightPx / VIEWBOX_H;
  const deltaMassFromFeetPx = (FEET_LINE_Y - (vbForMass.y + vbForMass.height)) * scaleY; // positive if mass-bottom is above feet
  const massBottomOffsetPx = footGapPx + deltaMassFromFeetPx;
  // Translate inner up by mass-bottom offset; subtract jump delta so jumps move the body upward
  const catInnerTranslateY = massBottomOffsetPx + clampDelta - jumpDeltaPx; // positive moves down, negative up
  // Visual bottom equals container bottom minus inner translate (CSS translateY positive moves down)
  const catBottomPx = catContainerBottomPx - catInnerTranslateY;
  // Derive shadow vertical position directly from cat feet line for exact lock
  const floorHeight = catCoordinateSystem.getFloorDimensions().screenHeight;
  // Anchor the shadow so its CENTER equals the ground baseline (feet baseline)
  const desiredShadowCenter = Math.min(baselineRounded, floorHeight);
  const adjustedShadowBottom = desiredShadowCenter - (SHADOW_HEIGHT / 2); // allow negative; parent overflow is visible
  const shadowTopPx = adjustedShadowBottom + SHADOW_HEIGHT; // top is center + height/2
  const shadowCenterPx = adjustedShadowBottom + (SHADOW_HEIGHT / 2);
  // Use bottom-based anchoring to match cat container and avoid top/bottom conversion drift
  // Add walking class when moving horizontally at ground (simple heuristic via last position)

  // Determine mass box from live SVG when available
  let massBoxVB = lastMassBox;
  try {
    if (svg) {
      const bodyNode = svg.querySelector('#body') as unknown as SVGGElement | null;
      const headNode = svg.querySelector('#head') as unknown as SVGGElement | null;
      if (
        bodyNode &&
        headNode &&
        typeof (bodyNode as unknown as { getBBox?: () => DOMRect }).getBBox === 'function' &&
        typeof (headNode as unknown as { getBBox?: () => DOMRect }).getBBox === 'function'
      ) {
        const b1 = (bodyNode as unknown as { getBBox: () => DOMRect }).getBBox();
        const b2 = (headNode as unknown as { getBBox: () => DOMRect }).getBBox();
        const x = Math.min(b1.x, b2.x);
        const y = Math.min(b1.y, b2.y);
        const right = Math.max(b1.x + b1.width, b2.x + b2.width);
        const bottom = Math.max(b1.y + b1.height, b2.y + b2.height);
        massBoxVB = { x, y, width: right - x, height: bottom - y };
      }
    }
  } catch {
    // ignore SVG measurement failures; fall back to default mass box
  }

  const effectiveMassCenterXVB = massBoxVB ? (massBoxVB.x + massBoxVB.width / 2) : MASS_CENTER_X;
  // Perceived mass center offset in px from geometric center
  const massCenterOffsetPx = ((effectiveMassCenterXVB - VIEWBOX_W / 2) / VIEWBOX_W) * catWidthPx;
  const adjustedShadowLeft = Math.round(catScreenPosition.x - SHADOW_WIDTH / 2 + massCenterOffsetPx);
  // Precompute key baselines for debug overlay
  const feetLinePxExact = catBottomPx + footGapPx;
  const massBottomLinePxExact = catBottomPx + (footGapPx + ((FEET_LINE_Y - ((massBoxVB || { x: MASS_LEFT, y: MASS_TOP, width: MASS_RIGHT - MASS_LEFT, height: MASS_BOTTOM - MASS_TOP }).y + (massBoxVB || { x: MASS_LEFT, y: MASS_TOP, width: MASS_RIGHT - MASS_LEFT, height: MASS_BOTTOM - MASS_TOP }).height)) * (catHeightPx / VIEWBOX_H)));
  const feetLinePx = Math.round(feetLinePxExact);
  const massBottomLinePx = Math.round(massBottomLinePxExact);
  // Debug logging (throttled) to analyze drift behaviors end-to-end and expose to snapshots
  if (typeof window !== 'undefined' && (window as unknown as { __CAT_DEBUG__?: boolean }).__CAT_DEBUG__ !== false) {
    const now = performance.now();
    const w = window as unknown as { __catShadowLastLogTs?: number };
    w.__catShadowLastLogTs = w.__catShadowLastLogTs || 0;
      if (now - (w.__catShadowLastLogTs ?? 0) > 200) {
      w.__catShadowLastLogTs = now;
       const shadowCenterX = adjustedShadowLeft + SHADOW_WIDTH / 2;
      const catPerceivedCenterX = roundedCatLeft + Math.round(massCenterOffsetPx);
      const shadowRect = shadowContainer?.getBoundingClientRect?.();
      const catRect = catContainer?.getBoundingClientRect?.();
      const worldEl = document.querySelector('.world-content') as HTMLElement | null;
      const worldTransform = worldEl ? getComputedStyle(worldEl).transform : undefined;
      const frame = {
        world: catWorldCoords,
        catScreen: catScreenPosition,
        groundScreen,
        shadow: {
          bottom: shadowLayout.bottom,
          width: SHADOW_WIDTH,
          height: SHADOW_HEIGHT,
        },
        layout: {
          catWidthPx,
          catHeightPx,
          footGapPx,
          jumpDeltaPx,
          zBackCorrectionPx: 0,
          catBottomPx: catBottomPx,
          containerCenterPx: roundedCatLeft,
          adjustedShadowLeft,
          massCenterOffsetPx,
          massBox: (() => {
            const scaleY = catHeightPx / VIEWBOX_H;
            const vb = massBoxVB || { x: MASS_LEFT, y: MASS_TOP, width: MASS_RIGHT - MASS_LEFT, height: MASS_BOTTOM - MASS_TOP };
            const leftPx = catLeftPx + (vb.x / VIEWBOX_W) * catWidthPx;
            const widthPx = (vb.width / VIEWBOX_W) * catWidthPx;
             const bottomPx = massBottomLinePxExact;
            const heightPx = vb.height * scaleY;
            return { leftPx, bottomPx, widthPx, heightPx };
          })(),
        },
         measures: {
          feetLinePx,
          massBottomLinePx,
          visualShadowTopPx: shadowTopPx,
          visualShadowCenterPx: shadowCenterPx,
          feetDeltaPx: feetLinePx - shadowCenterPx,
          massDeltaPx: massBottomLinePx - shadowCenterPx,
          horizontalDeltaPx: Math.round(catPerceivedCenterX - shadowCenterX),
          catPerceivedCenterX,
          shadowCenterX,
        },
        domRects: {
          shadow: shadowRect ? { left: shadowRect.left, top: shadowRect.top, width: shadowRect.width, height: shadowRect.height } : null,
          cat: catRect ? { left: catRect.left, top: catRect.top, width: catRect.width, height: catRect.height } : null,
          worldTransform,
        },
      };
      (window as unknown as { __CAT_LAST_OVERLAY__?: unknown }).__CAT_LAST_OVERLAY__ = frame;
    }
  }
  // Track last X to toggle walking animation heuristically
  if (typeof window !== 'undefined') {
    (window as unknown as { __prevCatX?: number }).__prevCatX = catWorldCoords.x;
  }
  return massBoxVB;
}
