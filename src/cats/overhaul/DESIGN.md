# Cat Clicker — design contract

Cats diverges from the standard app shell: it is a **fullscreen 2D game viewport** (intentional body scroll lock) with Material 3–flavored game chrome layered on top.

## Rules

- **Surface language:** M3 tones — `#fef7ff` surface, Roboto, rounded cards — defined in [`styles/cats.css`](styles/cats.css); MUI chrome aligns via `getAppTheme('cats')`.
- **Game world vs chrome:** the side-view world (rooms, furniture, cat sprite) is canvas/absolute-positioned art; HUD panels (love, treats, jobs, achievements) are DOM and must stay keyboard/screen-reader reachable.
- **Viewport:** the game owns the viewport (`data-labs-scroll-lock-ok`); panels scroll internally — never reintroduce page scroll.
- **Cursor:** wand-toy mode overrides the cursor globally; keep the override scoped to `body.wand-mode-active`.
- **Copy:** playful but per [`docs/USER_COPY_STYLE.md`](../../../docs/USER_COPY_STYLE.md) caps; game terms (love, treats, merits) are canon — see [`README.md`](README.md).

## Art direction

**A big silly black cat in a simple, warm, cozy room.** The owner drew the originals. Finish them better; do not restyle them. The owner turned down every restyle so far.

### The picture

1. **The cat is the star.** It is the biggest, darkest and silliest thing in the room. Nothing else competes with it.
2. **Detail follows importance.** The less a thing matters, the fewer parts and strong edges it gets. Furniture is plain.
3. **Few, big, mostly straight-edged shapes.** Soften corners; do not inflate them. No arches, outlines, props or patterns. The cat's own things, such as its bed and bowl, are the exception: they are round and plump, because stiff ones did not look cozy. Its cardboard boxes may have patterns too ([Generated things](#generated-things)).
4. **Leave plenty of bare wall.**
5. **Every object must make sense.** Books touch shelves, furniture stands on the floor, lampshades widen downward, a window shows a real view. The cat is not in the paintings.

### Colour and light

6. **Soft and pastel, with a few crisp accents.** Pale pink, peach and honey for every large shape. Only small things are crisp: prints, tape, food, the rug's border. No purple or green furniture.
   **Never darken a thing to make it stand out.** We did, step by step, until the owner found the room "less cozy".
7. **Pieces share their pinks.** The counter uses the bookcase's. A new piece borrows a colour before it adds one.
8. **One faint top-to-bottom gradient on each large shape** ([`furniture/art/Fade.tsx`](furniture/art/Fade.tsx)). Strong ones look striped, and flat ones look like cut-out blocks. Small parts, books and the rug can be flat.
9. **The background sets the mood.** The wall fades from pink to cream like a sunrise, and the floor is a pale, sandy peach, never orange. No sunbeams, vignettes or patches of light. The only glow is a faint one at the lamp.
10. **Only the cat has a shadow.** It is thin, and the rug's own pink one step deeper (`CAT_SHADOW` in [`CatView.tsx`](components/game/CatView.tsx)). Furniture, the rug and anything you buy get none: flat colour already separates them from the floor.
    **A thin pale edge separates things.** Each thing in the room has a cream line round it, two pixels wide at any size (`.pale-edge` in [`story/story.css`](story/story.css)). It lets a pink box stand before a pink bed with neither getting darker. The door, window, paintings and rug have borders of their own.
    [`e2e/cats-contrast.spec.ts`](e2e/cats-contrast.spec.ts) hides the edge and still wants 23 steps of colour distance from the background. If a new piece fails, change its colour, not its darkness. Cream disappears against the wall and floor, so keep it inside a stronger shape.
11. **The wall and floor meet cleanly**, at a pale skirting board.
12. **Buttons on the room use the room's colours**: cream, with the game's purple for the icons. The owner missed the purple when it went brown.

### Perspective

Three art directors reviewed the whole game after the owner found a cat tree "very twisted and inconsistent": its top was seen from above and its base from the front. Viewers forgive different views between two objects. They do not forgive two views inside one.

1. **Draw the front.** Everything shows one flat front face. No side faces, no lid tops, no corner views.
2. **One object, one view.** If one level of a thing is edge-on, every level is. Higher surfaces never look more open than lower ones.
3. **Only two things show a top: what lies flat on the floor, and what is open near the floor.** The rug, a bowl, a bed, an open box.
4. **Every visible top is one fifth as tall as it is wide** (0.18 to 0.22), like the rug and the bowl. Do not open it wider because it looks cozier.
5. **Raised nests show no opening.** A dip in the top edge says "nest".
6. **Turn things only by quarter turns.** A tipped box shows its dark inside as a flat rectangle. Books may lean; boxes may not.
7. **Moving a thing changes its size, never its drawing.** Stacked things share the size of the bottom one, and only closed boxes carry others.

The cat's shadow is thinner than rule 4 on purpose: it marks contact, and the owner approved it. One director wanted a thin top on every small thing. We tried it, and the tops read as extra stripes.

**Still to change:** the bed's opening is 0.31 and should be about 0.21.

### Generated things

Boxes and bowls are drawn by a generator ([`furniture/kit/`](furniture/kit/)), so nobody looks at each one. The rules above are therefore measurements in [`kit/rules.ts`](furniture/kit/rules.ts), and a test measures **every** set of options across its sizes. Open `/cats/overhaul/?artlab` to see the extremes, the ones closest to breaking a rule, a full room, or to build one by hand.

