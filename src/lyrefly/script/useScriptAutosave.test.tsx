// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LabsUndoProvider, useLabsUndo } from '../../shared/undo/LabsUndoContext';
import { lyreflyDb } from '../db/lyreflyDb';
import type { ScriptDocument } from '../types';
import { useScriptAutosave } from './useScriptAutosave';

const DOC: ScriptDocument = {
  id: 'script-1',
  projectId: 'project-1',
  markdown: '<p>Old</p>',
  blocks: [],
  pacingWarnings: [],
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const onSaved = vi.fn();

function Editor() {
  const { handleChange } = useScriptAutosave(DOC, onSaved);
  return <button onClick={() => handleChange('<p>New</p>')}>Type</button>;
}
function Page({ open }: { open: boolean }) {
  return (
    <>
      <output>{String(useLabsUndo().canUndo)}</output>
      {open && <Editor />}
    </>
  );
}

it('saves the last words typed when the editor closes, and adds no undo step to the next page', async () => {
  await lyreflyDb.scriptDocuments.put(DOC);
  const { rerender } = render(<Page open />, { wrapper: LabsUndoProvider });
  fireEvent.click(screen.getByRole('button', { name: 'Type' }));
  rerender(<Page open={false} />);
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  await act(async () => {});
  expect((await lyreflyDb.scriptDocuments.get('script-1'))?.markdown).toBe('<p>New</p>');
  expect(screen.getByRole('status').textContent).toBe('false');
});
