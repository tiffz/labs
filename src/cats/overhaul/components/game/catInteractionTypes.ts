import type { EconomyCalculations } from '../../services/GameEconomyService';
import type { MouseState } from '../../hooks/useMouseTracking';

interface HeartType {
  id: number;
  x: number;
  y: number;
  translateX: number;
  rotation: number;
  scale: number;
  animationDuration: number;
}

export interface CatInteractionManagerProps {
  entityId?: string;
  // Economy and love calculations
  economy: EconomyCalculations;
  
  // Cat system state and actions
  catEnergy: number;
  wandMode: boolean;
  isPouncing: boolean;
  isPlaying: boolean;
  isShaking: boolean;
  isEarWiggling: boolean;
  isHappyPlaying: boolean;
  pounceTarget: { x: number; y: number } | null;
  pounceConfidence: number;
  catActions: {
    addEnergy: (delta: number) => void;
    toggleWandMode: () => void;
    handleWandMovement: (position: { x: number; y: number }) => void;
    handleWandClick: () => void;
  };
  
  // Heart tracking
  trackableHeartId: number | null;
  hearts: HeartType[];
  
  // Sleep state from parent
  isSleeping: boolean;
  isDrowsy: boolean;
  /** The ending: it tilts its head at you. */
  isLooking?: boolean;
  
  // Callbacks to parent
  onLoveGained: (amount: number) => void;
  // initial wand position is handled in parent
  onCatPositionUpdate?: (position: { x: number; y: number; z?: number }) => void;
  trackSpecialAction: (action: 'noseClicks' | 'earClicks' | 'cheekPets' | 'happyJumps') => void;
  
  // Heart spawning service
  heartSpawningService: {
    spawnHearts: (config: {
      position: { x: number; y: number };
      loveAmount: number;
      interactionType: 'petting' | 'pouncing';
    }) => void;
  };
  
  // Unified mouse tracking
  mouseState: MouseState;
  
  // Cat world positioning
  catWorldCoords: { x: number; y: number; z: number };
  // Deprecated: shadow is computed internally from cat world coords to keep a single source of truth
  shadowCoords?: { x: number; y: number; scale: number };
  // Optional: when provided, use this as the visual baseline (shadow center)
  shadowCenterOverride?: number;
  
  // Event logging functions
  eventLoggers?: {
    logPetting: () => void;
    logPouncing: () => void;
    logHappy: () => void;
    logNoseClick: () => void;
    logEarClick: () => void;
    logCheekPet: () => void;
  };
}