- **Never move a number to make a test pass.** Change the drawing, or say why two options clash.
- **At most two ideas on one thing**, and never none: a blank box is only a rectangle.
- **Tape and bands are a deeper shade of the thing itself.** Cream ones matched the floor and cut boxes in half.
- **Cream only goes well inside a darker shape**, such as a label or a paw print.
- **Patterns are the box's own colour, a little deeper**, big and few. Paler ones faded into the floor. At least two stripes or six spots, or it looks like tape or dirt. The owner asked for patterns on boxes; furniture stays plain.
- **Strong colours stay small, and only the cat is a big dark shape.** Large boxes on their side looked like televisions.
- **Rare means funnier, not brighter**: cat ears, a drawn face, a cat-shaped hole.
- Bite marks are not rolled. They are for the cat to make, one day.

Before the owner sees a new kit, run skill [`labs-art-review`](../../../.agents/skills/labs-art-review/SKILL.md).

### Motion

13. **Background motion is slow, small and rare**, and stops for people who ask for less motion. The cat does the moving.

### Decisions so far

Read this before you propose anything. Do not offer a turned-down idea again unless the owner asks. Quotes are the owner's.

| Date    | Idea                                                                                                                                     | Answer                                                                                                                                                   |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12 | New furniture art, rounder and more detailed                                                                                             | **No.** "Bad mobile game art". The owner wants their own drawings.                                                                                       |
| 2026-12 | Concept looks with moody lighting                                                                                                        | **No.** The simple furniture was good; the lighting was overkill.                                                                                        |
| 2026-12 | A softer, more muted palette                                                                                                             | **No.** "They feel fuzzy and hard to read".                                                                                                              |
| 2026-12 | The original drawings, with small colour fixes, in the new layout                                                                        | **Yes.** This is the look.                                                                                                                               |
| 2026-12 | A cat in the painting; strong gradients on the couch                                                                                     | **No** to both.                                                                                                                                          |
| 2026-12 | Wall that fades like a sunrise, and a faint fade on the couch                                                                            | **Yes.**                                                                                                                                                 |
| 2026-12 | A detailed counter                                                                                                                       | **No.** Too much detail for a thing that does not matter.                                                                                                |
| 2026-12 | Brown icons on the room's buttons                                                                                                        | **No.** The owner missed the purple.                                                                                                                     |
| 2026-12 | Blurred shadows, a rug with a thick side, floorboards, six new furniture drawings, and a shop restyled as a paper list with a serif font | **No.** "The art direction changes you're making look terrible. We need to keep the flat minimalistic style".                                            |
| 2026-12 | Deeper, redder shadows                                                                                                                   | **No.** They "stand out too much".                                                                                                                       |
| 2026-12 | The same brown shadows at half strength                                                                                                  | **No.** They "still have the muddy color problem".                                                                                                       |
| 2026-12 | A shadow under the cat only, in clean pink                                                                                               | **Yes.** Chosen over giving every shadow a richer version of the floor's colour.                                                                         |
| 2026-12 | A paler floor, deeper pinks, and honey for the counter top, sill and lampshade                                                           | **Yes.** Today's pieces were "hard to read against the background".                                                                                      |
| 2026-12 | A cat bed shaped like a tiny couch, and a bowl with straight sides                                                                       | **No.** "They don't look cozy to me".                                                                                                                    |
| 2026-12 | A plump round bed and a low round bowl                                                                                                   | **Yes.** Chosen over a basket with a blanket.                                                                                                            |
| 2026-12 | A cat tree with a round bed on top, seen from above                                                                                      | **No.** "Very twisted and inconsistent". See [Perspective](#perspective).                                                                                |
| 2026-12 | Pinks and woods deepened so that things stand out from the floor                                                                         | **No** longer. "We might have darkened the colors too much". Keep "a very soft, pastel aesthetic for most of the world". Separate things some other way. |
| 2026-12 | Things of one colour overlapping                                                                                                         | **No.** They "look bad" and are "unreadable". See the row below.                                                                                         |
| 2026-12 | Softer, pastel furniture and boxes, with a thin pale edge round each thing                                                               | **Yes.** Chosen over softer colours alone, and over an even paler set.                                                                                   |
| 2026-12 | The cat wearing its cardboard box                                                                                                        | **No** longer. Smaller boxes should pile up around the house.                                                                                            |

**Why the old shadows failed.** The couch base has a lightness of 74.5 out of 100 and its shadow had 74.3, so the edge vanished. The bookcase, counter and scratching post had the same fault. Fading the brown did not help: it darkened the floor without making it more colourful, and that reads as dirt.

**Never make a shadow by laying brown or black over a colour.** Take the colour it falls on and make it a little darker and _more_ colourful. If a shadow and the thing above it are within 4 steps of lightness, they merge.

"Next level", "gravitas" and "less like shovelware" mean better **colour choices inside the flat style**. They do not mean more depth, texture, detail or a new typeface.

### How to change the art

1. Say what is wrong in one sentence, and point to it in a screenshot.
2. Change one thing at a time. A set of new looks that each change everything has never worked here.
3. Show the owner the change beside today's room, on a phone and a computer, before you ship it.
4. When the owner says no, add the reason here as a rule.

Gameplay systems and engine notes: [`DEVELOPMENT.md`](DEVELOPMENT.md) · [`AGENTS.md`](AGENTS.md).
