// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import ChordScoreRenderer from './ChordScoreRenderer';
import type { ChordProgressionState } from '../types';

const baseState: ChordProgressionState = {
  progression: {
    name: 'Regression',
    progression: ['IV', 'V', 'I', 'V'],
  },
  key: 'D',
  tempo: 120,
  timeSignature: { numerator: 12, denominator: 8 },
  stylingStrategy: 'one-per-beat',
  voicingOptions: {
    useInversions: false,
    useOpenVoicings: false,
    randomizeOctaves: false,
  },
  soundType: 'piano',
  measuresPerChord: 1,
};

describe('ChordScoreRenderer', () => {
  it('avoids standalone flag glyphs in 12/8 one-per-beat rendering', async () => {
    const { container } = render(<ChordScoreRenderer state={baseState} />);

    await waitFor(() => {
      expect(container.querySelector('svg')).toBeInTheDocument();
    });

    // Regression guard: this mode should render beamed groups without orphan flag glyphs.
    const flagLikeNodes = container.querySelectorAll(
      '.vf-flag, [class*="vf-flag"], g.flag, [class*="flag"]'
    );
    expect(flagLikeNodes.length).toBe(0);
  });

  it('keeps the flag on a lone eighth, so that a bar adds up', async () => {
    const { container } = render(
      <ChordScoreRenderer
        state={{
          ...baseState,
          timeSignature: { numerator: 4, denominator: 4 },
          stylingStrategy: 'pop-rock-ballad',
        }}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('svg')).toBeInTheDocument();
    });

    // The bass of each bar: dotted quarter, eighth, dotted quarter, eighth.
    expect(container.querySelectorAll('.vf-flag').length).toBe(4 * 2);
  });

  it('renders beam groups for 12/8 one-per-beat patterns', async () => {
    const { container } = render(<ChordScoreRenderer state={baseState} />);

    await waitFor(() => {
      expect(container.querySelector('svg')).toBeInTheDocument();
    });

    const beamNodes = container.querySelectorAll('.vf-beam, [class*="vf-beam"]');
    expect(beamNodes.length).toBeGreaterThan(0);
  });

  it('renders connected stems for multi-measure 12/8 one-per-beat lines', async () => {
    const { container } = render(
      <ChordScoreRenderer
        state={{
          ...baseState,
          key: 'F',
          progression: {
            name: 'Fm line',
            progression: ['i', 'III', 'VI', 'V'],
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('svg')).toBeInTheDocument();
    });

    const flagLikeNodes = container.querySelectorAll(
      '.vf-flag, [class*="vf-flag"], g.flag, [class*="flag"]',
    );
    expect(flagLikeNodes.length).toBe(0);

    const noteGroups = container.querySelectorAll('.vf-stavenote, [class*="vf-stavenote"]');
    expect(noteGroups.length).toBeGreaterThan(0);

    noteGroups.forEach((group) => {
      const flags = group.querySelectorAll('.vf-flag, [class*="vf-flag"]');
      expect(flags.length).toBe(0);
    });
  });

  it('redraws when one custom progression replaces another', async () => {
    const custom = (progression: ChordProgressionState['progression']['progression']) => ({
      ...baseState,
      key: 'C' as const,
      progression: { name: 'Custom progression', progression },
    });
    const { container, rerender } = render(<ChordScoreRenderer state={custom(['I', 'VII'])} />);
    await waitFor(() => expect(container.querySelector('svg')).toBeInTheDocument());
    rerender(<ChordScoreRenderer state={custom(['I', 'vii°'])} />);
    const names = [...container.querySelectorAll('svg text')].map((text) => text.textContent);
    expect(names).toContain('B°');
  });
});
