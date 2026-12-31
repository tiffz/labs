/**
 * GameStateManager Hook
 * 
 * Centralizes all game state mutations to reduce coupling and improve maintainability.
 * Replaces scattered setGameState calls throughout App.tsx with a clean, typed interface.
 */

import React, { useState, useCallback, useMemo } from 'react';
import type { GameState } from '../game/types';
import { getPromotionCost } from '../systems/jobTrainingSystem';
import { performInterview, canAffordInterview } from '../systems/interviewSystem';
import { getAvailableMeritPoints, getMeritUpgradeCost, meritUpgradeData } from '../data/meritUpgradeData';
import { buy, newSeed, reroll, sell } from '../game/items';
import { isTrying } from '../game/tries';
import type { Place } from '../furniture/placing';
import { GameEconomyService } from '../services/GameEconomyService';

/** The level that opens the next job. */
const UNLOCK_LEVEL = isTrying('rules') ? 3 : 5;

// Define the order in which jobs unlock (when reaching that level in the previous job)
const JOB_UNLOCK_ORDER = [
  'box_factory',      // Starting job (always unlocked)
  'software_developer',
  'librarian', 
  'chef',
  'artist',
  'detective',
  'scientist',
  'astronaut',
  'entrepreneur'
];

// Function to check if new jobs should be unlocked based on current progress
const checkJobUnlocks = (gameState: GameState): string[] => {
  const currentUnlocked = [...gameState.unlockedJobs];
  let newUnlocks = false;

  for (let i = 0; i < JOB_UNLOCK_ORDER.length - 1; i++) {
    const currentJobId = JOB_UNLOCK_ORDER[i];
    const nextJobId = JOB_UNLOCK_ORDER[i + 1];
    
    // If current job is unlocked but next job isn't
    if (currentUnlocked.includes(currentJobId) && !currentUnlocked.includes(nextJobId)) {
      const currentJobLevel = gameState.jobLevels[currentJobId] || 0;
      
      if (currentJobLevel >= UNLOCK_LEVEL) {
        currentUnlocked.push(nextJobId);
        newUnlocks = true;
      }
    }
  }

  return newUnlocks ? currentUnlocked : gameState.unlockedJobs;
};

interface GameStateManager {
  // Current state
  gameState: GameState;
  
  // Currency operations
  currency: {
    addLove: (amount: number) => void;
    addTreats: (amount: number) => void;
    /** Pays for this many seconds. */
    applyPassiveIncome: (seconds: number) => void;
  };
  
  // Job system operations
  jobs: {
    promoteJob: (jobId: string) => boolean;
    interviewForJob: (jobId: string) => boolean;
  };
  
  // Purchase operations
  purchases: {
    buyUpgrade: (upgradeId: string) => boolean;
    buyThing: (thingId: string, cat?: Place) => void;
    sellItem: (id: string) => void;
    rerollItem: (id: string) => void;
  };
  
  // Debug operations (only in dev mode)
  debug: {
    giveDebugLove: () => void;
    giveDebugTreats: () => void;
    skipTime: (finalTreats: number, loveGained: number) => void;
  };
  
  // Direct state access for external systems (like achievements)
  updateState: React.Dispatch<React.SetStateAction<GameState>>;
}

interface GameStateManagerProps {
  initialState: GameState;
}

