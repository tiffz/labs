---
paths:
  - 'src/gesture/**/*'
---

<!-- AUTO-GENERATED from .agents/rules/gesture.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you change how The Gesture Room looks, or its photos, previews or session media. Linen style, which source wins, and who owns each blob

# The Gesture Room

## Look

Read [`DESIGN.md`](../../src/gesture/DESIGN.md).

- Linen only: sage on a warm canvas, with the values in `linenTheme.ts`. No theme picker.
- Flat: no drop shadows, offset borders or gradient headlines. Sentence case. Titles use `--gesture-title-font`, buttons `--gesture-button-radius`, and the main button is sage.
- Use `--gesture-*` from [`linenTheme.ts`](../../src/gesture/design/linenTheme.ts), and `getAppTheme('gesture')` for MUI. Style in `gesture.css` under `.gesture-app`, not hex in components.
- Collection cards have no border; the preview strip carries the weight. Tabs are a segmented pill with a hover wash, no underline. Leave the account menu's look to `gesture.css`.

## Photos

[`gestureMediaPolicy.ts`](../../src/gesture/media/gestureMediaPolicy.ts), [`AGENTS.md`](../../src/gesture/AGENTS.md) § Media tiers and, for crashes or blank thumbnails, [`GESTURE_MEDIA_STABILITY.md`](../../docs/GESTURE_MEDIA_STABILITY.md).

- **Previews show https thumbnails** (`gesturePreviewImageUrl`): first `driveResolveThumbnailLink`, then the public `drive.google.com/thumbnail`, and last an `alt=media` blob. Never start with `alt=media`: that is four full files a card, and the grid stalls.
- When only `alt=media` works (private photos), hold it with the counted pins in `gesturePreviewDisplayPins.ts`, never a `gestureMediaCache` blob.
- Never connect previews to the cache's eviction events: that refetches in a storm and runs out of memory.
- **Sessions** try prefetch and IndexedDB, then the thumbnail in an `<img>`, then `alt=media`. Decode one photo at a time (`gestureSessionPhotoPipeline`).
- Only `gestureMediaCache` owns `blob:` URLs. The https cache never keeps a revoked one.
- Load thumbnails with `<img>` or `probeImageUrlLoads`, not `fetch()`: CORS blocks it on `drive.google.com/thumbnail`.
- A hidden tab fetches nothing, and a strip fetches only when `previewFetchEnabled && near`.
- Run `gesturePreviewDisplayInvariants`, `gesturePreviewImageUrl` and `gesturePreviewDisplayAudit` tests and `e2e/smoke/gesture-preview-strip.spec.ts`.
