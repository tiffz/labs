---
paths:
  - 'src/zines/App.tsx'
  - 'src/zines/components/SpreadPreview.tsx'
  - 'src/zines/components/SharedImageLibrary.tsx'
  - 'src/zines/components/BookReader.tsx'
  - 'src/zines/components/PrintSheetCanvas.tsx'
  - 'src/zines/utils/imageDisplay.ts'
  - 'src/zines/utils/pdfMetrics.ts'
  - 'src/zines/utils/pdfGenerator.ts'
---

<!-- AUTO-GENERATED from .agents/rules/zines.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you touch images, PDF export or paper sizes in Zine Studio. Thumbnails on screen, full size in print

# Zine Studio images and export

[`DEVELOPMENT.md`](../../src/zines/DEVELOPMENT.md) § Image display tiers and § Export DPI & size math.

- Grids, edit slots and spread thumbnails use `thumbnailUrl`, `bookletPreviewSrc` or `previewImages`. Only export, the print sheet and PDF use the full `dataUrl` or `imageData`.
- Make new thumbnails after a combine or split. Never leave the screen on full-size images.
- Paper sizes are in millimetres. Call `paperDimensionToInches` before you multiply by DPI.
- Estimate PDF size from compressed bytes per pixel, not raw RGBA.
- Upload and canvas limits are `MAX_IMAGE_DIMENSION` and `MAX_EXPORT_CANVAS_DIMENSION` in `constants/index.ts`.
