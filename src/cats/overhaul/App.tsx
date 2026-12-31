import { useState, useEffect, useRef, useMemo, useCallback, useInsertionEffect, useLayoutEffect } from 'react';
import ReactDOM from 'react-dom';
import SkipToMain from '../../shared/components/SkipToMain';
import { useStableCallback } from './hooks/useStableCallback';

import { useMouseTracking } from './hooks/useMouseTracking';
import { usePlayerControls } from './hooks/usePlayerControls';
import { useInitialSpawn } from './hooks/useInitialSpawn';
import { useHearts } from './hooks/useHearts';
import { useSleep } from './hooks/useSleep';
import { useThrottledCatPosition } from './hooks/useThrottledCatPosition';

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
import CurrencyDisplay from './components/ui/CurrencyDisplay';
import GamePanel from './components/panels/GamePanel';
import ItemCard from './components/panels/ItemCard';
import { rerollPrice, sellPrice } from './game/items';
import { useCatLife, useCaughtFeather, usePetCat } from './hooks/useCatLife';
import { usePickedItem } from './hooks/usePickedItem';
import MeritsButton from './story/MeritsButton';
import StoryCaption from './story/StoryCaption';

import { useCatSystem } from './hooks/useCatSystem';
import { useCatPositionNew } from './hooks/useCatPositionNew';

import { sendDebugSnapshot } from './services/debugSnapshot';
import { useAchievementSystem } from './hooks/useAchievementSystem';
import { useGameStateManager } from './hooks/useGameStateManager';
import { GameEconomyService } from './services/GameEconomyService';
import { newGame } from './game/newGame';
import { loadStart } from './game/lastForm';
import { useSavedGame } from './game/useSavedGame';
import { ErrorReporter } from './components/ui/ErrorReporter';
import { catCoordinateSystem } from './services/CatCoordinateSystem';
import { ViewportProvider } from './context/ViewportContext';
import { readLabsDebugFromLocation } from '../../shared/debug/readLabsDebugParams';
import { isLabsDebugFull } from '../../shared/debug/labsDebugAccess';

import { showArrival, spawnFurniture } from './engine/spawn';
import { BOUGHT_FURNITURE } from './furniture/room';
import { countPet } from './story/progress';
import { AFTER_ENDING } from './story/script';
import { isTrying } from './game/tries';
import { useEnding } from './story/useEnding';
import { useStory } from './story/useStory';

import './styles/cats.css';

/** A tab left in the background earns for this long at most. */
const MAX_AWAY_SECONDS = 60 * 60;

/** The Merits tab shows what you earned, so the story log stays the story's. */
const noNotification = () => {};

