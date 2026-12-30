import { useMemo, useState } from 'react';
import { HeartSpawningService, type HeartVisuals } from '../services/HeartSpawningService';
import { useStableCallback } from './useStableCallback';

interface HeartType {
  id: number;
  x: number;
  y: number;
  translateX: number;
  rotation: number;
  scale: number;
  animationDuration: number;
}

/** The hearts that float up when you pet the cat. */
export function useHearts() {
  const [hearts, setHearts] = useState<HeartType[]>([]);
  const [trackableHeartId, setTrackableHeartId] = useState<number | null>(null);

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

  const removeHeart = (id: number) => {
    setHearts((currentHearts) =>
      currentHearts.filter((heart) => heart.id !== id)
    );
  };

  return { hearts, trackableHeartId, heartSpawningService, onHeartSpawned, onTrackableHeartSet, removeHeart };
}
