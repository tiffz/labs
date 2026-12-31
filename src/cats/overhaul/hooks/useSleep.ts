import { useEffect, useRef, useState } from 'react';
import type { useMouseTracking } from './useMouseTracking';
import { useStableCallback } from './useStableCallback';

interface ZzzType {
  id: number;
  x: number;
  y: number;
  translateX: number;
  rotation: number;
  scale: number;
}

/** Leave the cat alone and it gets drowsy, then sleeps, and Zs float up until you move. */
export function useSleep(
  mouseState: ReturnType<typeof useMouseTracking>,
  /** The ending says when it sleeps, and a moving mouse does not wake it. */
  isHeld = false
) {
  const [isSleeping, setIsSleeping] = useState(false);
  const [isDrowsy, setIsDrowsy] = useState(false);
  const [zzzs, setZzzs] = useState<ZzzType[]>([]);
  const zzzTimeoutRef = useRef<number | null>(null);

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
    if (isHeld) return;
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

  // The story holds the cat awake
  const [wasHeld, setWasHeld] = useState(isHeld);
  if (isHeld !== wasHeld) {
    setWasHeld(isHeld);
    if (isHeld) {
      setIsDrowsy(false);
      setIsSleeping(false);
      setZzzs([]);
    }
  }

  // Start the timers on mount
  useEffect(() => {
    startInactivityTimers();

    // Capture current timers for cleanup
    const timers = timersRef.current;
    return () => {
      clearTimeout(timers.drowsinessTimer);
      clearTimeout(timers.sleepTimer);
    };
  }, [startInactivityTimers]);

  useEffect(() => {
    if (!isHeld) return;
    const timers = timersRef.current;
    clearTimeout(timers.drowsinessTimer);
    clearTimeout(timers.sleepTimer);
    timers.lastResetTime = 0;
    return () => resetInactivityTimer();
  }, [isHeld, resetInactivityTimer]);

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

  return { isSleeping, isDrowsy, setIsSleeping, setIsDrowsy, zzzs, removeZzz, resetInactivityTimer };
}
