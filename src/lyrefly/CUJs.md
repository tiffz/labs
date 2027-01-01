# Lyrefly — critical user journeys

Durable workflows for manual verification, `npm run look` sweeps, and Bombadil UI fuzzing (`npm run test:fuzz:ui -- /lyrefly/`).

## Verification map (how to drive + what usually lies)

| Journey                                     | Route / entry                                                             | How to drive it                                                                                                                                                                                        | What usually lies                                                                                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CUJ-001 — Shelf boot & project open**     | `/lyrefly/` (`#/gallery` or `#/shelf`)                                    | Open `/lyrefly/?e2eSeed=1`, inspect shelf cards, press **New comic** or **Quick Sketch**, and confirm `#/draw/...` or `#/sketch/...` mounts with a live canvas                                         | A clean Dexie boot can flash an empty state before hydration finishes (`resolveDexieLiveQuery`); verify after reload too                                        |
| **CUJ-002 — Drawing studio & flatting**     | `#/draw/:projectId/:pageNodeId?`                                          | Draw a closed stroke with **Pentel Ink** or **G-Pen**, switch to flatting / bucket / **Lasso Fill**, toggle **Feel Lab** or **Script** drawer, undo/redo, and reload                                   | Canvas renders can look right in memory while tile persistence (`canvasTileBlobs`) or composite export dropped pixels — always reload or check composite output |
| **CUJ-003 — Brand Kits & Pocket sketchpad** | Header **Brand Kits** (`#/identities`), **Pocket sketchpad** (`#/pocket`) | Open **Brand Kits**, edit font/gutter/colors, close; test `#/pocket` at `390×844` phone width with `npm run look -- /lyrefly/`                                                                         | Popovers and bottom tool rails often fit desktop (`1440px`) while overflowing horizontally or clipping controls at `390px`                                      |
| **CUJ-004 — Drive backup & conflict fork**  | Header account menu → **Back up**                                         | Verify signed-out state stays local-first; when testing sync, mutate tiles across two simulated devices and confirm concurrent same-tile edits fork a `"(other device)"` layer rather than overwriting | A green local save hides silent Drive upload failures unless the status UI distinguishes local-only from backed-up (`describeDriveWriteFailure`)                |

## Automated coverage

- **Smoke / e2e:** `src/lyrefly/e2e/` + `e2e/smoke/lyrefly-*.spec.ts` + `npm run look -- /lyrefly/ --widths 390,1440`
- **Property fuzzing:** `npm run test:fuzz:ui -- /lyrefly/ --seconds=30` (`e2e/fuzz/labs.bombadil.ts`)
- **Ink QA:** `/?debug=1` inside Feel Lab (localhost/owner only; see [`BRUSH_QA.md`](BRUSH_QA.md))
