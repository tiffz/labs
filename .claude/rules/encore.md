---
paths:
  - 'src/encore/components/EncoreMainShell.tsx'
  - 'src/encore/components/LibraryScreen.tsx'
  - 'src/encore/components/PerformancesScreen.tsx'
  - 'src/encore/components/PracticeScreen.tsx'
  - 'src/encore/context/**'
  - 'src/encore/originals/**'
  - 'src/shared/music/chordPro/**'
  - 'src/encore/components/performance/**'
  - 'src/encore/components/PerformanceEditorDialog.tsx'
  - 'src/encore/components/song/SongPerformances*.tsx'
  - 'src/encore/theme/encoreUiTokens.ts'
  - 'src/shared/components/DragDropFileUpload.tsx'
  - 'src/encore/components/song/PracticeResourceDnD.tsx'
  - 'src/encore/components/song/practiceResourceDragContext.ts'
  - 'src/encore/components/song/PracticeResourcesPanel*.tsx'
  - 'src/encore/components/song/usePracticeResourceDnD.ts'
  - 'src/encore/ui/EncoreMediaLinkRow.tsx'
  - 'src/encore/repertoire/practiceResourceOrder.ts'
  - 'src/encore/repertoire/practiceResourceDragIds.ts'
  - 'e2e/smoke/encore-practice-resource-dnd.spec.ts'
---

<!-- AUTO-GENERATED from .agents/rules/encore.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you edit an Encore tab, its shell or contexts, performances, practice resource chips, Originals, or the shared ChordPro chart code. Hidden tabs, drag and drop, chord painting, layout

# Encore

## Tabs stay mounted, so a hidden one does no work

`EncoreMainShell` hides Library, Practice, Originals and Performances with `display: none`. See [`ARCHITECTURE.md`](../../src/encore/ARCHITECTURE.md) § Client performance.

- Pass the active flag (`heavyListTabActive`, `listActive`, `practiceTabActive`) into the screen. Gate rows, stats, table data **and `columns`**: `if (!tabActive) return cacheRef.current`. List the flag in the memo's deps.
- Skip large subtrees when hidden (`hubActive` on `useSongPageMediaHub`). No live query or context per card. `document` and drag listeners do nothing in a hidden tab.
- Shell parts read slice hooks (`useEncoreLibraryTables`, `useEncoreAuth`), not `useEncore()`. A thin wrapper reads Dexie and the memoized body uses `useEncoreTabFrozenSnapshot`.
- Tab clicks use `startTransition` and `navigateEncore`, and keep their `href`.
- Open every tab once, hard refresh, then run `e2e/smoke/encore-tab-navigation-interaction.spec.ts`.

## Performances

Read [`PERFORMANCE_UX.md`](../../src/encore/PERFORMANCE_UX.md). Extend `components/performance/`; add no third link or upload block to the dialog.

- Upload with `DragDropFileUpload`: `tone="soft"` in the editor, `tone="brand"` for bulk import.
- `PerformanceVideoPrimaryRowAction` is one button slot for both active and promote.
- Lists play through `PerformanceVideoPlayableThumb`; pass `hidePlay` to `PerformanceMediaActions` so play shows once.
- Use `encoreUiTokens.ts` or `alpha(primary.main, …)`. `text.primary` is dark violet: never use it for upload labels or soft surfaces.
- New behavior gets a test beside `performance/*.test.ts`. After shell or provider changes, hard refresh `#/library` and `#/practice`.

## Practice resource chips

- Do not change the DOM during a drag: no swapping `<a>` for `<span>`. Set `pointer-events: none` inside the chip while it is dragged.
- Never capture `pointerup` on a chip; dnd-kit needs it to finish the drop. Block clicks only after a drop (`shouldSuppressPracticeResourceChipNavigation`).
- Drop rules live in `practiceResourceOrder.ts` and `practiceResourceDragIds.ts`. Run their tests, `practiceResourceDragContext.test.ts` and `e2e/smoke/encore-practice-resource-dnd.spec.ts`. New drop rules update the ids test, and the smoke if people see a change.

## Originals: chord painting

Read [`originals/DEVELOPMENT.md`](../../src/encore/originals/DEVELOPMENT.md); update the tests in its § Tests map.

- Select, move and delete by `ChordMarker.id`, not `charIndex`: a word can hold several chords.
- A move stays on its line. Snap with `snapChordColumnToCharIndex` before you compare or write `charIndex`.
- `upsertChordAtIndex` replaces every chord at that index. Do not use it to add a second one.
- `pointerdown` runs before `click`, so clearing the selection there breaks move-to-word. Call `resolveEventTargetElement` before `.closest()`.

## Originals: layout

- The song page and library table scroll with `#main.in-scroll-region`. Add no inner scroller or `maxHeight`, except the chord paint editor's inner region.
- On the chords stage, the stepper, sticky palette and chart are direct children of that region (`display: contents` on the workspace).
- Space blocks with `encorePageSectionGap` and pad cards with `encoreSurfaceContentPad` or `encoreSurfacePadX` (`encoreM3Layout.ts`).
- Filter chips and row selection sit above the table.
- A pasted chart is detected on Write lyrics and Brainstorm, and opens Add chords (`pastedChartImport.ts`).
