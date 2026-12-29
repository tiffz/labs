# Corporate Ladder: Won't Fix

A five-floor dungeon crawl to make one button less blue. It lives at `/corp/`, and it is unlisted: off the
Labs home page, the sitemap, and search (`noindex`) until it is ready. Principles and look:
[`wontfix/DESIGN.md`](wontfix/DESIGN.md).

- **Controls:** arrow keys or WASD, or tap where you want to go. Tap the yellow arrow to walk its whole way. The only verb is walking into things. Walking into a wall waits a turn.
- **Goal:** get 3 people to approve, then take the elevator. Each wants something, shown over their head. From floor 2 anybody can want anything, and from floor 3 somebody has one more thing.
- **A shoved problem slides until something stops it.** Kevin takes it. One of the same kind merges with it. A different one gets knocked along. If the whole line is stuck, you fix the one you touched, for energy. Dots show where it will stop, and yellow squares show the price.
- **Bugs lose you. Meetings never do.** That is how you bring one to someone who wants a meeting.
- **Out of sight is out of mind, for a while.** Then it comes back, one size bigger.
- **Kevin holds 1 problem,** and bigger ones take him longer. He hands the next one back. Try again and he goes on leave, then returns as your manager. Anyone who has approved will also take 1.
- **The third approval wakes everything up,** and feedback keeps arriving ahead of you until you reach the elevator.
- **The elevator** gives back some energy, offers 1 of 3 perks, and deals a new floor. After floor 5 the button ships.
- `?seed=123` replays one exact floor.

## Code

Everything is in `wontfix/`. `floor.ts` builds the floor and `setup.ts` fills it. `game.ts` plays a turn, with `shove.ts`, `people.ts` and
`guide.ts` for its parts and `state.ts` for the numbers. `copy*.ts` holds the lines. All are plain functions with a seed.
`scene*.ts` and `art.ts` draw, `sound.ts` beeps, `describe.ts` puts the floor into words for screen readers.
`testPlayer.ts` plays whole floors in the tests. A line's `rank` in `copy.ts` decides what the player reads
first: anything that teaches a rule outranks flavor.

## Development

See [`../../AGENTS.md`](../../AGENTS.md) for agent workflow.
