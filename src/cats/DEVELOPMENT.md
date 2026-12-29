# Cat Clicker - Architecture Decision Records

This document records major architectural decisions for the Cat Clicker micro-app.

**Furniture and rooms:** [`furniture/README.md`](furniture/README.md).

## Entity-Component-System (ECS) Architecture

### Decision

Migrate from React-only state management to Entity-Component-System architecture for world state, physics, and animations.

### Rationale

**Problems with React-Only Approach**:

- Complex state synchronization between multiple systems
- Performance issues with frequent re-renders
- Difficult to manage physics and animation timing

**ECS Benefits**:

- Clear separation: React renders views, ECS owns world state
- Better performance: React subscribes to ECS updates, doesn't poll
- Easier to reason about: Systems handle specific concerns

### Implementation

**Core Components**: `Transform3`, `Velocity3`, `Renderable`, `ShadowProps`, `CatBehavior`, `CatIntent`, `CatAnim`

**Systems**: `MovementSystem`, `JumpImpulseSystem`, `ShadowSystem`, `CatStateSystem`

**React Integration**: `world-tick` CustomEvent dispatched each frame; React subscribes to reflect ECS updates without polling

### Benefits

- Smile/ear/tail animations now ECS-driven
- Happy jump and pounce hop are ECS-driven
- World loop runs systems each frame with dt clamped to 25ms for stability
- Cat X clamps to world width, preventing edge teleports

## 2D World Coordinate System

### Decision

Implement fixed-size 2D world with horizontal camera panning and perspective scaling.

### Rationale

Creates immersive environment similar to "Night in the Woods" with proper depth perception.

### Implementation

- `CatCoordinateSystem.ts`: Central service managing 3D world coordinates and screen position mapping
- Single-source projection: All projection goes through `catToScreen()` and `getShadowPosition()`
- Responsive floor: Dynamically calculates floor dimensions (40% of viewport height)

### Benefits

- Consistent world proportions across screen sizes
- Proper 3D depth perception
- Camera-aware rendering

## Furniture and Room Layout

### Decision

Build each room from a seed by packing pieces side by side. See [`furniture/README.md`](furniture/README.md).

### Rationale

The first engine kept a table of furniture sizes beside the art. The two drifted apart, so it checked for collisions against the wrong boxes, and its tests were loosened (up to 85% of rooms could overlap) until they passed.

### Implementation

- `pieces.ts` states the box each drawing fills. A browser test measures the drawing and fails if they differ.
- Things that belong together (couch and window, counter and lamp) share a column.
- Columns are packed by their drawn width, so they cannot overlap.
- `roomProblems()` lists what is wrong with a room. Tests require an empty list for 5,000 seeds.

## What the cat does by itself

### Decision

`CatChoiceSystem` moves the cat between things that offer it a spot. React tells it what is going on through `world.catWishes`, and never moves the cat.

### Rationale

The cat is the thing you click, so its own life must never get in the way of yours.

### Implementation

- **You come first.** The wand, the arrow keys and reduced motion stop it at once. A pet makes it stay.
- **It goes home.** It spends at least half its time on the rug, and never leaves while you own nothing.
- **Ground is where it sits.** `world.seats` holds the height, so jumps start and land there.
- **It says what it used** with a `cat-uses` event. The story listens, so a line about the box only appears when the cat is in one.
- Browser tests call `window.__CATS__.sit('couch')`. Live builds leave it out.

## Interaction Consistency

### Decision

Unified love calculation pattern for all interaction types.

### Rationale

Different interaction types had inconsistent love calculations and heart spawning logic, leading to bugs.

### Implementation

**Core Pattern**: Calculate love → Update game state → Spawn hearts using same calculated amount

**Key Principle**: Never use hardcoded `loveAmount` values; always use calculated love for both state and visual effects

### Benefits

- Consistent behavior across all interactions
- Visual feedback matches actual love gained
- Prevents bugs from hardcoded values

## Achievement System Stability

### Decision

Use processing ref pattern to prevent race conditions in achievement awarding.

### Rationale

Race condition bug where achievements could be awarded multiple times due to asynchronous React state updates.

### Implementation

**Processing Ref Pattern**: Check if currently being processed FIRST, before state checks. Mark as processing immediately, allow 50ms for React state to propagate before cleanup.

### Benefits

- Prevents duplicate achievement awards
- Handles rapid successive calls correctly
- Comprehensive regression tests prevent future issues

## Unified Mouse Tracking System

### Decision

Use refs instead of React state for mouse tracking to prevent render loops.

### Rationale

Mouse movement was triggering excessive React re-renders (60+ renders/second), causing performance issues.

### Implementation

- Single `document.addEventListener('mousemove')` serves entire application
- Mouse position stored in refs, never triggers React re-renders
- Components register callbacks via `onMouseMove()` for position updates

### Benefits

- Zero render loops during mouse movement
- Conditional state updates only when UI actually needs to change
- Direct DOM manipulation for performance-critical animations
- Unified event handling eliminates redundant mouse listeners

## Visual Effects System

### Decision

Unified coordinate system approach for all cat-related visual effects (hearts, Z's).

### Rationale

Ensures consistent positioning across all scenarios including camera panning, cat movement, and initialization states.

### Implementation

- Hearts: Use direct screen coordinates (`event.clientX/clientY`)
- Sleep Z's: Use direct DOM queries (`getBoundingClientRect()`)
- No manual camera compensation - CSS transforms handled automatically

### Benefits

- Works correctly in all game scenarios
- No complex position tracking systems needed
- Consistent positioning across all effects
- Test-friendly with mockable `getBoundingClientRect()`
