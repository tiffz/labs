---
paths:
  - 'src/**/*.tsx'
  - 'src/**/use*.ts'
---

<!-- AUTO-GENERATED from .agents/rules/react-effects.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Before writing a useEffect - use one only for things outside React, never to reset a draft, and always guard async work

# React effects

Use an effect only to keep something outside React in step: a timer, socket, device, canvas or URL.

- **Do not copy a saved value into a draft with an effect** (exceptions in the doc). Use
  [`useSyncedDraft`](../../src/shared/hooks/useSyncedDraft.ts). Live queries return new objects after any
  write to the table, so the effect fires while someone is typing.
- **Guard every `await` in an effect that can run again** with a `cancelled` flag set in the cleanup.
- **To call the latest prop from inside an effect, use `useEffectEvent`**, not `ref.current = prop` while
  rendering. Event handlers cannot call it and it cannot be passed down; there, use the prop directly.
- **Values you can calculate, calculate while rendering.**

Lint catches the common forms of the first two; a clean lint is not proof. Examples and gaps: [`docs/REACT_EFFECTS.md`](../../docs/REACT_EFFECTS.md).

Root cause classes: `stale state`, `async race`.
