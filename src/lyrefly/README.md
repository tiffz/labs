# Lyrefly

Web-first comic drawing studio with integrated comics library, Google Drive sync, and Procreate interoperability ([ADR 0033](../../docs/adr/0033-lyrefly-drawing-studio-architecture.md)).

## Two surfaces

1. **The Shelf (`#/gallery` / `#/shelf`)**
   - **Continue drawing** resumes your last comic page or sketch in one click.
   - **Loose Sketches** starts with **Quick Sketch** (instant blank canvas) and shows existing sketches, plus optional **Pocket sketchpad** (`#/pocket`) for one-thumb phone thumbnailing.
   - **Your Comics** lists every comic by last touched, filterable by **Brand Kit / Series**, with **New Comic** landing straight on Page 1.
   - **Brand Kits** (header button, `#/identities`) stores per-series comic lettering fonts, font sizes, panel gutters, trim presets, brand colors, pen names, and social/website accounts.
2. **The Drawing Studio (`#/draw/:projectId/:pageNodeId?`, `#/sketch/:seedId`, `#/pocket`)**
   - Full-bleed canvas with an auto-fading 46px toolbar and left size/opacity/undo rail.
   - **Physical inking engine:** Pentel Pocket Brush Pen (springy nylon bristle lag, velocity taper snap, multi-filament dry-brush split, paper tooth, ink pooling), G-Pen Dip Nib, Paper-Tooth Ink, Rough Pencil, and Ink Eraser, plus live **Feel Lab** tuning, non-destructive **"Retune current layer ink"**, and `.brush` / `.brushset` / `.abr` brush import.
   - **Comic flatting & live gradients:** Lasso Fill (with carve mode), Reference-Layer Gap-Closing Expand Bucket, Close-and-Fill Sweep, and clipped Live Gradients.
   - **Texture Library:** Procedural Halftone Dots, Line Screen, Crosshatch, Riso Grain, Cold-Press Bristol, and custom uploaded paper scans clipped live to any layer.
   - **Vector Panels & Lettering:** Preset comic grids, live Panel Cutter, panel clipping, live speech/thought/whisper/caption/SFX bubbles, and 1-tap **Drop bubble** from the collapsible **Script** drawer.
   - **Scoped Color Palettes:** Per-comic swatches, named **Character Palettes** (skin, hair, coat), Brand Kit colors, OKLCH shade/tint ramp, and direct eyedropper sampling from the **Character Sheets & Reference** drawer.
   - **Book & Print:** Page/Spread filmstrip, double-page spread toggle, Mixam trim/bleed guides, live **Book Preview**, Procreate layered `.psd` export & import, PDF / Mixam ZIP / Tapas ZIP / WEBTOON ZIP exports, and Publish Log.

## Routes

- `#/gallery` (or `#/shelf`) — Studio Shelf (default)
- `#/draw/:projectId/:pageNodeId?` — Comic Drawing Studio
- `#/sketch/:seedId` — Loose Sketch canvas
- `#/pocket` — Phone Pocket Sketchpad
- `#/collections/:id` — Collection viewer
- Legacy links (`#/project/:id/*`, `#/script/:id`, `#/identities`, `#/accounts`, `#/workbench`, `#/sketchbook`) redirect into the Shelf, Brand Kits sheet, or Studio drawers with zero data loss.

## Storage & Google Drive sync

- **Dexie v8 (`lyrefly`)** stores projects, pages, legacy immutable `pageRevisions`/`revisionBlobs`, tiled canvas manifests (`pageCanvasDocs`), 512×512 PNG tiles (`canvasTileBlobs` as `ArrayBuffer`), flattened previews (`canvasCompositeBlobs`), raw stroke logs (`canvasStrokeLogs`), and custom textures/brushes.
- **Drive layout (`Tiff Zhang Labs/Lyrefly/`):**
  - `progress.json` — gallery envelope (projects, identities + Brand Kits, sketchbook, collections)
  - `projects/{id}/` — flat-file comic packages; drawn pages sync dirty-only under `pages/{nodeId}/canvas/` (`page.json`, `composite__{hash8}.png`, and immutable content-addressed `tiles/{layerId}__{tx}_{ty}__{hash8}.png`) with 3-way conflict merging (concurrent same-tile edits fork a `"{name} (other device)"` layer instead of dropping pixels).
  - `sketchbook/` and `sketchbook/canvases/{seedId}/` — loose sketches.
- **Zero data loss:** Legacy uploaded `PageRevision` files, scripts, archives, collections, and Encore song adaptations ([ADR 0032](../../docs/adr/0032-other-apps-read-encore-originals.md)) stay intact.

## Dev

- `/?e2eSeed=1` — seeds a demo comic for smoke and visual tests
- `/?debug=1` — enables Brush QA & Apple Pencil trace recording inside Feel Lab (owner/localhost only; see [`BRUSH_QA.md`](BRUSH_QA.md))

Visual design: **Riso Cube** — see [`DESIGN.md`](DESIGN.md).
