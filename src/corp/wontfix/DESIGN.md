# Won't Fix: design

A dungeon crawl to change the color of one button. Pixel Dungeon's simplicity, office logic, and a bug
tracker's vocabulary.

**The hook, in one breath:** a tiny task, a huge dungeon, and one verb. Walk into a problem and it becomes
somebody else's.

## Principles, and where each one shows up

Each is checked against the game, so a change that breaks one needs a reason.

### Get it in 30 seconds

| Principle                                            | Here                                                                                                                               |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Teach by doing. One action can teach a mechanic. [1] | Your first bug stands between you and Kevin. Two presses play the whole joke.                                                      |
| Keep words few. [1]                                  | One company line and one Kevin line at a time. The result is one stamp where you are looking.                                      |
| Show the outcome, do not describe it. [4]            | `REASSIGNED`, `DUPLICATE`, `WON'T FIX` are the tutorial.                                                                           |
| Let looks carry function. [1]                        | A person's thought bubble shows what they want: a meeting, a document, no bugs, no fire.                                           |
| Introduce slowly, hint only when needed. [1]         | The first room you reach has someone who can say yes on the spot, and never an outage. A hint comes only if you have not found it. |
| Clarity beats a cool idea. [4]                       | Red corners show what is about to hit you, one full turn before. Dots and yellow squares show what a shove will do and cost.       |

### Keep playing

| Principle                         | Here                                                                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Losses must feel earned. [2] [7]  | No hidden damage. The end card names what finished you.                                                               |
| Always leave a move. [7]          | Every problem can be shoved, knocked along, merged, or fixed. Nothing is stuck. Tests walk 200 floors.                |
| No single best move. [7]          | Shoving is free, but it comes back bigger. Fixing ends it, but costs energy. Kevin is slow with big ones.             |
| Something finite runs down. [2]   | Energy. New bugs keep coming, faster on later floors.                                                                 |
| Everything has a use. [2] [8]     | A meeting is a threat until somebody wants one. Then its worst habit, never leaving you alone, is how you deliver it. |
| Same rules for everyone. [8]      | Kevin as your manager shoves work back at you.                                                                        |
| Meaningful choice between floors. | Pick 1 of 3 perks. Each bends a rule you already know.                                                                |
| Short runs. [6]                   | 5 floors.                                                                                                             |

### Be funny

| Principle                                    | Here                                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Comedy is the design, not the seasoning. [6] | Each joke is a rule. If a line would still be funny with the rule removed, cut one of them.    |
| Two voices make the edge.                    | The company is smooth and notices nothing. Kevin is lowercase, blunt, tired, and on your side. |
| Situations, never people. [5]                | Nobody is stupid. Everyone is busy inside something stupid.                                    |
| Joyful, not mean. [5]                        | The best outcomes involve helping somebody.                                                    |
| A joke lands once. [6]                       | Lines rotate, and lessons outrank flavor.                                                      |

### Learned from playtests by AI agents

AI agents played it cold from screenshots, in rounds, with fixes in between. They are good at finding rules
that lie and floors that stall. They cannot tell us whether a person laughs, so none of this is proof that it is fun.

- **If Kevin says it, it must be true.** "Following you is their whole thing" sent testers out to fetch a
  meeting that forgot them, and it was where two of them wanted to quit. We changed the rule, not the line.
- **A guide must do what it looks like.** The yellow arrow invited a tap, so a tap on it walks all the way.
- **No danger, no game.** While energy never ran down, testers liked the writing and called the rest boring.
- **The preview and the rule share one function.** When they were two, they disagreed.

Sources, read 2026-12-27:

1. [10 tutorial tips from Plants vs. Zombies](https://www.gamedeveloper.com/design/gdc-2012-10-tutorial-tips-from-i-plants-vs-zombies-i-creator-george-fan)
2. [The eight rules of roguelike design](https://www.gamedeveloper.com/pc/analysis-the-eight-rules-of-roguelike-design)
3. [7 roguelikes every developer should study](https://www.gamedeveloper.com/design/7-roguelikes-that-every-developer-should-study)
4. [Into the Breach: clarity over cool ideas](https://www.gamedeveloper.com/design/-i-into-the-breach-i-dev-on-ui-design-sacrifice-cool-ideas-for-the-sake-of-clarity-every-time-)
5. [Writing comedic games the West of Loathing way](https://www.gamedeveloper.com/design/writing-comedic-games-the-i-west-of-loathing-i-way)
6. [What it takes to make a funny game](https://www.gamedeveloper.com/design/exploring-what-it-takes-to-make-a-funny-game)
7. [Reimagining failure in Into the Breach](https://www.gamedeveloper.com/design/reimagining-failure-in-strategy-game-design-in-i-into-the-breach-i-)
8. [Roguelike item and monster design revisited](https://www.gamedeveloper.com/design/roguelike-item-and-monster-design-revisited)

## Look

One canvas, 16px tiles, sprites drawn in code (`art.ts`), so there is nothing to license. Dark floor, lamp
light around you, rooms you have left stay dim. The frame around it is plain text in one mono font.
