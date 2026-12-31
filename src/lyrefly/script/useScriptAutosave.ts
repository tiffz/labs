import { useCallback, useEffect, useRef, useState } from 'react';

import { useDelayedSave } from '../../shared/hooks/useDelayedSave';
import { useLabsUndo } from '../../shared/undo/LabsUndoContext';
import type { ScriptDocument } from '../types';
import { saveScriptDocument } from './useScriptDocument';

const AUTOSAVE_MS = 600;

export interface ScriptAutosaveState {
  /** Uncommitted editor value (updates immediately as the user types). */
  localHtml: string;
  saving: boolean;
  /** Call on every editor change — debounces the save and records undo on commit. */
  handleChange: (html: string) => void;
  /** Save immediately (skips the debounce) — for discrete actions like inserting a sample. */
  persistNow: (html: string) => Promise<void>;
}

/**
 * Debounced save-to-Dexie + undo wiring for the comic script document, shared by the full
 * Script stage editor and any lighter in-stage script editors (e.g. Lyrefly Thumbs).
 */
export function useScriptAutosave(
  document: ScriptDocument,
  onDocumentSaved: (doc: ScriptDocument) => void,
): ScriptAutosaveState {
  const { push, clear } = useLabsUndo();
  const [localHtml, setLocalHtml] = useState(document.markdown);
  const [committedHtml, setCommittedHtml] = useState(document.markdown);
  const [saving, setSaving] = useState(false);
  const { saves } = useDelayedSave(AUTOSAVE_MS);
  const loadedDocumentIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (loadedDocumentIdRef.current === document.id) return;
    loadedDocumentIdRef.current = document.id;
    setLocalHtml(document.markdown);
    setCommittedHtml(document.markdown);
    clear();
  }, [document.id, document.markdown, clear]);

  const persistHtml = useCallback(
    async (html: string, recordUndo: boolean): Promise<void> => {
      const previous = committedHtml;
      setSaving(true);
      try {
        const saved = await saveScriptDocument({ ...document, markdown: html });
        setLocalHtml(html);
        setCommittedHtml(html);
        onDocumentSaved(saved);
        // After the editor closes, the undo stack belongs to the next page.
        if (recordUndo && saves.isMounted()) {
          push({
            undo: () => {
              void persistHtml(previous, false);
            },
            redo: () => {
              void persistHtml(html, false);
            },
          });
        }
      } finally {
        setSaving(false);
      }
    },
    [committedHtml, document, onDocumentSaved, push, saves],
  );

  const handleChange = useCallback(
    (html: string) => {
      setLocalHtml(html);
      if (html === committedHtml) saves.cancel(document.id);
      else saves.schedule(document.id, () => persistHtml(html, true));
    },
    [committedHtml, document.id, persistHtml, saves],
  );

  const persistNow = useCallback((html: string) => persistHtml(html, true), [persistHtml]);

  return { localHtml, saving, handleChange, persistNow };
}
