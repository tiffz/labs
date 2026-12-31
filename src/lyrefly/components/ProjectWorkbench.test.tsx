// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LabsUndoProvider } from '../../shared/undo/LabsUndoContext';
import { lyreflyDb } from '../db/lyreflyDb';
import { createBlankComicProject } from '../types';
import { ProjectWorkbench } from './ProjectWorkbench';

vi.mock('./BrainstormStage', () => ({
  BrainstormStage: (p: { onBrainstormHtmlChange: (html: string) => void }) => (
    <button onClick={() => p.onBrainstormHtmlChange('<p>Notes</p>')}>Type notes</button>
  ),
}));
vi.mock('./LyreflyWorkbenchChrome', () => ({ LyreflyWorkbenchChrome: () => null }));

async function typeNotes() {
  const project = createBlankComicProject('Old title');
  await lyreflyDb.projects.put(project);
  const view = render(<ProjectWorkbench projectId={project.id} initialStage="brainstorm" onBack={vi.fn()} />, {
    wrapper: LabsUndoProvider,
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Type notes' }));
  return { id: project.id, ...view };
}
const pause = () => new Promise((r) => setTimeout(r, 700));

describe('ProjectWorkbench notes', () => {
  it('keeps a title changed while the notes were waiting to save', async () => {
    const { id } = await typeNotes();
    await lyreflyDb.projects.update(id, { title: 'New title' });
    await pause();
    expect(await lyreflyDb.projects.get(id)).toMatchObject({ title: 'New title', brainstormHtml: '<p>Notes</p>' });
  });

  it('does not bring back a comic deleted meanwhile', async () => {
    const { id } = await typeNotes();
    await lyreflyDb.projects.delete(id);
    await pause();
    expect(await lyreflyDb.projects.get(id)).toBeUndefined();
  });

  it('saves the notes at once when the page closes', async () => {
    const { id, unmount } = await typeNotes();
    unmount();
    await waitFor(async () => expect((await lyreflyDb.projects.get(id))?.brainstormHtml).toBe('<p>Notes</p>'), {
      timeout: 300,
    });
  });
});
