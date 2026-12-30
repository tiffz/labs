---
paths:
  - 'src/**/components/**Preview*.tsx'
  - 'src/**/components/**/*Preview*.tsx'
  - 'src/gesture/**'
---

<!-- AUTO-GENERATED from .agents/rules/stale-preview-callback-deps.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you edit a preview or image that loads in an effect. Unstable callbacks cause stale pictures

# Stale preview state — callback deps

Root cause class: **`stale state`**.

## Rule

When a preview/image cell runs `useEffect` / `useLayoutEffect` that loads or resets media from props, **do not** list unstable parent callbacks (e.g. `onImageError`, `onLoad`) in the dependency array.

## Pattern (canonical)

Wrap the callback in `useEffectEvent`; depend on stable props only (`url`, `loading`, `eager`):

```tsx
const reportImageError = useEffectEvent(() => onImageError?.());

useLayoutEffect(() => {
  // ...
  img.onerror = () => reportImageError();
}, [url, loading, eager]); // not onImageError
```

Do not write `ref.current = prop` while rendering. See [`docs/REACT_EFFECTS.md`](../../docs/REACT_EFFECTS.md).

Reference: [`src/gesture/components/PackPreviewCell.tsx`](../../src/gesture/components/PackPreviewCell.tsx).

## When adding new preview strips

- Memoize handlers at the grid level (`useCallback` + stable ids) **or** use `useEffectEvent` inside the cell when only an effect calls it.
- After canvas/GLB or preview pipeline changes, hard-refresh affected routes — HMR can mask stale effect bugs.
