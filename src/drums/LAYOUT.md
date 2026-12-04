# Darbuka layout

Repo conventions: [`docs/RESPONSIVE_DESIGN.md`](../../docs/RESPONSIVE_DESIGN.md).

## Desktop (over 900px)

Main column on the left (title, playback bar, notation input, staff, sequencer, rhythm info),
Note Palette as a full-height 320px sidebar on the right.

## Phone and tablet (900px and under)

| Region        | Behaviour                                                                    |
| ------------- | ---------------------------------------------------------------------------- |
| Title, bar    | Full bleed. Under 640px the bar is two rows: Play + tools, then meter + BPM. |
| Workspace     | One gutter (16px, 12px under 640px). Cards keep their own padding.           |
| Edit controls | Under 640px, Load rhythm on its own row; the seven icons share the next row. |
| Note Palette  | Sticky bottom sheet. Collapsed: a 48px "Note palette" bar. Open: 42dvh.      |

Opening the sheet scrolls the staff above its top edge, so tap-a-note then tap-a-cell works on one
screen. Moving focus into the palette from the keyboard opens the sheet first.

## Degraded on touch

- **Drag a pattern onto the staff.** HTML5 drag-and-drop does not fire on touch. Tap a palette
  cell to append, or select notes on the staff and tap a cell to replace them.

## Guards

- `e2e/smoke/layout-heuristics-drums.spec.ts` — phone sheet, staff clearance, icons inside their
  card, desktop sidebar unchanged.
- `e2e/smoke/responsive-all-apps.spec.ts` — the shared 390px floor.
