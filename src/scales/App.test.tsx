// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LabsBlockingJobProvider } from '../shared/jobs/LabsBlockingJobContext';
import App from './App';

// The scales app touches navigator.mediaDevices (via microphone gating) on
// boot. jsdom does not implement it; stub the acoustic input module so the
// smoke render stays deterministic.
vi.mock('./utils/acousticInput', () => ({
  createAcousticInput: vi.fn(() => ({
    start: vi.fn(async () => undefined),
    stop: vi.fn(() => undefined),
  })),
}));

describe('Learn Your Scales App', () => {
  it('renders the main shell without throwing', () => {
    render(
      <LabsBlockingJobProvider>
        <App />
      </LabsBlockingJobProvider>,
    );
    expect(screen.getByText(/skip to main content/i)).toBeInTheDocument();
  });

  it('lets you look around without a piano, and asks again when you start', async () => {
    render(
      <LabsBlockingJobProvider>
        <App />
      </LabsBlockingJobProvider>,
    );
    const askingForInput = () => screen.queryByRole('dialog', { name: 'Connect your piano' });

    await waitFor(() => expect(askingForInput()).toBeInTheDocument());
    fireEvent.keyDown(askingForInput()!, { key: 'Escape' });
    await waitFor(() => expect(askingForInput()).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: /practice now/i }));
    await waitFor(() => expect(askingForInput()).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(askingForInput()).toBeNull());
  });
});
