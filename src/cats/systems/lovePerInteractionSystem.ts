/**
 * Love Per Interaction System
 *
 * A pet is worth 1, plus a share of the love your home makes each second, so clicking stays useful
 * all game. It must never scale with the love you are holding: that compounds on every click, and
 * reached 10^260 love in 20 simulated minutes (see `story/pacing.test.ts`).
 */

const SHARE_OF_LOVE_PER_SECOND = 0.25;

export function calculateBaseLovePerInteraction(lovePerSecond: number): number {
  return 1 + Math.floor(lovePerSecond * SHARE_OF_LOVE_PER_SECOND);
}

export function calculateFinalLoveGain(
  baseLovePerInteraction: number,
  interactionType: 'petting' | 'pouncing' | 'playing_during_wand',
  energyMultiplier: number = 1,
  meritMultipliers: {
    lovePetMultiplier?: number;
    lovePounceMultiplier?: number;
    loveInteractionMultiplier?: number;
  } = {}
): number {
  let finalAmount = baseLovePerInteraction;
  
  // Apply interaction-specific scaling
  if (interactionType === 'pouncing') {
    finalAmount *= 2; // Pouncing gives double the base love
  } else if (interactionType === 'playing_during_wand') {
    finalAmount *= 1; // Playing during wand uses same base as petting
  }
  
  // Apply energy multiplier (existing system)
  finalAmount *= energyMultiplier;
  
  // Apply merit-based multipliers
  if (interactionType === 'petting' || interactionType === 'playing_during_wand') {
    finalAmount *= (meritMultipliers.lovePetMultiplier || 1);
  }
  if (interactionType === 'pouncing') {
    finalAmount *= (meritMultipliers.lovePounceMultiplier || 1);
  }
  // Global love interaction multiplier applies to all
  finalAmount *= (meritMultipliers.loveInteractionMultiplier || 1);
  
  // Round to nearest integer (no fractional love)
  return Math.round(finalAmount);
}

/** The cat is always rested. An energy bar once halved every pet after about 50 of them, for good. */
const RESTED = 2;

/** What one pet earns. */
export const lovePerPet = (
  baseLovePerInteraction: number,
  meritMultipliers: Parameters<typeof calculateFinalLoveGain>[3]
) => calculateFinalLoveGain(baseLovePerInteraction, 'petting', RESTED, meritMultipliers);
