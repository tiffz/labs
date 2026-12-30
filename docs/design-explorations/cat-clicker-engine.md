# Cat Clicker: a home the cat really uses

Status: **steps 1 and 2 built, 2026-12-28**, except a cat tree, which waits for the owner to choose its shapes. The rest is a plan.

The owner wants many kinds of furniture and toys, endlessly varied, that the cat sleeps in, climbs and plays with, in a game that stays simple to play. This is how the engine carries that without a special case for each thing.

## What stood in the way

Read from the code before step 1:

| Now                                                                                    | Why it blocks                                                              |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| The game counts things (`thingQuantities`)                                             | Sixteen boxes cannot be sixteen different boxes, moved, bitten or put away |
| `spawnFurniture` refuses a second piece of the same kind                               | One bowl, ever                                                             |
| `MovementSystem` returns after it moves the cat, instead of going on to the next thing | A toy added after the cat never moves                                      |
| The only ground is `y = 0`, in `MovementSystem` and `JumpImpulseSystem`                | The cat cannot stand on a platform                                         |
| Each piece is one drawing, in front of the cat or behind it                            | A cat in a bed needs the bed's back behind it and its front lip before it  |
| `CatStateSystem` only answers the player                                               | The cat never decides to do anything                                       |

## Four ideas that carry everything

**1. Every owned thing is one saved item.** What it is, its traits, where it stands or that it is put away, and what has happened to it. Counts come from the list. Items save their traits, never a seed, so better art cannot change something a player loves.

**2. A kit draws a thing and says how a cat uses it.** Today a kit returns shapes. It will also return:

- **Spots**: a place, a width and what happens there: sleep, sit, hide, scratch, bat, chew, eat.
- **Layers**: which shapes go behind a cat in that spot, and which go in front.
- **Moving parts**: shapes that swing from a point, such as a dangling toy.

A new thing is then one kit file. The cat needs no new code to use it.

**3. The cat chooses.** Every so often it picks a spot it fancies, walks or jumps there, uses it, and moves on. Sleepy cats like beds, playful ones like toys, and a cat likes what it has not used lately. Anything the player does interrupts at once. **The cat stays the thing you click**, so it returns to the rug often and never hides from the player for long.

**4. One rule book.** Every kit passes the same style rules, plus new ones for use: a spot is wide enough for the cat, a platform is within one jump of another, a sleeping cat is covered by the bed's lip but its face is not, and a toy hangs where a paw can reach.

## Toys in the main loop

The loop stays: work, treats, things, love. Toys make it worth looking up from the numbers.

- **A toy pays when the cat plays with it.** You see the cat do it and hearts come from that spot.
- **You can join in.** Tap a toy to flick it. If the cat pounces, the love is much bigger than a pet. No timer, and nothing is lost if you ignore it.
- **The cat gets bored of the same toy.** Five kinds of toy beat five of one. That gives a reason to widen the home without watching numbers.
- **Toys differ by kind, never by roll.** A mouse is chased, a plush is carried and slept on, a crinkle toy is sat on, a feather is leapt at. How each one looks is luck, and only looks.

| Thing                                     | What the cat does                     | What varies                                                                          | What stays fixed                                 |
| ----------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Box                                       | Hides, sits, very rarely bites        | Everything (built)                                                                   | Front-on, one or two ideas                       |
| Bowl                                      | Eats                                  | Glaze, print, food (built)                                                           | Low and round                                    |
| Bed                                       | Curls up with its chin on the lip     | Family: ring, cushion, cave, basket, hammock, tiny sofa. Then colour, cushion, print | Each family's curves, drawn by hand and approved |
| Cat tree                                  | Climbs, sits, bats the toy, scratches | Number, height and side of platforms, posts, cushions, a cave, toys                  | Every platform edge-on, reachable and steady     |
| Mouse, ball, feather, crinkle, plush      | Chases, bats, leaps, sits on, carries | Shape, colour, tail, face                                                            | One plain silhouette each                        |
| Maze, moving toy                          | Pokes a paw in, stalks                | Holes, track, cover                                                                  |                                                  |
| Cat plant                                 | Nibbles, then naps                    | Pot, leaves                                                                          | The one green thing                              |
| Rug, wallpaper, carpet                    | Rolls on the rug                      | Pattern, colours, border                                                             | Quiet, so furniture still stands out             |
| Painting                                  | Made by your cat                      | Paw prints, tail swipes, blobs, drawn from the room's colours                        | The frame                                        |
| Lamp, chair, table, shelf, couch, counter | Sits on top, knocks one thing off     | A few approved outlines, colours, legs, trim                                         | Your drawings remain the first of each           |

**Paintings** are the cat's own, made when it has walked through something it should not have. They are never sold and never a job: the cat does not work.

## Bites

Very rarely, and only for a box the cat has used a lot, it bites one. The bite is cut into that box for good. Keep it, or mend it with a patch of tape that also shows. It changes nothing but looks, it is never a prize you can roll, and it never happens to something you just bought.

## Hats and scarves

- **Five or six in the whole game**, each tied to one moment: a major review, an ending, a very old friendship.
- **Never bought, rolled or sold**, and nothing on screen counts how many are left.
- **One at a time.** The cat may take it off to sleep. There is no dressing screen: the hat is a thing in the room, and you put it on the cat.
- The first should come late enough to surprise a player who had no idea hats existed.

## Order

Each step ends with something to play and passes the same tests as today.

1. **Items.** One saved list, many of a kind, boxes and bowls from the kit, rerolling. Old saves convert once, with a test that nothing is lost.
2. **A cat that uses things.** Fix the movement fault, real surfaces, spots and layers, the cat's choices. Proved with one box to sit in, the bed and one tree.
3. **Arranging** and putting away. Before many large things exist, not after.
4. **Beds and trees**: families shown as pictures first, then the kits.
5. **Toys**, starting with the dangling one and the mouse. Test with fresh players whether they change what people do. If not, stop and rethink before adding more kinds.
6. **Rugs, wallpaper and paintings**, then lamps, chairs and the rest.
7. **Bites and hats**, last, because they only mean something in a home people already care about.

## Risks

- **Too much to look at.** The limit on how much is out at once matters more with every kind added.
- **Too much to understand.** One kind of thing arrives at a time, and the cat shows what it is for.
- **Phones.** Swinging parts and a wandering cat cost frames. Measure at step 2.
- **Depth that is only quantity.** Step 5 is the test of that, on purpose.
