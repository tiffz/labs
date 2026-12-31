---
paths:
  - 'src/**/*.tsx'
  - 'src/**/use*.ts'
  - 'src/gesture/**'
---

<!-- AUTO-GENERATED from .agents/rules/react.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you write a useEffect, load a picture or preview, or edit a big grid or list, and when a click or typing feels slow. Effects, stale state and fast clicks

# React effects and speed

## Effects

Use an effect only for something outside React: a timer, socket, device, canvas or URL. Calculate the rest while rendering. Lint misses some forms: [`REACT_EFFECTS.md`](../../docs/REACT_EFFECTS.md).

- **Never copy a saved value into a draft with an effect.** Use [`useSyncedDraft`](../../src/shared/hooks/useSyncedDraft.ts), except where an outside change must beat typed text, such as a number box with +/- buttons ([doc](../../docs/REACT_EFFECTS.md)). A live query returns a new object after any write, so the effect fires while someone types.
- **Guard every `await`** in an effect that can run again with a `cancelled` flag set in its cleanup.
- **Call the latest prop through `useEffectEvent`,** never `ref.current = prop` while rendering. Only effects may call it, and you cannot pass it down.
- **Keep parent callbacks (`onLoad`, `onImageError`) out of a media effect's deps.** Wrap them in `useEffectEvent` and depend on `url`, `loading` and `eager`, or a new callback reloads the picture. Model: [`PackPreviewCell.tsx`](../../src/gesture/components/PackPreviewCell.tsx).

## Fast clicks beside big grids

Read the app's `CUJs.md` and [`PERFORMANCE.md`](../../docs/PERFORMANCE.md) (skill `labs-performance`). A click must not redraw a grid, preview strip or live query it does not change.

- Keep timer, checkbox and filter state in its own child or context, away from `useLiveQuery(() => table.toArray())`.
- `memo` rows and give them stable props. An inline `onClick` needs a comparator that ignores callbacks.
- Never sort, shuffle, scan a table or call `Math.random` on each control change or in render. Do it when the user commits.
- Never disable a row while it saves in the background.
- For reported lag, add an interaction smoke (`e2e/helpers/interactionLatency.ts`). For practice or setup flows, run `npx playwright test e2e/smoke/*interaction*.spec.ts`.