export const useGameStateManager = ({ 
  initialState 
}: GameStateManagerProps): GameStateManager => {
  const [gameState, setGameState] = useState<GameState>(initialState);
  
  // === Currency Operations ===
  
  const addLove = useCallback((amount: number) => {
    setGameState(current => ({ 
      ...current, 
      love: current.love + amount
    }));
  }, []);
  
  const addTreats = useCallback((amount: number) => {
    setGameState(current => ({ 
      ...current, 
      treats: current.treats + amount 
    }));
  }, []);
  
  const applyPassiveIncome = useCallback((seconds: number) => {
    // Worked out from the latest state, so a purchase in the same moment is never undone
    setGameState(current => {
      const { finalTreats, loveGained, treatsGained } = GameEconomyService.calculatePassiveIncomeFromState(current, seconds);
      return finalTreats === current.treats && loveGained === 0
        ? current
        : {
            ...current,
            treats: finalTreats,
            love: current.love + loveGained,
            ...(current.treatsEarned !== undefined && { treatsEarned: current.treatsEarned + treatsGained }),
          };
    });
  }, []);
  
  // === Job System Operations ===
  
  const promoteJob = useCallback((jobId: string): boolean => {
    const level = gameState.jobLevels[jobId] || 0;
    const cost = getPromotionCost(jobId, level);
    if (cost === null || gameState.love < cost) return false;

    setGameState(prev => {
      // A double click must not pay for the same promotion twice
      if (prev.jobLevels[jobId] !== level || prev.love < cost) return prev;
      const next = {
        ...prev,
        love: prev.love - cost,
        jobLevels: { ...prev.jobLevels, [jobId]: level + 1 },
      };
      return { ...next, unlockedJobs: checkJobUnlocks(next) };
    });
    return true;
  }, [gameState.love, gameState.jobLevels]);

  /** Two rejections, then a job that pays from that second. */
  const interviewForJob = useCallback((jobId: string): boolean => {
    const before = gameState.jobInterviews[jobId];
    const rejections = before?.rejections ?? 0;
    if (gameState.jobLevels[jobId] || !canAffordInterview(gameState.love, jobId, rejections)) return false;

    const { success, message, loveCost } = performInterview(jobId, rejections, before?.lastRejectionReason);

    setGameState(prev => {
      if (prev.jobLevels[jobId] || prev.love < loveCost) return prev;
      return {
        ...prev,
        love: prev.love - loveCost,
        jobLevels: success ? { ...prev.jobLevels, [jobId]: 1 } : prev.jobLevels,
        jobInterviews: {
          ...prev.jobInterviews,
          [jobId]: {
            hasOffer: false,
            lastRejectionReason: message,
            rejections: rejections + (success ? 0 : 1),
          },
        },
      };
    });
    return success;
  }, [gameState.love, gameState.jobLevels, gameState.jobInterviews]);
  
  // === Purchase Operations ===
  
  const buyUpgrade = useCallback((upgradeId: string): boolean => {
    const currentLevel = gameState.spentMerits[upgradeId] || 0;
    const cost = getMeritUpgradeCost(currentLevel);
    const availablePoints = getAvailableMeritPoints(gameState.earnedMerits, gameState.spentMerits, gameState.story.merits);
    
    // Check if player can afford this upgrade
    const maxLevel = meritUpgradeData.find(({ id }) => id === upgradeId)?.maxLevel ?? 0;
    if (availablePoints < cost || currentLevel >= maxLevel) {
      return false;
    }
    
    // Apply the upgrade
    setGameState(prev => ({
      ...prev,
      spentMerits: {
        ...prev.spentMerits,
        [upgradeId]: currentLevel + 1
      }
    }));
    return true;
  }, [gameState.spentMerits, gameState.earnedMerits, gameState.story.merits]);
  
  // Rolled here, not in the update, because React may run an update twice.
  const buyThing = useCallback((thingId: string, cat?: Place) => {
    const seed = newSeed();
    setGameState(prev => buy(prev, thingId, seed, cat));
  }, []);

  const sellItem = useCallback((id: string) => setGameState(prev => sell(prev, id)), []);

  const rerollItem = useCallback((id: string) => {
    const seed = newSeed();
    setGameState(prev => reroll(prev, id, seed));
  }, []);

  // === Debug Operations ===
  
  const giveDebugLove = useCallback(() => {
    setGameState(prev => ({ ...prev, love: prev.love + 1000 }));
  }, []);
  
  const giveDebugTreats = useCallback(() => {
    setGameState(prev => ({ ...prev, treats: prev.treats + 1000 }));
  }, []);
  
  const skipTime = useCallback((finalTreats: number, loveGained: number) => {
    setGameState(prev => ({ 
      ...prev, 
      treats: finalTreats, 
      love: prev.love + loveGained 
    }));
  }, []);
  
  // === Direct State Access (for external systems like achievements) ===
  
  const updateState = useCallback((value: React.SetStateAction<GameState>) => {
    setGameState(value);
  }, []);
  
  return useMemo(() => ({
    gameState,
    currency: {
      addLove,
      addTreats,
      applyPassiveIncome,
    },
    jobs: {
      promoteJob,
      interviewForJob,
    },
    purchases: {
      buyUpgrade,
      buyThing,
      sellItem,
      rerollItem,
    },
    debug: {
      giveDebugLove,
      giveDebugTreats,
      skipTime,
    },
    updateState,
  }), [
    gameState,
    addLove,
    addTreats,
    applyPassiveIncome,
    promoteJob,
    interviewForJob,
    buyUpgrade,
    buyThing,
    sellItem,
    rerollItem,
    giveDebugLove,
    giveDebugTreats,
    skipTime,
    updateState,
  ]);
};