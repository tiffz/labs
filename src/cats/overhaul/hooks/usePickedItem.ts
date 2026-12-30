import { useCallback, useState } from 'react';
import { takeBack, type OwnedItem } from '../game/items';
import type { GameState } from '../game/types';
import type { useGameStateManager } from './useGameStateManager';

export interface CardAnchor {
  left: number;
  top: number;
  /** A phone has no space above the thing, so the card goes under the room, over the shop. */
  isBelow: boolean;
}

interface Picked {
  id: string;
  anchor: CardAnchor;
  /** What it was before the last roll. */
  before?: Pick<OwnedItem, 'traits' | 'at'>;
}

/** A little air between the card and the thing, or the room. */
const GAP_PX = 14;
/** Clears whatever a swap brings, because the card stays where it opened. */
const TALLEST_PX = 130;
/** Matches story.css. */
const CARD_WIDTH = 236;

/** The box or bowl you tapped, and what you can do with it. */
export function usePickedItem(
  game: GameState,
  { purchases, updateState }: ReturnType<typeof useGameStateManager>
) {
  const [state, setState] = useState<Picked | null>(null);
  const item = state && game.items.find(({ id }) => id === state.id);

  const pickItem = useCallback((id: string, target: HTMLElement) => {
    const { left, width, top, bottom } = target.getBoundingClientRect();
    const shop = document.querySelector('.side-panel-fixed')?.getBoundingClientRect();
    const isBelow = shop !== undefined && shop.left === 0;
    setState({
      id,
      anchor: isBelow
        ? { left: (shop.width - CARD_WIDTH) / 2, top: shop.top + GAP_PX, isBelow }
        : { left: left + width / 2, top: Math.min(top, bottom - TALLEST_PX) - GAP_PX, isBelow: false },
    });
  }, []);
  const putDown = useCallback(() => setState(null), []);

  return {
    picked: state && item ? { item, anchor: state.anchor } : null,
    pickItem,
    putDown,
    rollPicked: () => {
      if (!state || !item) return;
      setState({ ...state, before: { traits: item.traits, at: item.at } });
      purchases.rerollItem(item.id);
    },
    sellPicked: () => {
      if (item) purchases.sellItem(item.id);
      putDown();
    },
    takeBackPicked:
      state?.before && item
        ? () => {
            const { before, ...rest } = state;
            updateState((current) => takeBack(current, item.id, before!));
            setState(rest);
          }
        : undefined,
  };
}
