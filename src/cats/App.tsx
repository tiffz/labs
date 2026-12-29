import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import ReactDOM from 'react-dom';
import SkipToMain from '../shared/components/SkipToMain';
import { useStableCallback } from './hooks/useStableCallback';

import { useMouseTracking } from './hooks/useMouseTracking';
import { usePlayerControls } from './hooks/usePlayerControls';
import { useInitialSpawn } from './hooks/useInitialSpawn';

// Analytics types
declare global {
  interface Window {
    labsAnalytics?: {
      trackEvent(eventName: string, parameters?: Record<string, unknown>): void;
    };
  }
}
// CatInteractionManager is used via Actor
import WorldRenderer from './components/game/WorldRenderer';
import { useWorld } from './context/useWorld';
// spawn functions now used via useInitialSpawn hook

import Heart from './components/game/Heart';
import Zzz from './components/game/Zzz';
import WandToy from './components/game/WandToy';
import World2D from './components/game/World2D';
import DevPanel from './components/ui/DevPanel';
import html2canvas from 'html2canvas';
import CurrencyDisplay from './components/ui/CurrencyDisplay';
import GamePanel from './components/panels/GamePanel';
import ItemCard from './components/panels/ItemCard';
import { rerollPrice, sellPrice } from './game/items';
import { useCatLife } from './hooks/useCatLife';
import { usePickedItem } from './hooks/usePickedItem';
import StoryCaption from './story/StoryCaption';

import { useCatSystem } from './hooks/useCatSystem';
import { useCatPositionNew } from './hooks/useCatPositionNew';

import { HeartSpawningService, type HeartVisuals } from './services/HeartSpawningService';
import { useAchievementSystem } from './hooks/useAchievementSystem';
import { useGameStateManager } from './hooks/useGameStateManager';
import { GameEconomyService } from './services/GameEconomyService';
import { newGame } from './game/newGame';
import { loadGame } from './game/save';
import { useSavedGame } from './game/useSavedGame';
import { ErrorReporter } from './components/ui/ErrorReporter';
import { catCoordinateSystem } from './services/CatCoordinateSystem';
import { ViewportProvider } from './context/ViewportContext';
import { readLabsDebugFromLocation } from '../shared/debug/readLabsDebugParams';
import { isLabsDebugFull } from '../shared/debug/labsDebugAccess';

import { spawnFurniture } from './engine/spawn';
import { BOUGHT_FURNITURE } from './furniture/room';
import { countPet } from './story/progress';
import { useStory } from './story/useStory';

import './styles/cats.css';

interface HeartType {
  id: number;
  x: number;
  y: number;
  translateX: number;
  rotation: number;
  scale: number;
  animationDuration: number;
}

interface ZzzType {
  id: number;
  x: number;
  y: number;
  translateX: number;
  rotation: number;
  scale: number;
}

/** A tab left in the background earns for this long at most. */
const MAX_AWAY_SECONDS = 60 * 60;

/** The Merits tab shows what you earned, so the story log stays the story's. */
const noNotification = () => {};

