// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { createRef, type ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import WordsScoreActionsBar from './WordsScoreActionsBar';

type Props = ComponentProps<typeof WordsScoreActionsBar>;

const props: Props = {
  hasRhythm: true,
  actionsRef: createRef(),
  isStuck: false,
  scoreMeasureCount: 4,
  estimatedSongDuration: '0:10',
  scoreZoom: 1,
  onZoomOut: vi.fn(),
  onZoomIn: vi.fn(),
  exportButtonRef: createRef(),
  exportMenuOpen: true,
  onToggleExportMenu: vi.fn(),
  onCloseExportMenu: vi.fn(),
  onCopyLyrics: vi.fn(),
  onCopyAsciiChart: vi.fn(),
  onDownloadPdf: vi.fn(),
  onOpenSharedExport: vi.fn(),
  sharedExportOpen: false,
  onCloseSharedExport: vi.fn(),
  exportAdapter: {} as Props['exportAdapter'],
};

describe('WordsScoreActionsBar', () => {
  it('shuts an open export menu when the song goes back to waiting for its rhythm', async () => {
    const { rerender } = render(<WordsScoreActionsBar {...props} />);
    expect(screen.getByText('Copy ASCII chord chart')).toBeInTheDocument();

    rerender(<WordsScoreActionsBar {...props} hasRhythm={false} />);
    await waitFor(() =>
      expect(screen.queryByText('Copy ASCII chord chart')).toBeNull()
    );
    expect(screen.getByRole('button', { name: 'Export song' })).toBeDisabled();
  });
});
