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

`/corp/?prototype` is the rebuild: a 5-floor dungeon crawl to make one button less blue. The plain `/corp/`
URL is still the game described above. Both are off the Labs home page, the sitemap, and search (`noindex`)
until this is ready. Principles and look: [`wontfix/DESIGN.md`](wontfix/DESIGN.md).

- **Controls:** arrow keys or WASD, or tap where you want to go. Tap the yellow arrow to walk its whole way. The only verb is walking into things. Walking into a wall waits a turn.
- **Goal:** get 3 people to approve, then take the elevator. Each wants something, shown over their head. From floor 2 anybody can want anything, and from floor 3 somebody has one more thing.
- **A shoved problem slides until something stops it.** Kevin takes it. One of the same kind merges with it. A different one gets knocked along. If the whole line is stuck, you fix the one you touched, for energy. Dots show where it will stop, and yellow squares show the price.
- **Bugs lose you. Meetings never do.** That is how you bring one to someone who wants a meeting.
- **Out of sight is out of mind, for a while.** Then it comes back, one size bigger.
- **Kevin holds 1 problem,** and bigger ones take him longer. He hands the next one back. Try again and he goes on leave, then returns as your manager. Anyone who has approved will also take 1.
- **The third approval wakes everything up,** and feedback keeps arriving ahead of you until you reach the elevator.
- **The elevator** gives back some energy, offers 1 of 3 perks, and deals a new floor. After floor 5 the button ships.
- `&seed=123` replays one exact floor.

`floor.ts` builds the floor and `setup.ts` fills it. `game.ts` plays a turn, with `shove.ts`, `people.ts` and
`guide.ts` for its parts and `state.ts` for the numbers. `copy*.ts` holds the lines. All are plain functions with a seed.
`scene*.ts` and `art.ts` draw, `sound.ts` beeps, `describe.ts` puts the floor into words for screen readers.
`testPlayer.ts` plays whole floors in the tests. A line's `rank` in `copy.ts` decides what the player reads
first: anything that teaches a rule outranks flavor.

## Development

See [`../../AGENTS.md`](../../AGENTS.md) for agent workflow.
