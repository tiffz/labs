import React, { useState, useEffect, useLayoutEffect, useInsertionEffect, useRef, useCallback, useSyncExternalStore } from 'react';
import BottomControlSvgIcon from '../../icons/BottomControlSvgIcon';
import { cameraRange, catCoordinateSystem, initialSidePanelHeight } from '../../services/CatCoordinateSystem';
import { ViewportProvider } from '../../context/ViewportContext';
import { useWorld } from '../../context/useWorld';
import type { World } from '../../engine';
import { lookOf } from '../../furniture/look';

// Viewport width calculation (for centering UI elements, not limiting camera)
const getSidePanelWidth = () => {
  if (typeof window === 'undefined') return 450;
  const width = window.innerWidth;
  if (width <= 768) return 0;
  if (width <= 1024) return 350;
  if (width <= 1200) return 400;
  return 450;
};

const subscribeToRoom = (listener: () => void) => catCoordinateSystem.subscribe(listener);
const readFloorRatio = () => catCoordinateSystem.getFloorRatio();

interface World2DProps {
  children: React.ReactNode;
  className?: string;
  catWorldPosition?: { x: number; y?: number; z?: number };
  enableCameraFollow?: boolean;
  wandMode?: boolean;
  onWandToggle?: () => void;
  playerControlMode?: boolean;
  onToggleRunMode?: () => void;
  /** The ending: the camera goes back to the cat, wherever you were looking. */
  isSitting?: boolean;
  /** You are reading: the view stays where it is. */
  isStill?: boolean;
  onViewportChange?: (floorRatio: number, isResizing: boolean) => void;
}

/** Long enough to see what you bought. */
const SHOW_MS = 2200;
/** The width of a round button and its gap. */
const CLEAR_PX = 56;

/** Where a thing in the room begins and ends, in the picture. */
function sidesOf(world: World, id: string): { left: number; right: number } | null {
  const at = world.transforms.get(id);
  const renderable = world.renderables.get(id);
  const look = renderable && lookOf(renderable);
  if (!at || !look) return null;
  const { x, scale } = catCoordinateSystem.catToScreen({ x: at.x, y: 0, z: at.z });
  const half = ((look.bounds.right - look.bounds.left) * look.scale * scale) / 2;
  return { left: x - half, right: x + half };
}

