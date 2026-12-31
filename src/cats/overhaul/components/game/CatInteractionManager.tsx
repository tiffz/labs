/**
 * Cat Interaction Manager Component
 * 
 * Encapsulates all cat interaction logic, handlers, and state management.
 * Extracted from App.tsx to improve component organization and separation of concerns.
 */

import React, { useState, useRef, useEffect, useInsertionEffect, useLayoutEffect } from 'react';
import Cat from './Cat';
import CatView from './CatView';
import { calculateFinalLoveGain } from '../../systems/lovePerInteractionSystem';
import type { CatInteractionManagerProps } from './catInteractionTypes';
import { MAX_TILT, headTilt, pulseStartle, reportHeadPosition } from './catInteractionHelpers';
import { recordOverlayFrame, type MassBox } from './catOverlayFrame';
import { useWorld } from '../../context/useWorld';
// serverLogger temporarily disabled for noise reduction

// Analytics types are declared in vite-env.d.ts
// No need to redeclare here

const CatInteractionManager: React.FC<CatInteractionManagerProps> = ({
  economy,
  catEnergy,
  wandMode,
  isPouncing,
  isPlaying,

  isEarWiggling,
  isHappyPlaying,
  pounceTarget,
  pounceConfidence,
  catActions,
  trackableHeartId,
  hearts,
  isSleeping,
  isDrowsy,
  isLooking = false,
  onLoveGained,
  onCatPositionUpdate,
  trackSpecialAction,
  heartSpawningService,
  mouseState,
  entityId,
  catWorldCoords,
  shadowCenterOverride,
  eventLoggers,
}) => {
  // Local cat visual state
  const [isPetting, setIsPetting] = useState(false);
  // Startled and subtle wiggle now driven by ECS (catAnims)
  const [isJumping, setIsJumping] = useState(false);
  const [isWalkingUI, setIsWalkingUI] = useState(false);
  const walkingPrevWorldXRef = useRef<number | null>(null);
  const walkingPrevWorldZRef = useRef<number | null>(null);
  const walkingLastActiveRef = useRef<number>(0);
  const walkingLastTsRef = useRef<number | null>(null);
  const filteredSpeedRef = useRef<number>(0);
  const [mountedAt] = useState(() => performance.now());
  const walkingWarmupStartRef = useRef<number>(mountedAt);
  const lastNearZeroRef = useRef<number>(mountedAt);
  const debugRafRef = useRef<number | null>(null);
  const rapidClickTimestampsRef = useRef<number[]>([]);
  const timeoutRefs = useRef<NodeJS.Timeout[]>([]);
  // Smile now driven by ECS (catAnims.smiling)
  const [headTiltAngle, setHeadTiltAngle] = useState(0);
  // Tail flick now driven by ECS (catAnims.tailFlicking)
  // Debug: capture DOM rects of containers for snapshots
  const shadowContainerRef = useRef<HTMLDivElement | null>(null);
  const catContainerRef = useRef<HTMLDivElement | null>(null);
  const lastMassBoxVBRef = useRef<MassBox | null>(null);
  
  // Refs and other state
  const catRef = useRef<SVGSVGElement>(null);

  // Draws nothing (CatView draws the cat). It feeds debug snapshots.
  useLayoutEffect(() => {
    lastMassBoxVBRef.current = recordOverlayFrame({
      catWorldCoords,
      shadowCenterOverride,
      svg: catRef.current,
      lastMassBox: lastMassBoxVBRef.current,
      shadowContainer: shadowContainerRef.current,
      catContainer: catContainerRef.current,
    });
  });

  // Update parent with cat position for Z spawning
  useEffect(() => {
    reportHeadPosition(catRef, timeoutRefs, onCatPositionUpdate);
  }, [onCatPositionUpdate, catWorldCoords.x, catWorldCoords.y, catWorldCoords.z]);
  const cheekClickFlag = useRef(false);
  // Removed unused clickTimestampsRef (using rapidClickTimestampsRef instead)
  
  const { baseLovePerInteraction, meritMultipliers } = economy;

  // Note: smile is now primarily driven by ECS `catAnims.smiling`. Local fallback kept for existing flows.

  const world = useWorld();

  // ECS anim flags snapshot to drive re-render on changes
  const [animFlags, setAnimFlags] = useState<{ smiling: boolean; earWiggle: 'left' | 'right' | null; tailFlicking: boolean; startled: boolean; subtleWiggle: boolean }>(() => {
    const a = entityId ? world.catAnims.get(entityId) : undefined;
    return {
      smiling: Boolean(a?.smiling),
      earWiggle: (a?.earWiggle as 'left' | 'right' | null) || null,
      tailFlicking: Boolean(a?.tailFlicking),
      startled: Boolean(a?.startled),
      subtleWiggle: Boolean(a?.subtleWiggle),
    };
  });
  const effectiveWigglingEar = animFlags.earWiggle;

  useEffect(() => {
    if (!entityId) return;
    const onTick = () => {
      const a = world.catAnims.get(entityId) || {};
      const next = {
        smiling: Boolean(a.smiling),
        earWiggle: (a.earWiggle as 'left' | 'right' | null) || null,
        tailFlicking: Boolean(a.tailFlicking),
        startled: Boolean(a.startled),
        subtleWiggle: Boolean(a.subtleWiggle),
      };
      const prev = animFlags;
      if (
        prev.smiling !== next.smiling ||
        prev.earWiggle !== next.earWiggle ||
        prev.tailFlicking !== next.tailFlicking ||
        prev.startled !== next.startled ||
        prev.subtleWiggle !== next.subtleWiggle
      ) {
        setAnimFlags(next);
      }
    };
    window.addEventListener('world-tick', onTick);
    return () => window.removeEventListener('world-tick', onTick);
  }, [entityId, world, animFlags]);

  // Position-driven re-renders are now handled by Actor's change-detection
  // and CatView's direct DOM mutation -- no per-tick force-render needed here.

  // Walking detection driven by world-tick, reading ECS transforms directly
  // to avoid dependency on React re-render frequency.
  const isWalkingUIRef = useRef(isWalkingUI);
  const isJumpingRef = useRef(isJumping);
  const isPouncingRef = useRef(isPouncing);
  useInsertionEffect(() => {
    isWalkingUIRef.current = isWalkingUI;
    isJumpingRef.current = isJumping;
    isPouncingRef.current = isPouncing;
  });

  useEffect(() => {
    if (!entityId) return;
    const onWorldTick = () => {
      const t = world.transforms.get(entityId);
      if (!t) return;

      if (t.y > 1 || isPouncingRef.current) {
        if (isWalkingUIRef.current) setIsWalkingUI(false);
        walkingPrevWorldXRef.current = Math.round(t.x);
        walkingPrevWorldZRef.current = Math.round(t.z);
        walkingLastTsRef.current = performance.now();
        return;
      }
      const now = performance.now();
      const currentX = Math.round(t.x);
      const currentZ = Math.round(t.z);
      const prevX = walkingPrevWorldXRef.current ?? currentX;
      const prevZ = walkingPrevWorldZRef.current ?? currentZ;
      const prevTs = walkingLastTsRef.current ?? now;
      const dt = Math.max(1, now - prevTs);
      const dx = Math.abs(currentX - prevX);
      const dz = Math.abs(currentZ - prevZ);
      const totalDistance = Math.sqrt(dx * dx + dz * dz);
      const instSpeed = (totalDistance / dt) * 1000;
      const alpha = 0.25;
      filteredSpeedRef.current = filteredSpeedRef.current * (1 - alpha) + instSpeed * alpha;

      const START_SPEED = 18;
      const STOP_SPEED = 6;
      const INACTIVITY_MS = 260;
      const WARMUP_MS = 400;
      const NEAR_ZERO_SPEED = 0.8;
      const NEAR_ZERO_TIMEOUT_MS = 300;
      const allowWalking = now - (walkingWarmupStartRef.current || now) > WARMUP_MS;

      let nextWalking = isWalkingUIRef.current;
      if (allowWalking && !isJumpingRef.current && filteredSpeedRef.current >= START_SPEED) {
        walkingLastActiveRef.current = now;
        nextWalking = true;
      } else if (
        nextWalking &&
        filteredSpeedRef.current <= STOP_SPEED &&
        now - walkingLastActiveRef.current > INACTIVITY_MS
      ) {
        nextWalking = false;
      }

      if (instSpeed <= NEAR_ZERO_SPEED) {
        if (!lastNearZeroRef.current) lastNearZeroRef.current = now;
        if (now - (lastNearZeroRef.current || now) > NEAR_ZERO_TIMEOUT_MS) {
          nextWalking = false;
        }
      } else {
        lastNearZeroRef.current = now;
      }

      if (nextWalking !== isWalkingUIRef.current) {
        setIsWalkingUI(nextWalking);
        if (!nextWalking) filteredSpeedRef.current = 0;
      }

      walkingPrevWorldXRef.current = currentX;
      walkingPrevWorldZRef.current = currentZ;
      walkingLastTsRef.current = now;
    };
    window.addEventListener('world-tick', onWorldTick);
    return () => {
      window.removeEventListener('world-tick', onWorldTick);
      if (debugRafRef.current) cancelAnimationFrame(debugRafRef.current);
      debugRafRef.current = null;
      timeoutRefs.current.forEach(clearTimeout);
      timeoutRefs.current = [];
    };
  }, [entityId, world]);

  const handleCatClick = (event: React.MouseEvent, where?: 'cheek') => {
    // Only block clicks when actively pouncing in wand mode
    if (isPouncing && wandMode) return;

    // If cat is sleeping, just wake it up instead of processing normal interaction
    if (isSleeping) {
      // The parent App.tsx will handle waking up via the document mousedown listener
      // Don't process love/energy when sleeping - just let the wake-up happen
      return;
    }

    const energyMultiplier = 1 + catEnergy / 100;
    const loveFromClick = calculateFinalLoveGain(
      baseLovePerInteraction,
      'petting',
      energyMultiplier,
      meritMultipliers
    );
    onLoveGained(loveFromClick);
    // Mirror into ECS intent to drive state machine during transition
    if (entityId) {
      const intent = world.catIntents.get(entityId) || {};
      intent.alert = true;
      intent.pouncePrep = true;
      world.catIntents.set(entityId, intent);
      // reset flags shortly after to avoid latching
      window.setTimeout(() => {
        const i2 = world.catIntents.get(entityId) || {};
        i2.alert = false;
        i2.pouncePrep = false;
        world.catIntents.set(entityId, i2);
      }, 50);
    }
    
    // Track cat interaction
    if (typeof window !== 'undefined' && window.labsAnalytics) {
      window.labsAnalytics.trackEvent('cat_pet', {
        category: 'Cat Interaction',
        label: wandMode ? 'wand_mode' : 'normal_mode',
        value: loveFromClick,
        love_gained: loveFromClick,
        energy_level: catEnergy
      });
    }
    
    setIsPetting(true);
    setTimeout(() => setIsPetting(false), 200);
    
    // Subtle ear wiggle on pet (ECS-driven)
    if (!effectiveWigglingEar && Math.random() < 0.4 && entityId) {
      const intent = world.catIntents.get(entityId) || {};
      intent.subtleWiggle = true;
      world.catIntents.set(entityId, intent);
    }

    const now = Date.now();
    let hopped = false;
    // Happy jump trigger: N rapid clicks in a short window when not in wand mode
    if (!cheekClickFlag.current && !wandMode && !isJumping) {
      const JUMP_WINDOW_MS = 1200; // Increased from 800ms to make it less frequent
      const JUMP_CLICK_THRESHOLD = 5; // Increased from 3 to require more clicks

      rapidClickTimestampsRef.current.push(now);
      rapidClickTimestampsRef.current = rapidClickTimestampsRef.current.filter(
        (t) => now - t < JUMP_WINDOW_MS
      );

      if (rapidClickTimestampsRef.current.length >= JUMP_CLICK_THRESHOLD) {
        setIsJumping(true);
        
        // Trigger ECS-driven happy jump (impulse handled in JumpImpulseSystem)
        if (entityId) {
          const intent = world.catIntents.get(entityId) || {};
          intent.happyJump = true;
          intent.jumpType = 'happy'; // Happy jumps are light bounces
          world.catIntents.set(entityId, intent);
        }
        // Back-compat for tests/instrumentation expecting this signal
        try { document.dispatchEvent(new CustomEvent('cat-happy-jump')); } catch { /* no-op */ }
        trackSpecialAction('happyJumps');
        hopped = true;
        // Visual jump handled by world Y nudge for a short burst
        setTimeout(() => setIsJumping(false), 550);
        rapidClickTimestampsRef.current = [];
      }
    }
    
    // One remark, about the rarest thing: any remark uses up the quiet time.
    if (hopped) eventLoggers?.logHappy();
    else if (where === 'cheek') eventLoggers?.logCheekPet();
    else eventLoggers?.logPetting();

    // Reset cheek flag after use
    if (cheekClickFlag.current) {
        cheekClickFlag.current = false;
    }

    // Only spawn click-based hearts when wand is NOT active
    if (!wandMode) {
      heartSpawningService.spawnHearts({
        position: { x: event.clientX, y: event.clientY },
        loveAmount: loveFromClick,
        interactionType: 'petting'
      });
    }
    
    // No dynamic facts in current version
  };

  const handleEarClick = (ear: 'left' | 'right', event: React.MouseEvent) => {
    if (effectiveWigglingEar) return;

    // Track ear click for awards
    trackSpecialAction('earClicks');
    
    // Log ear click event
    eventLoggers?.logEarClick();

    // Generate love and energy changes regardless of wand mode
    const energyMultiplier = 1 + catEnergy / 100;
    const loveFromClick = calculateFinalLoveGain(
      baseLovePerInteraction,
      'petting',
      energyMultiplier,
      meritMultipliers
    );
    onLoveGained(loveFromClick);
    setIsPetting(true);
    setTimeout(() => setIsPetting(false), 200);
    
    // Mark ECS intent for ear wiggle (and smile via boop if desired)
    if (entityId) {
      const intent = world.catIntents.get(entityId) || {};
      if (ear === 'left') intent.earLeft = true; else intent.earRight = true;
      world.catIntents.set(entityId, intent);
    }
    // Skip heart spawning and visual effects when wand is active, but allow love updates
    if (wandMode) return;
    
    // Use unified heart spawning
    heartSpawningService.spawnHearts({
      position: { x: event.clientX, y: event.clientY },
      loveAmount: loveFromClick,
      interactionType: 'petting'
    });

    // Mirror to ECS intent for future ear-driven behaviors
    if (entityId) {
      const intent = world.catIntents.get(entityId) || {};
      if (ear === 'left') intent.earLeft = true; else intent.earRight = true;
      intent.alert = true;
      world.catIntents.set(entityId, intent);
      window.setTimeout(() => {
        const i2 = world.catIntents.get(entityId) || {};
        i2.alert = false; i2.earLeft = false; i2.earRight = false;
        world.catIntents.set(entityId, i2);
      }, 50);
    }
  };
  
  const handleEyeClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (entityId) pulseStartle(world, entityId, false);
  };

  const handleTailClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (entityId) pulseStartle(world, entityId, true);
  };
  
  const handleNoseClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    // A hop would carry the nose away from the next tap.
    rapidClickTimestampsRef.current = [];
    
    // Track nose click for Boop award
    trackSpecialAction('noseClicks');
    
    // Log nose click event
    eventLoggers?.logNoseClick();
    
    // Generate love regardless of wand mode; ECS smiling handled via intents
    const loveFromNose = calculateFinalLoveGain(
      baseLovePerInteraction,
      'petting',
      1 + catEnergy / 100, // As much as any pet, since you may only have come close to the nose
      meritMultipliers
    );
    onLoveGained(loveFromNose);
    
    // Skip heart spawning when wand is active, but allow love updates
    if (wandMode) return;
    
    // Use unified heart spawning
    heartSpawningService.spawnHearts({
      position: { x: event.clientX, y: event.clientY },
      loveAmount: loveFromNose,
      interactionType: 'petting'
    });

    if (entityId) {
      const intent = world.catIntents.get(entityId) || {};
      intent.alert = true;
      intent.noseBoop = true;
      world.catIntents.set(entityId, intent);
    }
  };

  const handleCheekClick = (side: 'left' | 'right', event: React.MouseEvent) => {
    event.stopPropagation();
    handleCatClick(event, 'cheek');
    
    // Set flag AFTER processing cat click so happy jumps can trigger
    cheekClickFlag.current = true;

    // Track cheek pet for awards
    trackSpecialAction('cheekPets');
    
    // Optional smile handled by ECS intents only
    
    if (!catRef.current) return;

    if (entityId) {
      const intent = world.catIntents.get(entityId) || {};
      intent.alert = true;
      intent.pouncePrep = true;
      intent.cheekPet = true; // trigger smiling via ECS
      world.catIntents.set(entityId, intent);
      window.setTimeout(() => {
        const i2 = world.catIntents.get(entityId) || {};
        i2.alert = false;
        i2.pouncePrep = false;
        // cheekPet is edge-triggered; CatStateSystem consumes and times the smile
        world.catIntents.set(entityId, i2);
      }, 50);
    }

    const catRect = catRef.current.getBoundingClientRect();
    const clickXInCatSvg = ((event.clientX - catRect.left) / catRect.width) * 220; // 220 is the viewBox width

    setHeadTiltAngle(headTilt(side, clickXInCatSvg));

    setTimeout(() => {
        setHeadTiltAngle(0);
    }, 500);
  };

  const handleWandClick = () => {
    catActions.handleWandClick();
    
    // Log pouncing event
    eventLoggers?.logPouncing();
  };

  // handleWandToggle moved to parent

        return (
        <>
      {(() => {
        return (
          <React.Fragment>
            {/* === CAT VIEW (visuals only) with ECS-derived flags === */}
            {(() => {
              const ecsState = entityId ? world.cats.get(entityId)?.state : undefined;
              const ecsIsSleeping = ecsState === 'sleeping';
              const ecsIsPouncing = ecsState === 'pouncePrep' || ecsState === 'pouncing';
              const effectiveIsSleeping = isSleeping || ecsIsSleeping;
              const effectiveIsPouncing = isPouncing || ecsIsPouncing;
              const effectiveIsSmiling = animFlags.smiling;
              const effectiveWigglingEar = animFlags.earWiggle;
              const effectiveTailFlicking = animFlags.tailFlicking;
              const effectiveIsStartled = animFlags.startled;
              const effectiveIsSubtleWiggling = animFlags.subtleWiggle;

              return (
                <CatView
                  entityId={entityId}
                  catWorldCoords={catWorldCoords}
                  shadowCenterOverride={shadowCenterOverride}
                  catRef={catRef as React.RefObject<SVGSVGElement>}
                  walking={isWalkingUI}
                  catElement={(
                    <Cat
                      onClick={handleCatClick}
                      onEyeClick={handleEyeClick}
                      onEarClick={handleEarClick}
                      onNoseClick={handleNoseClick}
                      onCheekClick={handleCheekClick}
                      onTailClick={handleTailClick}
                      isPetting={isPetting}
                       isStartled={effectiveIsStartled}
                       isSleeping={effectiveIsSleeping}
                      isDrowsy={isDrowsy}
                      isPouncing={effectiveIsPouncing}
                      isJumping={isJumping}
                      isPlaying={isPlaying}
                       isSmiling={effectiveIsSmiling}
                       isSubtleWiggling={effectiveIsSubtleWiggling}
                      isHappyPlaying={isHappyPlaying}
                      isEarWiggling={isEarWiggling}
                       isTailFlicking={effectiveTailFlicking}
                      headTiltAngle={headTiltAngle || (isLooking ? MAX_TILT : 0)}
                      pounceTarget={pounceTarget || { x: 0, y: 0 }}
                      wigglingEar={effectiveWigglingEar}
                      lastHeart={
                        trackableHeartId !== null &&
                        hearts.find((h) => h.id === trackableHeartId)
                          ? document.querySelector<HTMLDivElement>(
                              `[data-heart-id="${trackableHeartId}"]`
                            )
                          : null
                      }
                      wandMode={wandMode}
                      mouseState={mouseState}
                      pounceConfidence={pounceConfidence}
                    />
                  )}
                />
              );
            })()}
            
          </React.Fragment>
        );
      })()}

      {wandMode && (
        <div
          className="wand-click-area"
          onClick={handleWandClick}
          onMouseMove={(e) => {
            catActions.handleWandMovement({ x: e.clientX, y: e.clientY });
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleWandClick();
            }
          }}
        />
      )}
    </>
  );
};

export default CatInteractionManager;