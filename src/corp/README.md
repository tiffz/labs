# Corporate Ladder

A lightweight, emoji-first roguelite about climbing the corporate dungeon. Navigate procedurally generated office floors, manage your stats, and try to reach the top!

## Features

- **Procedural Generation**: Each floor is randomly generated with rooms, corridors, and entities
- **Field of View**: Fog of war reveals areas as you explore
- **Stat Management**: Track productivity, happiness, and reputation
- **Skills System**: Unlock and upgrade skills as you progress
- **Inventory**: Collect items to help you on your journey
- **Game Over Conditions**: Game ends when stats drop too low or you reach the CEO floor

## How to Play

1. **Move**: Use arrow keys or WASD to navigate the dungeon
2. **Explore**: Reveal the map by moving into new areas
3. **Manage Stats**: Keep an eye on productivity, happiness, and reputation
4. **Collect Items**: Pick up items to boost your stats
5. **Reach the Top**: Try to climb as high as possible!

## Game Mechanics

- **Procedural Floors**: Each floor is randomly generated
- **Fog of War**: Only visible areas are shown on the map
- **Stat Decay**: Stats decrease over time - manage them carefully
- **Promotion System**: Reach higher floors to advance your career

## Prototype: Won't Fix

`/corp/?prototype` plays a one-floor test of a new core rule: you cannot kill a problem, only move it.
The plain `/corp/` URL is still the game described above. Code is in [`wontfix/`](wontfix/).

- **Controls:** arrow keys, WASD, swipe, or tap the side you want to go. The only verb is walking into things. Walking into a wall waits a turn.
- **A shoved problem slides until something stops it.** Kevin takes it, Prod launches it (it returns 8 turns later, bigger), another bug merges with it, and a wall just stops it. Shove it again while it is against the wall and you fix it, for energy.
- **3 problems, 3 answers:** move a bug before it grows, pass a sync on before you have to attend, never touch the fridge thread.
- **Kevin holds 1 problem.** Walk into him and you swap places. A second one sends him on vacation, and he returns as your manager.
- **Faded pieces sit out the next turn; red-outlined ones are about to hit you.**
- **After 40 turns, or when your energy runs out,** pick how far to inflate 3 claims, the biggest last. The more you gave Kevin, the less he vouches for. Running out of energy always means no promotion.

`game.ts` is the rules, `packet.ts` the review, `copy.ts` the lines. `describe.ts` puts the board into words for screen readers. All are plain functions with a seed, so a run replays exactly. A line's `rank` in `copy.ts` decides what the player reads first: anything that teaches a rule outranks flavor.

## Development

See [`../../AGENTS.md`](../../AGENTS.md) for agent workflow.
