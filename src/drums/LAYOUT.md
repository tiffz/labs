# Darbuka layout

Repo conventions: [`docs/RESPONSIVE_DESIGN.md`](../../docs/RESPONSIVE_DESIGN.md).

## Desktop (over 900px)

Main column on the left (title, playback bar, notation input, staff, sequencer, rhythm info),
Note Palette as a full-height 320px sidebar on the right.

## Phone and tablet (900px and under)

| Region                 | Behaviour                                                                                                                                                                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title, bar             | Full bleed. Tempo and meter are a `MusicValueStrip`: tap a value for its picker. The meter's picker also holds its beat grouping. The bar stays on screen.                                                                   |
| Bar at 640px and under | Two rows: Play, metronome and settings, then the strip. Wider than that, one row.                                                                                                                                            |
| Workspace              | One gutter (16px, 12px at 640px and under). Cards keep their own padding.                                                                                                                                                    |
| Edit controls          | Load rhythm, undo, redo, delete last note, and ⋯ with copy link, download, random and clear. Load rhythm is outlined, so Play is the one filled button. They sit beside the heading, or on their own row at 640px and under. |
| Notation guide         | Opens across the card on a tap of the "?". The next tap outside, or Escape, closes it.                                                                                                                                       |
| Note Palette           | Sticky bottom sheet. Collapsed: a 48px "Note palette" bar. Open: 42dvh.                                                                                                                                                      |

**Phone on its side** (641 to 900px wide, 480px tall or less): the notation card and the staff sit side
by side, so the staff is on the first screen. The sequencer and the rhythm's card follow below.

**Staff:** in a box of 480px or less, each line stretches to fill it (`utils/fitStaffLines.ts`). A line
that would have to shrink by more than 15% keeps its size and scrolls. Wider boxes keep the natural size.

**Cookie banner:** on a first visit the palette sits on top of it (`--labs-cc-height`).

Keep `overflow` off `.main-content` here. `overflow-x: hidden` makes it a scroll box, and the bar then
leaves with the page.

Opening the sheet scrolls the staff between the bar and the sheet, so tap a note, tap a cell and Play
all work on one screen. If the staff is taller than that gap, it shows the selected notes, or the last
line, where a new note lands. Moving focus into the palette from the keyboard opens the sheet first.

## Degraded on touch

- **Drag a pattern onto the staff.** HTML5 drag-and-drop does not fire on touch. Tap a palette
  cell to append, or select notes on the staff and tap a cell to replace them.

## Guards

- `e2e/smoke/layout-heuristics-drums.spec.ts` — phone sheet, staff clearance, the staff on the first
  screen sideways, the banner clear of the palette, the bar's rows and height, folded tools, the guide,
  desktop sidebar unchanged.
- `e2e/smoke/responsive-all-apps.spec.ts` — the shared 390px floor.
