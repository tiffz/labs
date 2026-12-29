import { useState, type Dispatch, type SetStateAction } from 'react';

/**
 * A draft that starts from a saved value and never overwrites what the person is typing.
 *
 * - Not edited yet: the draft follows `saved`, so a change from another device still shows.
 * - Edited: the draft stays put until it matches `saved` again or `resetKey` changes.
 * - `resetKey` names what is being edited (a row id, or whether a dialog is open). A new key starts over.
 *
 * Use this instead of `useEffect(() => setDraft(saved), [saved])`. Dexie live queries hand back new
 * objects after any write to the table, so that effect also fires for saves that changed nothing here.
 *
 * It adjusts state while rendering, not in an effect, so no frame shows the previous row's text:
 * https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes
 * Object values must keep their identity between renders (memoize them), or this loops.
 *
 * Do not use it where an outside change must win over typed text, such as a stepper's +/- buttons.
 */
export function useSyncedDraft<T>(
  saved: T,
  resetKey: string | number | null,
): [T, Dispatch<SetStateAction<T>>] {
  const [draft, setDraft] = useState(saved);
  const [seen, setSeen] = useState({ saved, resetKey });

  if (seen.resetKey !== resetKey) {
    setSeen({ saved, resetKey });
    setDraft(saved);
  } else if (!Object.is(seen.saved, saved)) {
    setSeen({ saved, resetKey });
    if (Object.is(draft, seen.saved)) setDraft(saved);
  }

  return [draft, setDraft];
}
