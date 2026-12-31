// Minimal ECS scaffolding tailored for the cat world

import type { PlacedFurniture } from '../furniture/room';
import type { Spot } from '../furniture/spots';
import type { OwnedItem } from '../game/items';

export type EntityId = string;

export interface Transform3 {
  x: number;
  y: number; // logical world height
  z: number;
  scale?: number; // optional cached scale for views
}

export interface Velocity3 {
  vx: number;
  vy: number;
  vz: number;
}

export interface Renderable {
  kind: 'cat' | 'heart' | 'wand' | string;
  /** What to draw, for furniture. The entity's transform says where. */
  furniture?: PlacedFurniture;
  /** For a box or bowl of yours. */
  owned?: OwnedItem;
}

/** Where the cat is, when it is on, in or beside something. */
export interface Seat {
  entity: EntityId;
  owned?: OwnedItem;
  use: Spot['use'];
  /** Such as `in cardboard_box`, `couch`. */
  name: string;
  sleep: boolean;
  x: number;
  y: number;
  z: number;
}

/** What the cat is up to. Times are milliseconds left. */
export type CatPlan =
  | { phase: 'rest' | 'stay'; left: number }
  | { phase: 'walk'; to: { x: number; z: number }; seat: Seat | null; left: number }
  | { phase: 'hop'; from: Transform3; to: Transform3; seat: Seat | null; done: number };

/** What the rest of the game tells the cat. */
export interface CatWish {
  /** False while you hold the wand or steer. */
  free?: boolean;
  sleepy?: boolean;
  asleep?: boolean;
  /** You touched it since the last tick. */
  petted?: boolean;
  /** Something new to look at. */
  curious?: EntityId;
  noticed?: boolean;
  /** It has set off once. From then on a pet makes it stay, as ever, and it goes later. */
  setOff?: boolean;
  /** It is time to come and sit by you, at the front of the rug, and stay. */
  called?: boolean;
  /** You asked for less motion, so it is there at once. */
  still?: boolean;
  /** You are reading, so it stays put until you are done. */
  waits?: boolean;
}

export interface ShadowProps {
  intensity?: number; // reserved for future visual tuning
  layout?: { left: number; bottom: number; width: number; height: number };
  centerY?: number; // visual baseline (shadow center)
}

export interface Clickable {
  hitRadius?: number; // pixels; simple circle for now
}

export interface CatBehavior {
  state: 'idle' | 'alert' | 'pouncePrep' | 'pouncing' | 'recover' | 'sleeping';
}

export interface CatIntent {
  sleeping?: boolean;
  alert?: boolean;
  pouncePrep?: boolean;
  pouncing?: boolean;
  noseBoop?: boolean;
  earLeft?: boolean;
  earRight?: boolean;
  tailFlick?: boolean;
  cheekPet?: boolean;
  startled?: boolean;
  subtleWiggle?: boolean;
  happyJump?: boolean;
  jumpType?: 'happy' | 'powerful'; // Type of jump: happy (light bounce) or powerful (run/pounce)
}

export interface CatAnim {
  smiling?: boolean;
  earWiggle?: 'left' | 'right' | null;
  tailFlicking?: boolean;
  startled?: boolean;
  subtleWiggle?: boolean;
}

export interface RunControlIntent {
  moveX?: number; // -1..1
  moveZ?: number; // -1..1
  boost?: boolean; // hint for boosted speed (e.g., pounce assist)
}

export interface JumpState {
  hasDoubleJumped?: boolean; // Whether the double jump has been used in this jump cycle
  isGrounded?: boolean; // Whether the cat is currently on the ground
}

export type Component = Transform3 | Velocity3 | Renderable | ShadowProps | Clickable | CatBehavior | CatIntent | CatAnim | RunControlIntent | JumpState;

class ComponentStore<T extends object> {
  private data = new Map<EntityId, T>();
  get(id: EntityId): T | undefined { return this.data.get(id); }
  set(id: EntityId, value: T): void { this.data.set(id, value); }
  delete(id: EntityId): void { this.data.delete(id); }
  entries(): IterableIterator<[EntityId, T]> { return this.data.entries(); }
  get size(): number { return this.data.size; }
}

class EntityStore {
  private nextId = 0;
  create(): EntityId {
    return `e${this.nextId++}`;
  }
}

export interface WorldDebug {
  dtMs?: number;
  walking?: boolean;
  walkingProp?: boolean;
  domWalkingClass?: boolean;
  domBobAnimating?: boolean;
  domBobAnimationName?: string | null;
  domBobPlayState?: string | null;
  domBobAmpl?: string;
  bobAmpl?: string;
  walkSpeedInst?: number;
  walkSpeedComp?: number;
  walkSpeedScreen?: number;
  cameraTx?: number;
  runSpeedX?: number;
  runSpeedZ?: number;
  runSpeed?: number;
  lastRunInput?: unknown;
  pouncePhase?: unknown;
  lastImpulse?: unknown;
  [key: string]: unknown;
}

export class World {
  readonly entities = new EntityStore();
  readonly transforms = new ComponentStore<Transform3>();
  readonly velocities = new ComponentStore<Velocity3>();
  readonly renderables = new ComponentStore<Renderable>();
  readonly shadows = new ComponentStore<ShadowProps>();
  readonly clickables = new ComponentStore<Clickable>();
  readonly cats = new ComponentStore<CatBehavior>();
  readonly catIntents = new ComponentStore<CatIntent>();
  readonly catAnims = new ComponentStore<CatAnim>();
  readonly runControls = new ComponentStore<RunControlIntent>();
  readonly jumpStates = new ComponentStore<JumpState>();
  readonly seats = new ComponentStore<Seat>();
  readonly catPlans = new ComponentStore<CatPlan>();
  readonly catWishes = new ComponentStore<CatWish>();
  /** What the cat used last, so that it picks something else. */
  lastUse?: string;
  /** The current room's seed; its furniture lives in entities. */
  room?: { seed: number };
  /** Something you just bought. The camera shows it to you, once. */
  arrival?: EntityId;
  debug: WorldDebug = {};
}

// System runner
export type System = (world: World, dtMs: number) => void;

export class SystemRunner {
  private systems: System[] = [];
  add(system: System) { this.systems.push(system); }
  step(world: World, dtMs: number) {
    for (const sys of this.systems) sys(world, dtMs);
  }
}