const World2D: React.FC<World2DProps> = ({ 
  children, 
  className = '', 
  catWorldPosition = { x: 560 },
  enableCameraFollow = true,
  wandMode = false,
  onWandToggle,
  playerControlMode = false,
  onToggleRunMode,
  isSitting = false,
  isStill = false,
}) => {
  const world = useWorld();
  
  
  const [sidePanelWidth, setSidePanelWidth] = useState(getSidePanelWidth);
  const [sidePanelHeight, setSidePanelHeight] = useState(initialSidePanelHeight);
  const [viewportWidth, setViewportWidth] = useState(() => {
    if (typeof window !== 'undefined') {
      const currentSidePanelWidth = getSidePanelWidth();
      return window.innerWidth - currentSidePanelWidth;
    }
    return 800;
  });

  // Camera position is stored as a ref (NOT React state) to allow direct DOM mutation
  // on the same frame as cat position updates, eliminating the 1-frame desync that
  // causes jitter when using React state for the camera transform.
  const cameraXRef = useRef(0);
  const worldContentRef = useRef<HTMLDivElement | null>(null);
  const cameraTargetRef = useRef(0);
  
  // Track when manual centering is happening to prevent camera following override
  const isManualCenteringRef = useRef(false);
  const centerTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  /** After keyboard/button pan, skip smooth follow until idle so follow does not erase pan next tick. */
  const suppressCameraFollowUntilRef = useRef(0);
  const MANUAL_PAN_SUPPRESS_MS = 1200;
  const shownRef = useRef({ id: '', until: 0 });
  /** Long enough to look round the room. The middle button, or a pet, goes back to the cat. */
  const LOOK_ROUND_MS = 20_000;

  // Which ends the camera has reached. Only the pan buttons need this, so it changes rarely.
  const [atLeftEnd, setAtLeftEnd] = useState(false);
  const [atRightEnd, setAtRightEnd] = useState(false);

  const clampCameraX = useCallback(
    (x: number) => {
      const range = cameraRange(catCoordinateSystem.getWorldWidthPx(), viewportWidth);
      return Math.max(range.min, Math.min(range.max, x));
    },
    [viewportWidth]
  );

  // Apply camera position to DOM and coordinate system in a single call.
  // This is the ONLY path that visually moves the camera.
  const applyCameraX = useCallback((newX: number) => {
    cameraXRef.current = newX;
    if (worldContentRef.current) {
      worldContentRef.current.style.transform = `translate3d(${(-newX).toFixed(2)}px, 0, 0)`;
    }
    catCoordinateSystem.setCameraX(newX);
    const range = cameraRange(catCoordinateSystem.getWorldWidthPx(), viewportWidth);
    setAtLeftEnd(newX <= range.min);
    setAtRightEnd(newX >= range.max);
  }, [viewportWidth]);
  
  const [isResizing, setIsResizing] = useState(false);
  const resizeDebounceRef = React.useRef<number | null>(null);
  
  const floorRatio = useSyncExternalStore(subscribeToRoom, readFloorRatio, readFloorRatio);

  /** You look round by yourself, so the view stops showing what you bought. */
  const stopShowing = () => {
    shownRef.current = { id: '', until: 0 };
  };

  const centerCatOnScreen = useCallback(() => {
    stopShowing();
    isManualCenteringRef.current = true;
    suppressCameraFollowUntilRef.current = 0;

    const catScreenPos = catCoordinateSystem.catToScreen({
      x: catWorldPosition.x,
      y: catWorldPosition.y ?? 0,
      z: catWorldPosition.z ?? (1200 * 0.6)
    });
    
    const idealCameraX = catScreenPos.x - viewportWidth / 2;
    const clampedCameraX = clampCameraX(idealCameraX);
    
    applyCameraX(clampedCameraX);
    cameraTargetRef.current = clampedCameraX;
    
    if (centerTimeoutRef.current) {
      clearTimeout(centerTimeoutRef.current);
    }
    centerTimeoutRef.current = setTimeout(() => {
      isManualCenteringRef.current = false;
      centerTimeoutRef.current = null;
    }, 500);
  }, [catWorldPosition.x, catWorldPosition.y, catWorldPosition.z, viewportWidth, applyCameraX, clampCameraX]);
  

  // Keep a ref to centerCatOnScreen so the mount/resize effect doesn't
  // re-fire when catWorldPosition changes (which would block the camera lerp).
  const centerCatOnScreenRef = useRef(centerCatOnScreen);
  useInsertionEffect(() => {
    centerCatOnScreenRef.current = centerCatOnScreen;
  });

  // Update viewport dimensions on window resize and recenter camera. A layout effect, as are the two
  // below: the first frame must already show the room in place, or a slow phone paints it and then
  // slides it across.
  useLayoutEffect(() => {
    const measureRoom = () => {
      catCoordinateSystem.batchUpdate(() => {
        catCoordinateSystem.setSidePanelWidth(getSidePanelWidth());
        catCoordinateSystem.setSidePanelHeight(initialSidePanelHeight());
        catCoordinateSystem.updateViewport();
      });
    };

    const centerWhenSettled = () => {
      if (resizeDebounceRef.current) {
        window.clearTimeout(resizeDebounceRef.current);
      }
      resizeDebounceRef.current = window.setTimeout(() => {
        centerCatOnScreenRef.current();
        setIsResizing(false);
        resizeDebounceRef.current = null;
      }, 200);
    };

    const handleResize = () => {
      setIsResizing(true);
      setSidePanelWidth(getSidePanelWidth());
      setSidePanelHeight(initialSidePanelHeight());
      setViewportWidth(window.innerWidth - getSidePanelWidth());
      measureRoom();
      centerWhenSettled();
    };

    // State already holds the size on the first render. Only the room needs measuring.
    measureRoom();
    centerWhenSettled();

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Center on initial mount and when viewport dimensions actually change
  useLayoutEffect(() => {
    if (viewportWidth > 0 && !isResizing) {
      centerCatOnScreenRef.current();
    }
  }, [viewportWidth, isResizing]);

  // Smooth camera follow via world-tick with lerp interpolation.
  // Reads cat position directly from ECS transforms (not props) so the camera
  // and cat DOM updates happen synchronously in the same world-tick frame.
  useEffect(() => {
    if (!enableCameraFollow) return;
    let cachedCatId: string | null = null;
    const onTick = () => {
      if (isStill || isManualCenteringRef.current) return;
      const now = performance.now();
      if (world.arrival) {
        shownRef.current = { id: world.arrival, until: now + SHOW_MS };
        world.arrival = undefined;
        // What you just bought matters more than where you looked before.
        suppressCameraFollowUntilRef.current = 0;
      }
      const isShowing = shownRef.current.id !== '';
      const sides = !isSitting && now < shownRef.current.until ? sidesOf(world, shownRef.current.id) : null;
      if (!sides) stopShowing();
      if (!isSitting && !sides && now < suppressCameraFollowUntilRef.current) return;

      // Cache the cat entity ID to avoid Map scan every frame
      if (!cachedCatId || !world.transforms.get(cachedCatId)) {
        const existing = Array.from(world.renderables.entries()).find(([, r]) => r.kind === 'cat');
        cachedCatId = existing?.[0] ?? null;
      }
      if (!cachedCatId) return;
      const t = world.transforms.get(cachedCatId);
      if (!t) return;
      // The feather stays where your hand is, so a view that slid along would pull it away from the leap.
      if (wandMode && !sides && t.y > 0.5) return;

      const catScreenPos = catCoordinateSystem.catToScreen({ x: t.x, y: t.y, z: t.z });
      const vpWidth = viewportWidth;
      const atCat = catScreenPos.x - vpWidth / 2;
      // No further from the cat than it takes to see the whole of the new thing, clear of the buttons.
      cameraTargetRef.current = clampCameraX(
        sides ? Math.min(sides.left - CLEAR_PX, Math.max(sides.right + CLEAR_PX - vpWidth, atCat)) : atCat
      );

      const LERP = 0.15;
      const diff = cameraTargetRef.current - cameraXRef.current;
      const isStepping = isShowing && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (Math.abs(diff) < 0.5 || isStepping) {
        if (cameraXRef.current !== cameraTargetRef.current) {
          applyCameraX(cameraTargetRef.current);
        }
      } else {
        applyCameraX(cameraXRef.current + diff * LERP);
      }
    };
    window.addEventListener('world-tick', onTick);
    return () => window.removeEventListener('world-tick', onTick);
  }, [enableCameraFollow, isSitting, isStill, wandMode, viewportWidth, world, applyCameraX, clampCameraX]);

  // Handle keyboard controls (camera pan when NOT in player control mode)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (playerControlMode) return;
      const panSpeed = 60;
      if (e.key === 'ArrowLeft') {
        stopShowing();
        suppressCameraFollowUntilRef.current = performance.now() + MANUAL_PAN_SUPPRESS_MS;
        applyCameraX(clampCameraX(cameraXRef.current - panSpeed));
      } else if (e.key === 'ArrowRight') {
        stopShowing();
        suppressCameraFollowUntilRef.current = performance.now() + MANUAL_PAN_SUPPRESS_MS;
        applyCameraX(clampCameraX(cameraXRef.current + panSpeed));
      } else if (e.key === 'ArrowUp') {
        centerCatOnScreen();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [playerControlMode, centerCatOnScreen, applyCameraX, clampCameraX]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (centerTimeoutRef.current) {
        clearTimeout(centerTimeoutRef.current);
      }
      if (resizeDebounceRef.current) {
        clearTimeout(resizeDebounceRef.current);
      }
    };
  }, []);

  catCoordinateSystem.setSidePanelWidth(sidePanelWidth);
  catCoordinateSystem.setSidePanelHeight(sidePanelHeight);

  // Update coordinate system only when panel dimensions change
  useLayoutEffect(() => {
    catCoordinateSystem.updateViewport();
  }, [sidePanelWidth, sidePanelHeight]);

  const recenterCamera = centerCatOnScreen;

  return (
    <div className={`world-2d-container ${className}`}>
      {/* Camera pan arrows hidden in player control mode */}
      {!playerControlMode && (
        <>
          <button 
            className="pan-button pan-left"
            onClick={() => {
              suppressCameraFollowUntilRef.current = performance.now() + LOOK_ROUND_MS;
              stopShowing();
              applyCameraX(clampCameraX(cameraXRef.current - 100));
            }}
            disabled={atLeftEnd}
          >
            ←
          </button>
          <button 
            className="pan-button pan-right"
            onClick={() => {
              suppressCameraFollowUntilRef.current = performance.now() + LOOK_ROUND_MS;
              stopShowing();
              applyCameraX(clampCameraX(cameraXRef.current + 100));
            }}
            disabled={atRightEnd}
          >
            →
          </button>
        </>
      )}

      {/* Bottom Center Control Buttons */}
      <div className="bottom-controls">
        {playerControlMode && <p className="walk-hint">Arrow keys walk. Space jumps.</p>}
        <button 
          className="control-button recenter-button"
          onClick={recenterCamera}
          title="Center on cat"
        >
          <BottomControlSvgIcon name="center" className="bottom-control-svg" />
        </button>
        {onWandToggle && (
          <button 
            className="control-button wand-button"
            onClick={onWandToggle}
            title={wandMode ? "Put away wand" : "Play with wand"}
          >
            <BottomControlSvgIcon name={wandMode ? 'close' : 'auto_fix_high'} className="bottom-control-svg" />
          </button>
        )}
        {onToggleRunMode && (
          <button
            className="control-button run-button"
            onClick={onToggleRunMode}
            title={playerControlMode ? "Stop walking the cat" : "Walk the cat with arrow keys"}
          >
            <BottomControlSvgIcon
              name={playerControlMode ? 'close' : 'directions_run'}
              className="bottom-control-svg"
            />
          </button>
        )}
      </div>

      {/* World Viewport */}
      <div className="world-viewport">
        <div 
          ref={worldContentRef}
          className="world-content" 
          style={{ 
            width: `${catCoordinateSystem.getWorldWidthPx()}px`,
            // Where the camera starts. applyCameraX moves it from then on, and React leaves it alone.
            transform: 'translate3d(0px, 0, 0)',
            '--floor-ratio': floorRatio.toString(),
            '--floor-height': `${Math.round(catCoordinateSystem.getFloorDimensions().screenHeight)}px`,
          } as React.CSSProperties}
          
        >
          {/* Sky/Background */}
          <div className="world-background">
            <div className="sky-gradient" />
          </div>
      
      {/* House Interior */}
      <div className="house-interior">
        {/* Back Wall */}
        <div className="back-wall">
          {/* Legacy CSS furniture removed - now handled by ECS system */}
        </div>
        
          {/* Legacy CSS furniture removed - now handled by ECS system */}
        
        {/* Floor */}
        <div className="floor">
          <div className="floor-pattern" />
          {/* Rug now handled by ECS system */}
        </div>
        
          {/* Game Content (Cat and UI elements) */}
          <div className="game-content-layer">
            <ViewportProvider floorRatio={floorRatio} isResizing={isResizing}>
              {children}
            </ViewportProvider>
          </div>
        </div>
      </div>
    </div>
  </div>
  );
};

export default World2D;
