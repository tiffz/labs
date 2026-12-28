# Cat Clicker — design contract

Cats diverges from the standard app shell: it is a **fullscreen 2D game viewport** (intentional body scroll lock) with Material 3–flavored game chrome layered on top.

## Rules

- **Surface language:** M3 tones — `#fef7ff` surface, Roboto, rounded cards — defined in [`styles/cats.css`](styles/cats.css); MUI chrome aligns via `getAppTheme('cats')`.
- **Game world vs chrome:** the side-view world (rooms, furniture, cat sprite) is canvas/absolute-positioned art; HUD panels (love, treats, jobs, achievements) are DOM and must stay keyboard/screen-reader reachable.
- **Viewport:** the game owns the viewport (`data-labs-scroll-lock-ok`); panels scroll internally — never reintroduce page scroll.
- **Cursor:** wand-toy mode overrides the cursor globally; keep the override scoped to `body.wand-mode-active`.
- **Copy:** playful but per [`docs/USER_COPY_STYLE.md`](../../docs/USER_COPY_STYLE.md) caps; game terms (love, treats, merits) are canon — see [`README.md`](README.md).

## Art direction

**A big silly black cat in a simple, warm, cozy room.** The owner drew the originals. Finish them better; do not restyle them. The owner turned down every restyle so far.

### The picture

1. **The cat is the star.** It is the biggest, darkest and silliest thing in the room. Nothing else competes with it.
2. **Detail follows importance.** The less a thing matters, the fewer parts and strong edges it gets. Furniture is plain.
3. **Few, big, mostly straight-edged shapes.** Soften corners; do not inflate them. No arches, outlines, props or patterns.
4. **Leave plenty of bare wall.**
5. **Every object must make sense.** Books touch shelves, furniture stands on the floor, lampshades widen downward, a window shows a real view. The cat is not in the paintings.

### Colour and light

6. **Warm and pale, with a few crisp accents.** Dusty pink, peach and honey, plus the dark window frame, the brown door and the hot pink rug. Muting the accents made the room look fuzzy. No purple or green furniture.
7. **Pieces share their pinks.** The counter uses the bookcase's. A new piece borrows a colour before it adds one.
8. **One faint top-to-bottom gradient on each large shape** ([`furniture/art/Fade.tsx`](furniture/art/Fade.tsx)). Strong ones look striped, and flat ones look like cut-out blocks. Small parts, books and the rug can be flat.
9. **The background sets the mood.** The wall fades from pink to cream like a sunrise, and the floor is a soft, sandy peach, never orange. No sunbeams, vignettes or patches of light. The only glow is a faint one at the lamp.
10. **Shadows are thin and warm brown**, never grey or black. They ground a piece; you should not notice them.
11. **The wall and floor meet cleanly**, at a pale skirting board.
12. **Buttons on the room use the room's colours**: cream with brown icons.

### Motion

13. **Background motion is slow, small and rare**, and stops for people who ask for less motion. The cat does the moving.

### How to change the art

1. Say what is wrong in one sentence, and point to it in a screenshot.
2. Change one thing at a time. A set of new looks that each change everything has never worked here.
3. Show the owner the change beside today's room, on a phone and a computer, before you ship it.
4. When the owner says no, add the reason here as a rule.

Gameplay systems and engine notes: [`DEVELOPMENT.md`](DEVELOPMENT.md) · [`AGENTS.md`](AGENTS.md).