function App() {

  
  const world = useWorld();
  // Unified mouse tracking system
  const mouseState = useMouseTracking();
  
  const [initialState] = useState(() => loadStart() ?? newGame());
  const gameStateManager = useGameStateManager({ initialState });
  const { gameState } = gameStateManager;
  const { isWaiting, startOver } = useSavedGame(gameState, gameStateManager.updateState);
  
  // Viewport state management - centralized for both cat and furniture
  const [floorRatio, setFloorRatio] = useState(0.4);
  const [isResizing, setIsResizing] = useState(false);
  
  // Cat positioning for world-aware movement (new coordinate system)
  const { renderData } = useCatPositionNew();
  const ecsCatWorldPosition = useThrottledCatPosition(world, renderData.worldCoordinates);
  const catScreenPosition = renderData.screenPosition;
  const catPosition = renderData.worldCoordinates; // For backwards compatibility
  
  const { hearts, trackableHeartId, heartSpawningService, onHeartSpawned, onTrackableHeartSet, riseSlowly } = useHearts();

  const onEndingHeart = useCallback(() => {
    const head = document.querySelector('[data-testid="cat"] #head')?.getBoundingClientRect();
    if (head) riseSlowly(head.left + head.width / 2, head.top);
  }, [riseSlowly]);
  const { step: endingStep, getUp, isReading, isAgain, readAgain, putAway, sitAgain } = useEnding({
    game: gameState,
    update: gameStateManager.updateState,
    world,
    onHeart: onEndingHeart,
  });
  const isSitting = endingStep !== null;
  const hasCatCome = isSitting && endingStep !== 'sit' && endingStep !== 'come';
  const isSaid = hasCatCome && endingStep !== 'look' && endingStep !== 'heart';
  const [hasSat, setHasSat] = useState(false);
  if (isSitting && !hasSat) setHasSat(true);

  /** The room holds still while you read the last form. */
  const isStill = isReading || (isTrying('ending') && gameState.story.open === 'ending');

  // The story and small observations share one log
  const notice = useStory(gameState, gameStateManager.updateState, isSitting);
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


  // Energy is now managed by useCatSystem only
  // Dev mode sends screenshots to the dev-only snapshot endpoint, so it needs the
  // full tier (localhost or signed-in owner). The read-only overlay stays visible. ADR 0026.
  const [isDevMode] = useState(() => isLabsDebugFull());
  const [playerControlMode, setPlayerControlMode] = useState(false);
  if (isSitting && playerControlMode) setPlayerControlMode(false);
  const [showMerits, setShowMerits] = useState(false);
  // Removed: wandInitialPosition was unused
  
  const { isSleeping, isDrowsy, setIsSleeping, setIsDrowsy, zzzs, removeZzz, resetInactivityTimer } =
    useSleep(mouseState, isSitting);

  // Before the click that follows the touch, or the pet that wakes the cat is lost.
  useLayoutEffect(() => {
    if (endingStep === 'petted') {
      setIsDrowsy(false);
      setIsSleeping(false);
    }
    if (endingStep === 'drowsy') setIsDrowsy(true);
    if (endingStep === 'sleep') {
      setIsDrowsy(false);
      setIsSleeping(true);
    }
  }, [endingStep, setIsDrowsy, setIsSleeping]);

  // Systems
  const { 
    earnedMerits, 
    availableMerits, 
    earnedAwards,
    availableAwards,
    trackSpecialAction 
  } = useAchievementSystem(gameState, gameStateManager.updateState, noNotification);


  // === Stable callbacks to prevent infinite loops ===
  const petCat = usePetCat(world);
  const onPounceComplete = useCaughtFeather(world);
  const onLoveGained = useStableCallback<(amount: number) => void>((amount: number) => {
    petCat();
    gameStateManager.currency.addLove(amount);
    gameStateManager.updateState(countPet);
  });

  // Energy is now managed entirely by useCatSystem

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
    // Playing is not petting.
    onLoveGained: gameStateManager.currency.addLove,
    onHeartSpawned,
    onTrackableHeartSet,
    onPounceComplete,
    onTreatsGained,
    
    // Cat movement function
    // pounceToPosition intentionally omitted; ECS controls pounce visuals
  });
  


  // Store latest catActions in ref to avoid stale closures
  const catActionsRef = useRef(catActions);
  useInsertionEffect(() => {
    catActionsRef.current = catActions;
  });

  useEffect(() => {
    const { overlay } = readLabsDebugFromLocation();
    if (overlay) {
      (window as unknown as { __CAT_OVERLAY__?: boolean }).__CAT_OVERLAY__ = true;
    }
  }, []);

  // Dev hotkey: press 's' to send snapshot when dev mode is enabled
  useEffect(() => {
    if (!isDevMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 's') {
        void sendDebugSnapshot({ gameState, catWorldCoords: catPosition, catScreenCoords: ecsCatWorldPosition, economy });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isDevMode, gameState, catPosition, catScreenPosition, economy, ecsCatWorldPosition]);

  // Energy regeneration is now handled by useCatSystem


  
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
    const at = isTrying('things') ? world.transforms.get([...world.cats.entries()][0]?.[0]) : undefined;
    gameStateManager.purchases.buyThing(thingId, at && { x: at.x, z: at.z });
  });

  useEffect(() => {
    if (wandMode) document.body.classList.add('wand-mode-active');
    else document.body.classList.remove('wand-mode-active');
    return () => document.body.classList.remove('wand-mode-active');
  }, [wandMode]);





  // Notification system completely removed - replaced with Events system

  useInitialSpawn(world, catPosition);

  const isRoomReady = useRef(false);
  useEffect(() => {
    for (const [id, item] of Object.entries(BOUGHT_FURNITURE)) {
      const came = (thingQuantities[id] ?? 0) > 0 ? spawnFurniture(world, item) : undefined;
      if (came && isRoomReady.current) showArrival(world, came);
    }
    isRoomReady.current = true;
  }, [world, thingQuantities]);

  useCatLife({
    world,
    items: gameState.items,
    free: !wandMode && !playerControlMode,
    isDrowsy,
    isSleeping,
    isCalled: isSitting && endingStep !== 'sit',
    isStill,
  });

  const { picked, pickItem, putDown, rollPicked, sellPicked, takeBackPicked } =
    usePickedItem(gameState, gameStateManager);

  // Together, or for a frame it is a sleepy cat with nowhere to be, and it leaves for the bed
  const onGetUp = useCallback(() => {
    setIsSleeping(false);
    setIsDrowsy(false);
    getUp();
  }, [getUp, setIsSleeping, setIsDrowsy]);

  // You put down whatever you had in your hand
  useEffect(() => {
    if (!isSitting) return;
    if (wandMode) catActionsRef.current.toggleWandMode();
    putDown();
  }, [isSitting, wandMode, putDown]);

  const viewportProviderProps = useMemo(() => ({
    floorRatio,
    isResizing
  }), [floorRatio, isResizing]);

  return (
    <ViewportProvider {...viewportProviderProps}>
    <>
      <SkipToMain />
      <main id="main" className={`game-layout${isSitting ? ' is-sitting' : hasSat ? ' got-up' : ''}`}>
      {/* Currency Display - Fixed outside world */}
      <div className="currency-overlay">
        <CurrencyDisplay 
          love={love} 
          treats={treats} 
          economy={economy} 
        />
        <MeritsButton
          game={gameState}
          isCovered={showMerits || isSitting || isReading || gameState.story.open !== null}
          onClick={() => setShowMerits(true)}
        />
        <StoryCaption
          lines={gameState.story.log}
          said={gameState.story.said}
          isPaused={gameState.story.open !== null || isReading}
          isHeld={isSaid}
          again={isAgain && isSaid ? AFTER_ENDING[AFTER_ENDING.length - 1] : undefined}
        />
      </div>

      {/* World Viewport */}
      <div className="world-viewport-container" inert={isSitting && !hasCatCome}>
        <World2D 
          catWorldPosition={ecsCatWorldPosition} 
          enableCameraFollow={true}
          wandMode={wandMode}
          isSitting={isSitting}
          isStill={isStill}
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
            <Heart key={heart.id} {...heart} />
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
            onPickItem={wandMode || isSitting ? undefined : pickItem}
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
              isLooking: endingStep === 'look' || endingStep === 'heart' || endingStep === 'line',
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
          showMerits={showMerits}
          onShowMerits={setShowMerits}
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
          ending={
            isTrying('ending')
              ? {
                  isSitting,
                  isSaid,
                  onGetUp,
                  isReading,
                  onRead: readAgain,
                  onClose: putAway,
                  onSitAgain: sitAgain,
                  isUp: hasSat && !isSitting && !isAgain,
                }
              : undefined
          }
        />
      </div>

      {picked && gameState.story.open === null && !isReading && (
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
              await sendDebugSnapshot({ gameState, catWorldCoords: catPosition, catScreenCoords: ecsCatWorldPosition, economy });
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