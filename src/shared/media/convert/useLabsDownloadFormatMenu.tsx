import { useCallback, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import CircularProgress from '@mui/material/CircularProgress';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import { useLabsDisclosureMenu } from '../../a11y/useLabsDisclosureMenu';
import {
  labsDownloadFormatOptions,
  type LabsDownloadFormat,
  type LabsDownloadSource,
} from './mediaDownloadFormats';

export interface UseLabsDownloadFormatMenuOptions extends LabsDownloadSource {
  /** Fetch, convert and save. Reject to show the error in the menu. */
  onDownload: (format: LabsDownloadFormat) => void | Promise<void>;
  disabled?: boolean;
}

export interface LabsDownloadFormatMenu {
  /** Spread onto the download button. Opens the menu for media, downloads at once otherwise. */
  triggerProps: {
    onClick: (event: MouseEvent<HTMLElement>) => void;
    disabled: boolean;
    'aria-haspopup'?: 'menu' | 'dialog' | 'true';
    'aria-expanded'?: boolean;
    'aria-controls'?: string;
  };
  /** True while a download or conversion runs; show a spinner in the button. */
  busy: boolean;
  /** Whether this file offers a format menu at all. */
  hasMenu: boolean;
  /** The menu is showing. Hover cards hold themselves open while it is, or the menu unmounts. */
  open: boolean;
  /** Render once, anywhere; it portals. `null` for files with no format choice. */
  menu: ReactNode;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "We couldn't save that file. Try again.";
}

/**
 * One download button, any number of formats. Audio and video files get a menu (original, MP3,
 * WAV); everything else keeps its one-click download. The menu stays open while a conversion
 * runs, so the spinner and any error appear next to the choice that caused them.
 *
 * Formats come from `labsDownloadFormatOptions`; the caller's `onDownload` does the fetching and
 * calls `convertMediaToAudio` for anything but `original`.
 */
export function useLabsDownloadFormatMenu({
  mimeType,
  fileName,
  knownMedia,
  onDownload,
  disabled = false,
}: UseLabsDownloadFormatMenuOptions): LabsDownloadFormatMenu {
  const options = useMemo(
    () => labsDownloadFormatOptions({ mimeType, fileName, knownMedia }),
    [mimeType, fileName, knownMedia],
  );
  const hasMenu = options.length > 0;
  const { menuId, getTriggerA11yProps } = useLabsDisclosureMenu();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [running, setRunning] = useState<LabsDownloadFormat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = anchor !== null;

  const run = useCallback(
    async (format: LabsDownloadFormat): Promise<boolean> => {
      setRunning(format);
      setError(null);
      try {
        await onDownload(format);
        return true;
      } catch (err) {
        setError(errorMessage(err));
        return false;
      } finally {
        setRunning(null);
      }
    },
    [onDownload],
  );

  const close = useCallback(() => {
    setAnchor(null);
    setError(null);
  }, []);

  const onClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      event.stopPropagation();
      if (disabled || running) return;
      if (hasMenu) {
        setAnchor(event.currentTarget);
        return;
      }
      void run('original');
    },
    [disabled, hasMenu, run, running],
  );

  const pick = useCallback(
    async (format: LabsDownloadFormat) => {
      if (running) return;
      if (await run(format)) setAnchor(null);
    },
    [run, running],
  );

  const menu = hasMenu ? (
    <Menu
      id={menuId}
      anchorEl={anchor}
      open={open}
      onClose={close}
      onClick={(event) => event.stopPropagation()}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ list: { dense: true, 'aria-label': 'Download as' } }}
    >
      {options.map((option) => (
        <MenuItem
          key={option.id}
          disabled={running !== null && running !== option.id}
          aria-busy={running === option.id}
          onClick={() => void pick(option.id)}
          sx={{ gap: 1.5, minWidth: 220 }}
        >
          <ListItemText
            primary={option.label}
            secondary={running === option.id && option.id !== 'original' ? 'Converting…' : option.hint}
          />
          {running === option.id ? <CircularProgress size={16} aria-hidden /> : null}
        </MenuItem>
      ))}
      {error ? (
        <Typography
          role="alert"
          variant="body2"
          color="error"
          sx={{ px: 2, py: 1, maxWidth: 260 }}
        >
          {error}
        </Typography>
      ) : null}
    </Menu>
  ) : null;

  return {
    triggerProps: {
      onClick,
      disabled: disabled || running !== null,
      ...(hasMenu ? getTriggerA11yProps(open) : {}),
    },
    busy: running !== null,
    hasMenu,
    open,
    menu,
  };
}
