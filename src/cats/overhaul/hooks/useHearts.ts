import { useCallback, useMemo, useState } from 'react';
import { HeartSpawningService, type HeartVisuals } from '../services/HeartSpawningService';
import { useStableCallback } from './useStableCallback';

const SLOW_HEART_S = 4.5;
const HEART_PX = 24;

/** The hearts that float up when you pet the cat. */
export function useHearts() {
  const [hearts, setHearts] = useState<HeartVisuals[]>([]);
  /** Gone after its time, and not when its animation ends: without motion that is at once. */
  const show = useCallback((heart: HeartVisuals) => {
    setHearts((current) => [...current, heart]);
    setTimeout(
      () => setHearts((current) => current.filter(({ id }) => id !== heart.id)),
      heart.animationDuration * 1000
    );
  }, []);
  const [trackableHeartId, setTrackableHeartId] = useState<number | null>(null);

  // Heart spawning service
  const heartSpawningService = useMemo(() => {
    return new HeartSpawningService({
      onHeartSpawned: (heart: HeartVisuals) => {
        show(heart);
      },
      onTrackableHeartSet: (heartId: number | null) => {
        setTrackableHeartId(heartId);
      }
    });
  }, [show]);

  const onHeartSpawned = useStableCallback<(position: { x: number; y: number }) => void>((position: { x: number; y: number }) => {
    show({
      id: Date.now(),
      x: position.x,
      y: position.y,
      translateX: Math.random() * 40 - 20,
      rotation: Math.random() * 60 - 30,
      scale: 1.0,
      animationDuration: 1,
    });
  });

  const onTrackableHeartSet = useStableCallback<(heartId: number | null) => void>((heartId: number | null) => {

    setTrackableHeartId(heartId);
  });

  /** The one you did not ask for. It takes its time, and the cat watches it go. */
  const riseSlowly = useCallback((x: number, y: number) => {
    const id = Date.now();
    show({ id, x: x - HEART_PX / 2, y: y - HEART_PX / 2, translateX: 0, rotation: 0, scale: 1.7, animationDuration: SLOW_HEART_S, isSlow: true });
    setTrackableHeartId(id);
    setTimeout(() => setTrackableHeartId(null), SLOW_HEART_S * 1000);
  }, [show]);

  return { riseSlowly, hearts, trackableHeartId, heartSpawningService, onHeartSpawned, onTrackableHeartSet };
}