function App() {

  
  const world = useWorld();
  // Unified mouse tracking system
  const mouseState = useMouseTracking();
  
  const [initialState] = useState(() => loadGame() ?? newGame());
  const gameStateManager = useGameStateManager({ initialState });
  const { gameState } = gameStateManager;
  const { isWaiting, startOver } = useSavedGame(gameState, gameStateManager.updateState);
  
  // Viewport state management - centralized for both cat and furniture
  const [floorRatio, setFloorRatio] = useState(0.4);
  const [isResizing, setIsResizing] = useState(false);
  
  // Cat positioning for world-aware movement (new coordinate system)
  const { renderData } = useCatPositionNew();
  // ECS world coordinates for manual centering & debug snapshots.
  // Throttled to ~5fps to avoid re-rendering the entire App tree every frame;
  // the smooth camera follow in World2D reads directly from ECS.
  const [ecsCatWorldPosition, setEcsCatWorldPosition] = useState<{ x: number; y: number; z: number }>(() => renderData.worldCoordinates);
  useEffect(() => {
    let lastUpdate = 0;
    const THROTTLE_MS = 200;
    const onTick = () => {
      const now = performance.now();
      if (now - lastUpdate < THROTTLE_MS) return;
      lastUpdate = now;
      try {
        const existing = Array.from(world.renderables.entries()).find(([, r]) => r.kind === 'cat');
        const catId = existing?.[0];
        if (!catId) return;
        const t = world.transforms.get(catId);
        if (!t) return;
        setEcsCatWorldPosition(prev => (prev.x !== t.x || prev.y !== t.y || prev.z !== t.z) ? { x: t.x, y: t.y, z: t.z } : prev);
      } catch {/* ignore in tests */}
    };
    window.addEventListener('world-tick', onTick);
    return () => window.removeEventListener('world-tick', onTick);
  }, [world]);
  const catScreenPosition = renderData.screenPosition;
  const catPosition = renderData.worldCoordinates; // For backwards compatibility
  
  // The story and small observations share one log
  const notice = useStory(gameState, gameStateManager.updateState);
  const eventLoggers = useMemo(() => ({
    logPetting: () => notice('petting'),
    logPouncing: () => notice('pouncing'),
    logHappy: () => notice('happy'),
    logNoseClick: () => notice('noseClick'),
    logEarClick: () => notice('earClick'),
    logCheekPet: () => notice('cheekPet'),
  }), [notice]);

  
  // Initialize cat's rest and world position on mount
  // Position initialization is now handled automatically by the new coordinate system
  

  const { love, treats, thingQuantities } = gameState;


  const [hearts, setHearts] = useState<HeartType[]>([]);
  const [zzzs, setZzzs] = useState<ZzzType[]>([]);
  const zzzTimeoutRef = useRef<number | null>(null);
  const [trackableHeartId, setTrackableHeartId] = useState<number | null>(null);
  // Energy is now managed by useCatSystem only
  const [isDevMode, setIsDevMode] = useState(false);
  const [playerControlMode, setPlayerControlMode] = useState(false);
  // Removed: wandInitialPosition was unused
  
  // Restore sleep/drowsy state for proper Z spawning and cat behavior
  const [isSleeping, setIsSleeping] = useState(false);
  const [isDrowsy, setIsDrowsy] = useState(false);

  // Systems
  const { 
    earnedMerits, 
    availableMerits, 
    earnedAwards,
    availableAwards,
    trackSpecialAction 
  } = useAchievementSystem(gameState, gameStateManager.updateState, noNotification);
  
  // Heart spawning service
  const heartSpawningService = useMemo(() => {
    return new HeartSpawningService({
      onHeartSpawned: (heart: HeartVisuals) => {
        const newHeart: HeartType = {
          id: heart.id,
          x: heart.x,
          y: heart.y,
          translateX: heart.translateX,
          rotation: heart.rotation,
          scale: heart.scale,
          animationDuration: heart.animationDuration,
        };
        setHearts((currentHearts) => [...currentHearts, newHeart]);
      },
      onTrackableHeartSet: (heartId: number | null) => {
        setTrackableHeartId(heartId);
      }
    });
  }, []);


  // === Stable callbacks to prevent infinite loops ===
  const onLoveGained = useStableCallback<(amount: number) => void>((amount: number) => {
    petCat();
    gameStateManager.currency.addLove(amount);
    gameStateManager.updateState(countPet);
  });

  // Energy is now managed entirely by useCatSystem

  const onHeartSpawned = useStableCallback<(position: { x: number; y: number }) => void>((position: { x: number; y: number }) => {

    const newHeart: HeartType = {
      id: Date.now(),
      x: position.x,
      y: position.y,
      translateX: Math.random() * 40 - 20,
      rotation: Math.random() * 60 - 30,
      scale: 1.0,
      animationDuration: 1,
    };
    setHearts(currentHearts => [...currentHearts, newHeart]);
    // Remove heart after animation
    setTimeout(() => {
      setHearts(currentHearts => 
        currentHearts.filter(heart => heart.id !== newHeart.id)
      );
    }, 1000);
  });

  const onTrackableHeartSet = useStableCallback<(heartId: number | null) => void>((heartId: number | null) => {

    setTrackableHeartId(heartId);
  });

  const onTreatsGained = useStableCallback<(amount: number) => void>((amount: number) => {

    gameStateManager.currency.addTreats(amount);
  });

  // Create stable string keys for economy calculation dependencies to prevent unnecessary recalculations
  // Calculate all economic values using the centralized service
  // Only recalculate when structural game state changes, not when love/treats change from passive income
  const economy = useMemo(() => {
    return GameEconomyService.calculateEconomy(gameState);
  }, [gameState]);
  
  // Extract individual values for backwards compatibility
  const { baseLovePerInteraction } = economy;

  // === CAT SYSTEM (Clean Architecture) ===
  const {
    // Cat-specific state
    energy: catEnergy,
    isWandMode: wandMode,
    isPouncing,
    isPlaying,
    isShaking,
    isEarWiggling,
    isHappyPlaying,
    pounceTarget,
     
     // Actions
     actions: catActions,
    
    // Debug values
    pounceConfidence,
    cursorVelocity: lastVelocity,
    proximityMultiplier,
    movementNovelty,
    clickExcitement,
  } = useCatSystem({
    currentLove: love,     // Pass global state
    currentTreats: treats, // Pass global state
    economyData: economy,  // Pass economy data for love calculations
    
    // Cat state flags
    isSleeping,
    isDrowsy,
    
    // Stable callback functions
    onLoveGained,
    onHeartSpawned,
    onTrackableHeartSet,
    onTreatsGained,
    
    // Cat movement function
    // pounceToPosition intentionally omitted; ECS controls pounce visuals
  });
  


  // Use cat energy from the cat system directly
  const energyRef = useRef(catEnergy);
  energyRef.current = catEnergy; // No useEffect needed for simple ref updates
  
  // Store latest catActions in ref to avoid stale closures
  const catActionsRef = useRef(catActions);
  catActionsRef.current = catActions;

  useEffect(() => {
    // Dev mode sends screenshots to the dev-only snapshot endpoint, so it needs the
    // full tier (localhost or signed-in owner). The read-only overlay stays visible. ADR 0026.
    const { overlay } = readLabsDebugFromLocation();
    if (isLabsDebugFull()) {
      setIsDevMode(true);
    }
    if (overlay) {
      (window as unknown as { __CAT_OVERLAY__?: boolean }).__CAT_OVERLAY__ = true;
    }
  }, []);

  // Dev hotkey: press 's' to send snapshot when dev mode is enabled
  useEffect(() => {
    if (!isDevMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 's') {
        (async () => {
          try {
            const root = document.body as HTMLElement;
            const canvas = await html2canvas(root, { useCORS: true, logging: false, backgroundColor: null, windowWidth: window.innerWidth, windowHeight: window.innerHeight });
            const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            const form = new FormData();
            const overlay = (window as unknown as { __CAT_LAST_OVERLAY__?: unknown }).__CAT_LAST_OVERLAY__;
            const ecs = (window as unknown as { __ECS_DEBUG__?: unknown }).__ECS_DEBUG__;
            form.append('meta', new Blob([JSON.stringify({
              timestamp: new Date().toISOString(),
              gameState,
              catWorldCoords: catPosition,
              catScreenCoords: ecsCatWorldPosition,
              economy,
              overlay,
              ecs,
            })], { type: 'application/json' }), 'meta.json');
            if (blob) form.append('screenshot', blob, 'screenshot.png');
            await fetch('/__debug_snapshot', { method: 'POST', body: form });
            // eslint-disable-next-line no-console -- dev-only confirmation in terminal workflow
            console.debug('[CAT-DEBUG] Snapshot sent (hotkey)');
          } catch (e) {
            console.error('Snapshot failed (hotkey)', e);
          }
        })();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isDevMode, gameState, catPosition, catScreenPosition, economy, ecsCatWorldPosition]);

  // Energy regeneration is now handled by useCatSystem


  
  const removeHeart = (id: number) => {
    setHearts((currentHearts) =>
      currentHearts.filter((heart) => heart.id !== id)
    );
  };



  // Note: wakeUp function removed - now handled directly in inactivity detection

  const removeZzz = (id: number) => {
    setZzzs((currentZzzs) => currentZzzs.filter((zzz) => zzz.id !== id));
  };
  
  // Store timer functions in refs to avoid recreating them
  const timersRef = useRef<{
    drowsinessTimer: number;
    sleepTimer: number;
    lastResetTime: number;
  }>({ drowsinessTimer: 0, sleepTimer: 0, lastResetTime: 0 });

  const startInactivityTimers = useStableCallback(() => {
    clearTimeout(timersRef.current.drowsinessTimer);
    clearTimeout(timersRef.current.sleepTimer);
    timersRef.current.drowsinessTimer = window.setTimeout(() => setIsDrowsy(true), 20000);
    timersRef.current.sleepTimer = window.setTimeout(() => {
      setIsDrowsy(false);
      setIsSleeping(true);
    }, 30000);
  });

  const resetInactivityTimer = useStableCallback(() => {
    const now = Date.now();
    // Throttle to once every 100ms to prevent excessive calls
    if (now - timersRef.current.lastResetTime < 100) return;
    timersRef.current.lastResetTime = now;
    
    // Use functional updates to avoid reading current state
    setIsSleeping(prev => prev ? false : prev);
    setIsDrowsy(prev => prev ? false : prev);
    setZzzs(prev => prev.length > 0 ? [] : prev);
    startInactivityTimers();
  });

  // Initialize sleep state and timers on mount
  useEffect(() => {
    setIsSleeping(false);
    setIsDrowsy(false);
    setZzzs([]);
    startInactivityTimers();

    // Capture current timers for cleanup
    const timers = timersRef.current;
    return () => {
      clearTimeout(timers.drowsinessTimer);
      clearTimeout(timers.sleepTimer);
    };
  }, [startInactivityTimers]);

  // Register mouse event listeners
  useEffect(() => {
    const unsubscribe = mouseState.onMouseMove(resetInactivityTimer);
    document.addEventListener('mousedown', resetInactivityTimer);

    return () => {
      unsubscribe();
      document.removeEventListener('mousedown', resetInactivityTimer);
    };
  }, [mouseState, resetInactivityTimer]);

  // Cat position tracking removed - Z's now use direct DOM queries like hearts

  useEffect(() => {
    const initialDelay = 2500;
    const minDelay = 1000;
    const decayFactor = 0.98;

    const scheduleNextZzz = (delay: number) => {
      if (zzzTimeoutRef.current) clearTimeout(zzzTimeoutRef.current);
      zzzTimeoutRef.current = window.setTimeout(() => {
        // Get cat's current screen position directly from DOM - same approach as hearts
        const catElement = document.querySelector('[data-testid="cat"]') as HTMLElement;
        let spawnX = window.innerWidth / 2;
        let spawnY = window.innerHeight / 2;
        
        if (catElement) {
          const catRect = catElement.getBoundingClientRect();
          // Use cat's head position - same calculation as hearts would use
          spawnX = catRect.left + catRect.width / 2;
          spawnY = catRect.top + catRect.height * 0.3; // 30% from top for head
        }

        // Three at a time. More pile into a smudge.
        setZzzs((currentZzzs) => [...currentZzzs.slice(-2), {
            id: Date.now(),
            x: spawnX + (Math.random() * 40 - 20),
            y: spawnY - 40 + (Math.random() * 20 - 10), // Above cat's head
            translateX: Math.random() * 40 - 20,
            rotation: Math.random() * 60 - 30,
            scale: Math.random() * 0.4 + 0.8,
        }]);
        scheduleNextZzz(Math.max(minDelay, delay * decayFactor));
      }, delay);
    };

    if (isSleeping) scheduleNextZzz(initialDelay);
    else if (zzzTimeoutRef.current) clearTimeout(zzzTimeoutRef.current);

    return () => {
      if (zzzTimeoutRef.current) clearTimeout(zzzTimeoutRef.current);
    };
  }, [isSleeping]);

  // Escape key handler for wand/player modes
  useEffect(() => {
    const handleEscapeKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (playerControlMode) {
          setPlayerControlMode(false);
        } else if (wandMode) {
          catActionsRef.current.toggleWandMode();
        }
      }
    };
    document.addEventListener('keydown', handleEscapeKey);
    return () => document.removeEventListener('keydown', handleEscapeKey);
  }, [playerControlMode, wandMode]);

  usePlayerControls(world, playerControlMode, resetInactivityTimer);

  // Global key handler for wand mode toggle
  useEffect(() => {
    const handleGlobalKeys = (event: KeyboardEvent) => {
      if (event.key === 'w' || event.key === 'W') {
        catActionsRef.current.toggleWandMode();
      }
    };

    document.addEventListener('keydown', handleGlobalKeys);
    
    return () => {
      document.removeEventListener('keydown', handleGlobalKeys);
    };
  }, []); // No dependencies - always active

  // Handle time skip for debugging - now using centralized logic
  const handleTimeSkip = useStableCallback(() => {

    const oneDayInSeconds = 24 * 60 * 60;
    const currentState = gameStateManager.gameState;
    const currentEconomy = GameEconomyService.calculateEconomy(currentState);
    const result = GameEconomyService.calculatePassiveIncome(currentState.treats, oneDayInSeconds, currentEconomy);
    
    gameStateManager.debug.skipTime(result.finalTreats, result.loveGained);
  });

  // Debug functions to give resources
  const giveDebugTreats = useStableCallback(() => {

    gameStateManager.debug.giveDebugTreats();
  });

  const giveDebugLove = useStableCallback(() => {

    gameStateManager.debug.giveDebugLove();
  });

  // A browser slows the clock in a hidden tab, so pay for the time that passed, not the ticks
  const { applyPassiveIncome } = gameStateManager.currency;
  useEffect(() => {
    let last = Date.now();
    const treatInterval = setInterval(() => {
      const now = Date.now();
      const seconds = Math.min(Math.max((now - last) / 1000, 0), MAX_AWAY_SECONDS);
      last = now;
      if (!isWaiting()) applyPassiveIncome(seconds);
    }, 1000);
    return () => clearInterval(treatInterval);
  }, [applyPassiveIncome, isWaiting]);

  const handlePromotion = (jobId: string) => {
    gameStateManager.jobs.promoteJob(jobId);
  };

  const handleInterview = (jobId: string) => {
    gameStateManager.jobs.interviewForJob(jobId);
  };

  // Handle merit upgrade purchases
  const handlePurchaseUpgrade = useStableCallback<(upgradeId: string) => void>((upgradeId: string) => {

    gameStateManager.purchases.buyUpgrade(upgradeId);
  });

  // Handle thing purchases
  const handlePurchaseThing = useStableCallback<(thingId: string) => void>((thingId: string) => {

    gameStateManager.purchases.buyThing(thingId);
  });

  useEffect(() => {
    if (wandMode) document.body.classList.add('wand-mode-active');
    else document.body.classList.remove('wand-mode-active');
    return () => document.body.classList.remove('wand-mode-active');
  }, [wandMode]);





  // Notification system completely removed - replaced with Events system

  useInitialSpawn(world, catPosition);

  useEffect(() => {
    for (const [id, item] of Object.entries(BOUGHT_FURNITURE)) {
      if ((thingQuantities[id] ?? 0) > 0) spawnFurniture(world, item);
    }
  }, [world, thingQuantities]);

  const petCat = useCatLife({
    world,
    items: gameState.items,
    free: !wandMode && !playerControlMode,
    isDrowsy,
    isSleeping,
  });

  const { picked, pickItem, putDown, rollPicked, sellPicked, takeBackPicked } =
    usePickedItem(gameState, gameStateManager);

  const viewportProviderProps = useMemo(() => ({
    floorRatio,
    isResizing
  }), [floorRatio, isResizing]);

  return (
    <ViewportProvider {...viewportProviderProps}>
    <>
      <SkipToMain />
      <main id="main" className="game-layout">
      {/* Currency Display - Fixed outside world */}
      <div className="currency-overlay">
        <CurrencyDisplay 
          love={love} 
          treats={treats} 
          economy={economy} 
        />
        <StoryCaption
          lines={gameState.story.log}
          said={gameState.story.said}
          isPaused={gameState.story.open !== null}
        />
      </div>

      {/* World Viewport */}
      <div className="world-viewport-container">
        <World2D 
          catWorldPosition={ecsCatWorldPosition} 
          enableCameraFollow={true}
          wandMode={wandMode}
          onWandToggle={catActions.toggleWandMode}
          playerControlMode={playerControlMode}
          onToggleRunMode={() => setPlayerControlMode(v => !v)}
          onViewportChange={useCallback((newFloorRatio: number, newIsResizing: boolean) => {
            setFloorRatio(prev => prev === newFloorRatio ? prev : newFloorRatio);
            setIsResizing(prev => prev === newIsResizing ? prev : newIsResizing);
          }, [])}
        >
          <ErrorReporter />

          {/* UI Overlays */}
          <div className="ui-overlay-container" />

      {/* Animated Elements Portal */}
      {ReactDOM.createPortal(
        <>
          {hearts.map((heart) => (
            <Heart
              key={heart.id}
              {...heart}
              onAnimationEnd={() => removeHeart(heart.id)}
            />
          ))}
          {zzzs.map((zzz) => (
            <Zzz key={zzz.id} {...zzz} onAnimationEnd={() => removeZzz(zzz.id)} />
          ))}
          {wandMode && (
              <WandToy
                onWandClick={() => catActions.handleWandClick()}
                initialPosition={{ x: window.innerWidth / 2, y: window.innerHeight / 2 }}
                mouseState={mouseState}
              />
          )}
        </>,
        document.getElementById('heart-container')!
      )}

      {/* World entities (ECS-driven) */}
          <WorldRenderer
            economy={economy}
            mouseState={mouseState}
            onPickItem={wandMode ? undefined : pickItem}
            ui={{
              catEnergy,
              wandMode,
              isPouncing,
              isPlaying,
              isShaking,
              isEarWiggling,
              isHappyPlaying,
              pounceTarget,
              pounceConfidence,
              catActions,
              trackableHeartId,
              hearts,
              isSleeping,
              isDrowsy,
              onLoveGained,
              trackSpecialAction,
              heartSpawningService,
              eventLoggers,
            }}
          />
        </World2D>
      </div>

      {/* Side Panel - Fixed outside world viewport */}
      <div className="side-panel-fixed">
        <GamePanel
          game={gameState}
          economy={economy}
          updateGame={gameStateManager.updateState}
          onPromote={handlePromotion}
          onInterview={handleInterview}
          onPurchaseThing={handlePurchaseThing}
          onPurchaseUpgrade={handlePurchaseUpgrade}
          onStartOver={startOver}
          earnedMerits={earnedMerits}
          availableMerits={availableMerits}
          earnedAwards={earnedAwards}
          availableAwards={availableAwards}
        />
      </div>

      {picked && gameState.story.open === null && (
        <ItemCard
          item={picked.item}
          anchor={picked.anchor}
          treats={treats}
          rollPrice={rerollPrice(gameState, picked.item.thing)}
          sellPrice={sellPrice(gameState, picked.item.thing)}
          onRoll={rollPicked}
          onSell={sellPicked}
          onTakeBack={takeBackPicked}
          onClose={putDown}
        />
      )}

      {/* Dev Panel - Fixed to viewport, outside world */}
      {isDevMode && (
        <div className="dev-panel-overlay">
          <DevPanel
            energy={catEnergy}
            pounceConfidence={pounceConfidence}
            lastVelocity={lastVelocity}
            proximityMultiplier={proximityMultiplier}
            lovePerClick={baseLovePerInteraction}
            movementNovelty={movementNovelty}
            clickExcitement={clickExcitement}
            onTimeSkip={handleTimeSkip}
            onGiveTreats={giveDebugTreats}
            onGiveLove={giveDebugLove}
            catWorldCoords={catPosition}
            catScreenCoords={catScreenPosition}
            shadowCoords={(() => {
              const shadowBase = catCoordinateSystem.catToScreen({ x: catPosition.x, y: 0, z: catPosition.z });
              return { x: catPosition.x, y: shadowBase.y, scale: shadowBase.scale * 0.8 };
            })()}
            onSendSnapshot={async () => {
              if (!import.meta.env.DEV) return;
              try {
                const root = document.body as HTMLElement;
                const canvas = await html2canvas(root, { useCORS: true, logging: false, backgroundColor: null, windowWidth: window.innerWidth, windowHeight: window.innerHeight });
                const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
                const form = new FormData();
                const overlay = (window as unknown as { __CAT_LAST_OVERLAY__?: unknown }).__CAT_LAST_OVERLAY__;
                const ecs = (window as unknown as { __ECS_DEBUG__?: unknown }).__ECS_DEBUG__;
                form.append('meta', new Blob([JSON.stringify({
                  timestamp: new Date().toISOString(),
                  gameState,
                  catWorldCoords: catPosition,
                  catScreenCoords: ecsCatWorldPosition,
                  economy,
                  overlay,
                  ecs,
                })], { type: 'application/json' }), 'meta.json');
                if (blob) form.append('screenshot', blob, 'screenshot.png');
                await fetch('/__debug_snapshot', { method: 'POST', body: form });
                // eslint-disable-next-line no-console -- dev-only confirmation in terminal workflow
                console.debug('[CAT-DEBUG] Snapshot sent');
              } catch (e) {
                console.error('Snapshot failed', e);
              }
            }}
            // Sleep state management
            isSleeping={isSleeping}
            isDrowsy={isDrowsy}
            onToggleSleep={() => setIsSleeping(prev => !prev)}
            onToggleDrowsy={() => setIsDrowsy(prev => !prev)}
            onResetInactivity={resetInactivityTimer}
          />
        </div>
      )}
      </main>
    </>
    </ViewportProvider>
  );
}

export default App; 