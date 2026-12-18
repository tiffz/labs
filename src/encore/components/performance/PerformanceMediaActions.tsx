import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import type { ReactElement } from 'react';
import type { EncoreHoverCardPlayProps } from '../../media/encoreMediaPlaybackTargets';
import { performanceVideoOpenLabel, performanceVideoOpenUrl } from '../../utils/performanceVideoUrl';
import type { EncorePerformance } from '../../types';
import { useEncoreAuth } from '../../context/EncoreAuthContext';
import { encoreDownloadProps, encoreDownloadTooltip } from '../../drive/encoreResourceDownload';
import { useEncoreDownloadMenu } from '../../hooks/useEncoreDownloadMenu';
import { getPrimaryPerformanceVideo } from '../../utils/performanceVideoModel';

/** Drive id of the performance's main video, or `null` for YouTube / external links. */
function primaryDriveVideoId(performance: EncorePerformance): string | null {
  const video = getPrimaryPerformanceVideo(performance);
  return video?.videoTargetDriveFileId?.trim() || video?.videoShortcutDriveFileId?.trim() || null;
}

/** Download the video, or only its audio (MP3 / WAV) for tools that take audio files. */
function PerformanceVideoDownloadButton({ driveFileId }: { driveFileId: string }): ReactElement {
  const { googleAccessToken } = useEncoreAuth();
  // An empty name keeps the file's own Drive name ("My gig.mov").
  const download = {
    ...encoreDownloadProps({ filename: '', driveFileId }, googleAccessToken),
    // Performances only hold video; this names the original "Original video" in the menu.
    mimeType: 'video/*',
  };
  const menu = useEncoreDownloadMenu(download);
  return (
    <>
      <Tooltip title={encoreDownloadTooltip(download, 'Download')}>
        <span>
          <IconButton size="small" aria-label="Download performance video" {...menu.triggerProps}>
            {menu.busy ? (
              <CircularProgress size={14} color="inherit" />
            ) : (
              <FileDownloadOutlinedIcon sx={{ fontSize: 18 }} />
            )}
          </IconButton>
        </span>
      </Tooltip>
      {menu.menu}
    </>
  );
}

export type PerformanceMediaActionsProps = {
  performance: EncorePerformance;
  playProps: EncoreHoverCardPlayProps;
  /** When true, render Play as a full button; otherwise icon-only beside Open. */
  compact?: boolean;
  /** When true, omit the play control (e.g. play is on the thumbnail overlay). */
  hidePlay?: boolean;
};

export function PerformanceMediaActions(props: PerformanceMediaActionsProps): ReactElement | null {
  const { performance, playProps, compact = false, hidePlay = false } = props;
  const openUrl = performanceVideoOpenUrl(performance);
  const openLabel = performanceVideoOpenLabel(performance);
  const canPlay = Boolean(playProps.onPlay) && !hidePlay;
  const driveVideoId = primaryDriveVideoId(performance);
  if (!canPlay && !openUrl) return null;
  const downloadButton = driveVideoId ? <PerformanceVideoDownloadButton driveFileId={driveVideoId} /> : null;

  if (compact) {
    return (
      <Stack direction="row" spacing={0.5} sx={{
        alignItems: "center"
      }}>
        {canPlay ? (
          <Tooltip title={playProps.playDisabledReason ?? (playProps.isPlaying ? 'Pause' : 'Play')}>
            <span>
              <IconButton
                size="small"
                color="primary"
                disabled={playProps.playDisabled}
                aria-label={playProps.isPlaying ? 'Pause performance video' : 'Play performance video'}
                onClick={playProps.onPlay}
              >
                <PlayArrowIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </span>
          </Tooltip>
        ) : null}
        {openUrl ? (
          <Tooltip title={openLabel ?? 'Open video'}>
            <IconButton
              size="small"
              component="a"
              href={openUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={openLabel ?? 'Open performance video externally'}
            >
              <OpenInNewIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        ) : null}
        {downloadButton}
      </Stack>
    );
  }

  return (
    <Stack
      direction="row"
      sx={{
        flexWrap: "wrap",
        gap: 0.75
      }}>
      {canPlay ? (
        <Tooltip title={playProps.playDisabledReason ?? ''}>
          <span>
            <Button
              size="small"
              variant="contained"
              disabled={playProps.playDisabled}
              startIcon={<PlayArrowIcon sx={{ fontSize: 16 }} />}
              onClick={playProps.onPlay}
            >
              {playProps.isPlaying ? 'Pause' : 'Play'}
            </Button>
          </span>
        </Tooltip>
      ) : null}
      {openUrl ? (
        <Button
          size="small"
          variant="outlined"
          href={openUrl}
          target="_blank"
          rel="noreferrer"
          startIcon={<OpenInNewIcon sx={{ fontSize: 16 }} />}
        >
          Open
        </Button>
      ) : null}
      {downloadButton}
    </Stack>
  );
}
