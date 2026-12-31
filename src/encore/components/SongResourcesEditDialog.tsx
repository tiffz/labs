import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useEncore } from '../context/EncoreContext';
import { useSongDraft } from '../hooks/useSongDraft';
import { ensureSongHasDerivedMediaLinks } from '../repertoire/songMediaLinks';
import {
  encoreDialogActionsSx,
  encoreDialogContentSx,
  encoreDialogTitleSx,
} from '../theme/encoreUiTokens';
import type { EncoreSong } from '../types';
import { PracticeResourcesPanel } from './song/PracticeResourcesPanel';
import { PracticeResourcesPanelWithDnD } from './song/PracticeResourcesPanelWithDnD';
import { useSongPageMediaHub } from './song/useSongPageMediaHub';

export type SongResourcesEditSection =
  | 'refs'
  | 'backing'
  | 'spotify'
  | 'charts'
  | 'takes'
  | 'misc'
  | 'all';

const SECTION_SCROLL: Record<SongResourcesEditSection, string | null> = {
  all: null,
  refs: 'encore-media-hub-listen',
  backing: 'encore-media-hub-play',
  spotify: 'encore-media-hub-spotify',
  charts: 'encore-media-hub-charts',
  takes: 'encore-media-hub-takes',
  misc: 'encore-media-hub-misc',
};

export function SongResourcesEditDialog(props: {
  open: boolean;
  song: EncoreSong | null;
  initialSection?: SongResourcesEditSection;
  onClose: () => void;
}): ReactElement {
  const { open, song, initialSection = 'all', onClose } = props;
  const { songs, repertoireExtras, googleAccessToken, signInWithGoogle, spotifyLinked, saveSong } = useEncore();
  const [saving, setSaving] = useState(false);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const latest = song && (songs.find((s) => s.id === song.id) ?? song);
  const { draft, setDraft, change, save } = useSongDraft(open ? latest : null, {
    saveSong,
    prepare: ensureSongHasDerivedMediaLinks,
  });

  const mediaHub = useSongPageMediaHub({
    draft,
    setDraft,
    isNew: false,
    routeKind: 'song',
    routeSongId: song?.id ?? null,
    songs,
    googleAccessToken,
    signInWithGoogle,
    spotifyLinked,
    driveUploadFolderOverrides: repertoireExtras.driveUploadFolderOverrides,
    applySongDraftChange: change,
  });

  useEffect(() => {
    if (!open || initialSection === 'all') return;
    const id = SECTION_SCROLL[initialSection];
    if (!id) return;
    const t = window.setTimeout(() => {
      contentRef.current?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 50);
    return () => clearTimeout(t);
  }, [open, initialSection, draft?.id]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await save();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const title = draft?.title?.trim() || song?.title?.trim() || 'Song';

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md" scroll="paper">
      <DialogTitle sx={encoreDialogTitleSx}>Edit song media: {title}</DialogTitle>
      <DialogContent ref={contentRef} sx={{ ...encoreDialogContentSx, pt: 1 }}>
        {draft ? (
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            {mediaHub.spotifyAlerts}
            <Box id="encore-media-hub-spotify">{mediaHub.catalogStrip}</Box>
            {mediaHub.practiceResourceDnD ? (
              <PracticeResourcesPanelWithDnD
                groups={mediaHub.resourceGroups}
                practiceResourceDnD={mediaHub.practiceResourceDnD}
              />
            ) : (
              <PracticeResourcesPanel groups={mediaHub.resourceGroups} />
            )}
            {mediaHub.stagedUploadPanel}
            {mediaHub.searchWebFooter}
          </Stack>
        ) : null}
      </DialogContent>
      <DialogActions sx={encoreDialogActionsSx}>
        <Button onClick={onClose} color="inherit" disabled={saving}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void handleSave()} disabled={saving || !draft}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}
