// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  useLabsDownloadFormatMenu,
  type UseLabsDownloadFormatMenuOptions,
} from './useLabsDownloadFormatMenu';

function DownloadButton(props: UseLabsDownloadFormatMenuOptions) {
  const menu = useLabsDownloadFormatMenu(props);
  return (
    <>
      <button type="button" aria-label="Download" {...menu.triggerProps}>
        {menu.busy ? 'busy' : 'idle'}
      </button>
      {menu.menu}
    </>
  );
}

describe('useLabsDownloadFormatMenu', () => {
  it('downloads a non-media file in one click, with no menu', async () => {
    const onDownload = vi.fn();
    render(<DownloadButton mimeType="application/pdf" fileName="Chart.pdf" onDownload={onDownload} />);
    const button = screen.getByRole('button', { name: 'Download' });
    expect(button).not.toHaveAttribute('aria-haspopup');
    fireEvent.click(button);
    await waitFor(() => expect(onDownload).toHaveBeenCalledWith('original'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('opens a format menu for video and passes the chosen format', async () => {
    const onDownload = vi.fn().mockResolvedValue(undefined);
    render(<DownloadButton mimeType="video/mp4" fileName="Gig.mp4" onDownload={onDownload} />);
    const button = screen.getByRole('button', { name: 'Download' });
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    fireEvent.click(button);

    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringContaining('Original video'),
      expect.stringContaining('MP3 audio'),
      expect.stringContaining('WAV audio'),
    ]);
    expect(onDownload).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('menuitem', { name: /MP3 audio/ }));
    await waitFor(() => expect(onDownload).toHaveBeenCalledWith('mp3'));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('keeps the menu open and shows the error when a conversion fails', async () => {
    const onDownload = vi.fn().mockRejectedValue(new Error("We couldn't read the audio in this file."));
    render(<DownloadButton mimeType="video/quicktime" onDownload={onDownload} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /WAV audio/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't read the audio in this file.");
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('does nothing while disabled', async () => {
    const onDownload = vi.fn();
    render(<DownloadButton mimeType="video/mp4" disabled onDownload={onDownload} />);
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
  });
});
