import { BOWLS } from './bowls';
import { BOXES } from './boxes';
import type { Kit } from './kit';

/** Things that come from a generator, by shop id. No two are alike. */
export const KITS = { cardboard_box: BOXES, ceramic_bowl: BOWLS } satisfies Record<string, Kit>;
export type KitThing = keyof typeof KITS;
export const isKitThing = (thing: string): thing is KitThing => thing in KITS;
