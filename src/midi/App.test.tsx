// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';
import { getAppTheme } from '../shared/ui/theme/appTheme';
import App from './App';

const LAZY_FIND_TIMEOUT_MS = 8_000;

vi.mock('../shared/midi/midiInput', () => ({
  getMidiInput: () => ({
    onNote: vi.fn(),
    onConnection: vi.fn(),
    init: vi.fn().mockResolvedValue(true),
    isConnected: vi.fn().mockReturnValue(false),
  }),
}));

/** The score's code, held back until a test lets it through. */
const scoreCode = vi.hoisted(() => {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return { arrived, arrive };
});
vi.mock('../shared/notation/ScoreDisplay', async () => {
  await scoreCode.arrived;
  return { default: () => null };
});

describe('Midi App', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', {
      ...navigator,
      requestMIDIAccess: undefined,
    });
  });

  it('renders scratchpad shell', async () => {
    render(
      <ThemeProvider theme={getAppTheme('midi')}>
        <App />
      </ThemeProvider>,
    );
    expect(screen.getByRole('heading', { name: /Midi Scratchpad/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Scratchpad/i })).toBeInTheDocument();
    // ScratchpadView is lazy-loaded off the first-paint graph. Under CI's
    // coverage-instrumented cold-cache run, dynamic import resolution is slow
    // enough to exceed the default findBy timeout (root cause of an
    // intermittent CI-only failure) — same pattern as story/App.test.tsx.
    expect(
      await screen.findByRole('button', { name: /Capture last/i }, { timeout: LAZY_FIND_TIMEOUT_MS }),
    ).toBeInTheDocument();
  });

  it('shows the empty scratchpad without waiting for the score code', async () => {
    render(
      <ThemeProvider theme={getAppTheme('midi')}>
        <App />
      </ThemeProvider>,
    );
    expect(
      await screen.findByText('Your scratchpad is empty', {}, { timeout: LAZY_FIND_TIMEOUT_MS }),
    ).toBeInTheDocument();
    scoreCode.arrive();
  });
});
