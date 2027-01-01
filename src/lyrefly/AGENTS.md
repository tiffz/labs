# Lyrefly — agent context

Nested **`AGENTS.md`**. Root: [`../../AGENTS.md`](../../AGENTS.md).

## Start here

1. [`README.md`](README.md) — 2-surface studio, routes, Drive layout
2. [`DESIGN.md`](DESIGN.md) — Riso Cube tokens (White Cube + Riso Alley)
3. [`docs/adr/0033-lyrefly-drawing-studio-architecture.md`](../../docs/adr/0033-lyrefly-drawing-studio-architecture.md) — Drawing engine seam, Dexie v8, tiled sync

## Architecture

- **Engine boundary (ADR 0033 B7):** React UI under `components/` and `studio/ui/` must talk to the canvas ONLY through `CanvasEnginePort` (`studio/engine/canvasEnginePort.ts`) and `createCanvasEngine` (`studio/engine/createCanvasEngine.ts`). Never import `WebCanvasEngine`, `tileStore`, or `comicFlatting` from UI files (enforced by `canvasEnginePortGuardrails.test.ts`).
- **Dexie v8 + immutable tiles:** Canvas tiles and composites live in `canvasTileBlobs` / `canvasCompositeBlobs` as `ArrayBuffer + mimeType` (WebKit safe) and never overwrite legacy immutable `PageRevision` rows.
- **Drive sync:** Dirty `'page_canvas'` pages upload content-addressed tiles before `canvas/page.json` (`drive/lyreflyCanvasDriveSync.ts`); concurrent same-tile conflicts fork a sibling `"{name} (other device)"` layer (`studio/storage/lyreflyCanvasMerge.ts`).
- **Staged uploads (ADR 0030):** Every `<input type="file">` uses `useLabsStagedFileUploads` from `src/shared/upload/`.

## Pitfalls

- `useLiveQuery` undefined = loading — always use `resolveDexieLiveQuery`.
- Never place lowercase string literals matching icon names directly inside MUI `<IconButton>` props (`scripts/icon-font.mjs` treats them as Material Symbols names).
- Keep new files under 600 lines (`npm run check:component-size`) and avoid em dashes or `"Please "` in TSX UI strings (`npm run check:ui-copy`).

## Tests

- Unit & guardrails: `npx vitest run src/lyrefly/`
- E2E smokes: `e2e/smoke/lyrefly-gallery.spec.ts`, `e2e/smoke/lyrefly-staged-uploads.spec.ts`
