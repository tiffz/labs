# React effects

An effect keeps something **outside** React in step with state: a socket, a timer, the microphone, a
canvas, the URL. If nothing outside React is involved, you probably do not need one
([You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)).

We do not ban `useEffect`. An audit on 2026-12-28 found 797 effects, and every listener, timer and
observer in them had a cleanup. The bugs came from two shapes, below.

## Before you write one

| You want to                                   | Do this                                                            |
| --------------------------------------------- | ------------------------------------------------------------------ |
| Work something out from props or state        | Calculate it while rendering (`useMemo` if it is slow)             |
| React to a click or a key                     | Put it in the event handler                                        |
| Edit a saved value in a text field            | [`useSyncedDraft`](../src/shared/hooks/useSyncedDraft.ts)          |
| Start over when a different row or song opens | Give the component a `key`                                         |
| Read IndexedDB                                | `useLiveQuery`                                                     |
| Call the latest prop from inside an effect    | `useEffectEvent`, not `ref.current = prop` while rendering         |
| Load something over the network               | An effect with a `cancelled` flag, in a hook that others can share |

## The two bugs it found

### 1. A draft reset from the saved value

```tsx
useEffect(() => setDraft(saved.notes), [saved]); // erases what you are typing
```

A Dexie live query returns new objects after **any** write to its table, so `saved` "changes" when
another field, another row or a Drive sync saves. Tests reproduced it erasing typed notes in
Lyrefly and unsaved edits in Encore's song media dialog.

```tsx
const [draft, setDraft] = useSyncedDraft(saved.notes, saved.id);
```

Pass a string, a number or a memoized object; a new object on each render loops. Do not use it where an
outside change must beat typed text, such as a number box with +/- buttons.

### 2. An old answer that arrives last

```tsx
useEffect(() => {
  let cancelled = false;
  void search(query).then((hits) => {
    if (!cancelled) setHits(hits);
  });
  return () => {
    cancelled = true;
  };
}, [query]);
```

Clearing a debounce timer is not enough: it cannot stop a search that was already sent. The same
goes for anything you open. If cleanup can run while `start()` is still waiting, `start()` must
notice and close what it opened, or the microphone stays on.

## What checks this

- `labs-effects/no-draft-reset-in-effect` and `labs-effects/guard-async-effect`
  ([`eslint-rules/effects.mjs`](../eslint-rules/effects.mjs)) run inside `npm run lint`. If a flagged line
  is right, disable the rule on that line and say why.
- `npm run check:react-hooks-ratchet` fails when any file gains a React Compiler finding.

**What lint misses:**

- async work in a `useCallback` that an effect calls
- late work that is not a `setX` call: opening a device, `dispatch`, a callback prop
- a flag that cleanup sets but nothing checks
- any effect that compares a `ref.current`, or for drafts, mentions editing or focus
- drafts whose setter does not have "Draft" in its name
