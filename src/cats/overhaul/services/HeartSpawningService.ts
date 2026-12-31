export interface HeartConfig {
  position: { x: number; y: number };
  loveAmount: number;
  interactionType: 'petting' | 'pouncing';
}

export interface HeartVisuals {
  id: number;
  x: number;
  y: number;
  translateX: number;
  rotation: number;
  scale: number;
  animationDuration: number;
  /** The one at the ending that you did not ask for. */
  isSlow?: boolean;
}

export interface HeartSpawningEvents {
  onHeartSpawned: (heart: HeartVisuals) => void;
  onTrackableHeartSet: (heartId: number | null) => void;
}

export class HeartSpawningService {
  private events: HeartSpawningEvents;

  constructor(events: HeartSpawningEvents) {
    this.events = events;
  }

  /**
   * Unified heart spawning based on love amount and interaction type
   */
  spawnHearts(config: HeartConfig): void {
    const { position, loveAmount, interactionType } = config;
    
    // Calculate number of hearts based on love amount
    const heartCount = this.calculateHeartCount(loveAmount);
    
    // Get configuration for this interaction type
    const visualConfig = this.getVisualConfig(interactionType);
    
    // Generate base timestamp for consistent IDs
    const baseTimestamp = Date.now();
    
    // Set trackable heart for the first heart (synchronously for tests)
    if (heartCount > 0) {
      const firstHeartId = baseTimestamp; // ID of first heart (index 0)
      this.events.onTrackableHeartSet(firstHeartId);
      
      // Clear trackable heart after duration
      setTimeout(() => {
        this.events.onTrackableHeartSet(null);
      }, visualConfig.trackableDuration);
    }
    
    // Spawn hearts with appropriate delays and variations
    for (let i = 0; i < heartCount; i++) {
      const delay = i * visualConfig.delayBetweenHearts;
      
      setTimeout(() => {
        const heart = this.createHeart(position, loveAmount, visualConfig, i, baseTimestamp);
        this.events.onHeartSpawned(heart);
      }, delay);
    }
  }

  private calculateHeartCount(loveAmount: number): number {
    // 1 heart per 2.5 love, minimum 1, maximum 5 for performance
    return Math.max(1, Math.min(5, Math.ceil(loveAmount / 2.5)));
  }

  private getVisualConfig(interactionType: 'petting' | 'pouncing') {
    switch (interactionType) {
      case 'pouncing':
        return {
          // Pouncing: faster, more spread out, more energetic
          delayBetweenHearts: 50, // 50ms between hearts
          spreadMultiplier: 1.5,  // More spread
          animationDuration: 0.8, // Faster animation
          velocityMultiplier: 1.3, // Faster float up
          trackableDuration: 1000,
        };
      case 'petting':
        return {
          // Petting: slower, tighter, more gentle
          delayBetweenHearts: 100, // 100ms between hearts  
          spreadMultiplier: 1.0,   // Standard spread
          animationDuration: 1.2,  // Slower animation
          velocityMultiplier: 1.0, // Standard float up
          trackableDuration: 1000,
        };
    }
  }

  private createHeart(
    position: { x: number; y: number },
    loveAmount: number,
    visualConfig: {
      delayBetweenHearts: number;
      spreadMultiplier: number;
      animationDuration: number;
      velocityMultiplier: number;
      trackableDuration: number;
    },
    heartIndex: number,
    baseTimestamp: number
  ): HeartVisuals {
    // Calculate heart size based on love amount
    const baseScale = this.calculateHeartScale(loveAmount);
    
    // Add a tiny deterministic variation that preserves monotonicity
    // Use heartIndex for deterministic offset so larger love still yields larger average scale
    const scaleVariation = ((heartIndex % 3) - 1) * 0.03; // -0.03, 0, +0.03 cycle
    const finalScale = Math.max(0.3, baseScale + scaleVariation);
    
    // Calculate spread based on interaction type and heart index
    const spreadAngle = (heartIndex / 5) * Math.PI * 2; // Distribute in circle
    const spreadDistance = 20 * visualConfig.spreadMultiplier;
    const spreadX = Math.cos(spreadAngle) * spreadDistance * Math.random();
    const spreadY = Math.sin(spreadAngle) * spreadDistance * Math.random();
    
    return {
      id: baseTimestamp + heartIndex, // Unique ID using consistent base timestamp
      x: position.x + spreadX,
      y: position.y + spreadY,
      translateX: (Math.random() - 0.5) * 40 * visualConfig.spreadMultiplier,
      rotation: (Math.random() - 0.5) * 60,
      scale: finalScale,
      animationDuration: visualConfig.animationDuration,
    };
  }

  private calculateHeartScale(loveAmount: number): number {
    // Scale hearts based on love amount - very conservative for incremental game
    const minScale = 0.45; // The first pets must be seen to land
    const maxScale = 1.4; // Reduced from 2.0 to ~70% of original max size
    const growthFactor = 0.05; // Reduced from 0.15 to much slower scaling for trillion-scale game
    
    const calculatedScale = minScale + Math.log(Math.max(1, loveAmount)) * growthFactor;
    return Math.min(calculatedScale, maxScale);
  }
} 