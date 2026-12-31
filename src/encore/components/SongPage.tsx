import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import MusicNoteIcon from '@mui/icons-material/MusicNote';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from 'react';
import type { EncoreAppRoute } from '../routes/encoreAppHash';
import {
  encoreAppHref,
  encoreHashPathOnlyFragment,
  getEncoreHashScrollTargetId,
  navigateEncore,
} from '../routes/encoreAppHash';
import type { SpotifySearchTrack } from '../spotify/spotifyApi';
import type { EncorePerformance, EncoreSong } from '../types';
import {
  encoreNoAlbumArtIconSx,
  encoreNoAlbumArtSurfaceSx,
} from '../utils/encoreNoAlbumArtSurface';
import { useSongDraft } from '../hooks/useSongDraft';
import { useEncoreBlockingJobs } from '../context/EncoreBlockingJobContext';
import { useEncore, useEncoreSong } from '../context/EncoreContext';
import { encoreMaxWidthPage, encorePerformanceDropHintSx, encorePerformanceSectionDropSx } from '../theme/encoreUiTokens';
import {
  encorePagePaddingTop,
  encoreScreenPaddingX,
} from '../theme/encoreM3Layout';
import { SongJournalEditor } from './song/SongJournalEditor';
import {
  SongPageSongTopSection,
  type SongPageHeroBlocks,
  type SongPageTopHalfBlocks,
} from './song/SongPageSongTopSection';
import { SongPerformancesPanel } from './song/SongPerformancesPanel';
import { PerformanceEditorDialog } from './PerformanceEditorDialog';
import { PracticeExercisesSection } from './practice/PracticeExercisesSection';
import { SongMilestoneChecklist } from './SongMilestoneChecklist';
import { SpotifyBrandIcon } from './EncoreBrandIcon';
import { collectAllSongTags } from '../repertoire/songTags';
import { EncoreKeyChip } from '../ui/EncoreKeyChip';
import { ensureSongHasDerivedMediaLinks } from '../repertoire/songMediaLinks';
import { withPracticingToggle } from '../repertoire/practicingToggle';
import { InlineSongTagsCell } from '../ui/InlineSongTagsCell';
import { renderSpotifyTrackAutocompleteOption } from '../ui/renderSpotifyTrackAutocompleteOption';
import { SongMediaUploadIntentDialog } from './song/SongMediaUploadIntentDialog';
import { SongPageChrome } from './song/SongPageChrome';
import type { SongMediaUploadSlot } from './song/songMediaUploadSlot';
import {
  encoreSongPageCardPaddingSx,
  encoreSongPageCardPaperSx,
  newSong,
  trackLabel,
} from './song/songPageHelpers';
import { useSongPageMediaHub } from './song/useSongPageMediaHub';
import {
  dragPayloadRelevantToMediaHub,
  eligibleSlotsForDragDataTransfer,
  hasPotentialUrlPayload,
} from './song/encoreDragPayload';
import { getEncoreDropSurface, shouldEncoreMediaHubHighlightDrag } from './song/encoreDropSurface';
import { usePerformanceSectionDrop } from './song/usePerformanceSectionDrop';
import { applyMediaUrlToSongSlot, extractFirstUrlFromDataTransfer } from './song/songMediaUrlDrop';
import { setPrimaryPerformanceVideo } from '../utils/performanceVideoModel';
import { useLabsConfirm } from '../../shared/components/useLabsConfirm';

export function SongPage(props: {
  route: Extract<EncoreAppRoute, { kind: 'song' } | { kind: 'songNew' }>;
}): React.ReactElement {
  const { route } = props;
  const theme = useTheme();
  const {
    songs,
    saveSong,
    deleteSong,
    savePerformance,
    deletePerformance,
    performances,
    repertoireExtras,
    googleAccessToken,
    signInWithGoogle,
    spotifyLinked,
  } = useEncore();
  const { withBlockingJob } = useEncoreBlockingJobs();
  const clientId =
    (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined)?.trim() ??
    '';

  const isNew = route.kind === 'songNew';
  const [blankSong] = useState(newSong);
  const liveSong = useEncoreSong(route.kind === 'song' ? route.id : null);
  const storedSong = liveSong.status === 'ok' ? liveSong.song : null;
  const {
    draft,
    from: savedSong,
    setDraft,
    change: changeSong,
    save: saveDraft,
    discard: discardDraft,
  } = useSongDraft(isNew ? blankSong : storedSong, {
    saveSong,
    isNew,
    autosaveMs: 550,
    notesWait: true,
    prepare: ensureSongHasDerivedMediaLinks,
    onAdded: ({ id }) => navigateEncore({ kind: 'song', id }),
  });
  const [journalSaving, setJournalSaving] = useState(false);
  const [songMenuAnchor, setSongMenuAnchor] = useState<null | HTMLElement>(
    null
  );
  const [perfOpen, setPerfOpen] = useState(false);
  const [perfEditing, setPerfEditing] = useState<EncorePerformance | null>(
    null
  );
  /**
   * File handed to the performance editor by a drop on the Performances section. Set when the
   * user drags a video onto that card; cleared on dialog close so a subsequent "Add performance"
   * click opens the dialog with no pre-staged file.
   */
  const [pendingPerfDropFile, setPendingPerfDropFile] = useState<File | null>(null);
  const [perfAddVideoMode, setPerfAddVideoMode] = useState(false);
  const [perfVenueFilter, setPerfVenueFilter] = useState<string | null>(null);
  const [songPageFileDragActive, setSongPageFileDragActive] = useState(false);
  const [hoveredMediaSlot, setHoveredMediaSlot] = useState<SongMediaUploadSlot | null>(null);
  const [mediaDragEligibleSlots, setMediaDragEligibleSlots] = useState<Set<SongMediaUploadSlot> | null>(null);
  const [intentUploadFiles, setIntentUploadFiles] = useState<File[] | null>(null);
  const songFileDragDepthRef = useRef(0);

  const venueOptions = useMemo(() => {
    const s = new Set<string>();
    for (const v of repertoireExtras.venueCatalog) {
      const t = v.trim();
      if (t) s.add(t);
    }
    for (const p of performances) {
      const t = p.venueTag.trim();
      if (t) s.add(t);
    }
    return [...s];
  }, [repertoireExtras.venueCatalog, performances]);

  const songPerformances = useMemo(() => {
    if (!draft || isNew) return [];
    return performances
      .filter((p) => p.songId === draft.id)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [draft, isNew, performances]);

  const songPerformanceVenueBreakdown = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of songPerformances) {
      const v = p.venueTag.trim() || 'Venue';
      m.set(v, (m.get(v) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [songPerformances]);

  const filteredSongPerformances = useMemo(() => {
    if (!perfVenueFilter) return songPerformances;
    return songPerformances.filter((p) => (p.venueTag.trim() || 'Venue') === perfVenueFilter);
  }, [songPerformances, perfVenueFilter]);

  const encoreScrollRouteKey = route.kind === 'song' ? route.id : null;
  const encoreScrollConsumedHashRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    encoreScrollConsumedHashRef.current = null;
  }, [encoreScrollRouteKey]);

  useLayoutEffect(() => {
    if (route.kind !== 'song' || !draft) return;
    const scrollId = getEncoreHashScrollTargetId(window.location.hash);
    if (!scrollId) return;
    const fullHash = window.location.hash;
    if (encoreScrollConsumedHashRef.current === fullHash) return;
    encoreScrollConsumedHashRef.current = fullHash;
    const el = document.getElementById(scrollId);
    if (el) {
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      if (scrollId === 'encore-song-practice-heading' && el instanceof HTMLElement) {
        try {
          el.focus({ preventScroll: true });
        } catch {
          /* noop */
        }
      }
    }
    const canon = encoreHashPathOnlyFragment(fullHash);
    if (window.location.hash !== canon) {
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}${window.location.search}${canon}`,
      );
    }
  }, [route.kind, draft, encoreScrollRouteKey]);

  const mediaHub = useSongPageMediaHub({
    draft,
    setDraft,
    isNew,
    routeKind: route.kind,
    routeSongId: route.kind === 'song' ? route.id : null,
    songs,
    googleAccessToken,
    signInWithGoogle,
    spotifyLinked,
    driveUploadFolderOverrides: repertoireExtras.driveUploadFolderOverrides,
    applySongDraftChange: changeSong,
  });
  const { saveFilesToMediaSlot } = mediaHub;

  useEffect(() => {
    if (!draft) {
      songFileDragDepthRef.current = 0;
      setSongPageFileDragActive(false);
      setHoveredMediaSlot(null);
      setMediaDragEligibleSlots(null);
      return;
    }
    const onEnter = (e: DragEvent) => {
      if (perfOpen) return;
      if (!shouldEncoreMediaHubHighlightDrag()) return;
      if (!dragPayloadRelevantToMediaHub(e.dataTransfer)) return;
      e.preventDefault();
      songFileDragDepthRef.current += 1;
      setSongPageFileDragActive(true);
      setMediaDragEligibleSlots(
        eligibleSlotsForDragDataTransfer(e.dataTransfer, {
          performanceSurfaceActive: getEncoreDropSurface() === 'performance',
        }),
      );
    };
    const onLeave = (e: DragEvent) => {
      if (perfOpen) return;
      if (!shouldEncoreMediaHubHighlightDrag()) return;
      if (!dragPayloadRelevantToMediaHub(e.dataTransfer)) return;
      songFileDragDepthRef.current = Math.max(0, songFileDragDepthRef.current - 1);
      if (songFileDragDepthRef.current === 0) {
        setSongPageFileDragActive(false);
        setHoveredMediaSlot(null);
        setMediaDragEligibleSlots(null);
      }
    };
    const onEnd = () => {
      songFileDragDepthRef.current = 0;
      setSongPageFileDragActive(false);
      setHoveredMediaSlot(null);
      setMediaDragEligibleSlots(null);
    };
    /** OS→browser file drops often skip `dragend` on `document` and leave dragenter/leave counts unbalanced; always clear. */
    const onDrop = (e: DragEvent) => {
      if (!dragPayloadRelevantToMediaHub(e.dataTransfer)) return;
      onEnd();
    };
    const onDragOver = (e: DragEvent) => {
      if (perfOpen || !shouldEncoreMediaHubHighlightDrag()) return;
      if (dragPayloadRelevantToMediaHub(e.dataTransfer)) {
        e.preventDefault();
        e.dataTransfer!.dropEffect = 'copy';
      }
    };
    document.addEventListener('dragenter', onEnter);
    document.addEventListener('dragleave', onLeave);
    document.addEventListener('dragend', onEnd);
    document.addEventListener('drop', onDrop, true);
    document.addEventListener('dragover', onDragOver);
    return () => {
      document.removeEventListener('dragenter', onEnter);
      document.removeEventListener('dragleave', onLeave);
      document.removeEventListener('dragend', onEnd);
      document.removeEventListener('drop', onDrop, true);
      document.removeEventListener('dragover', onDragOver);
    };
  }, [draft, perfOpen]);

  const onMediaSlotDragOver = useCallback(
    (slot: SongMediaUploadSlot, e: ReactDragEvent<HTMLElement>) => {
      if (!dragPayloadRelevantToMediaHub(e.dataTransfer)) return;
      if (mediaDragEligibleSlots && !mediaDragEligibleSlots.has(slot)) return;
      e.preventDefault();
      e.stopPropagation();
      setHoveredMediaSlot(slot);
    },
    [mediaDragEligibleSlots],
  );

  const onMediaSlotDragEnter = useCallback(
    (slot: SongMediaUploadSlot, e: ReactDragEvent<HTMLElement>) => {
      if (!dragPayloadRelevantToMediaHub(e.dataTransfer)) return;
      if (mediaDragEligibleSlots && !mediaDragEligibleSlots.has(slot)) return;
      e.preventDefault();
      setHoveredMediaSlot(slot);
    },
    [mediaDragEligibleSlots],
  );

  const onMediaSlotDragLeave = useCallback((slot: SongMediaUploadSlot, e: ReactDragEvent<HTMLElement>) => {
    if (!dragPayloadRelevantToMediaHub(e.dataTransfer)) return;
    const related = e.relatedTarget as Node | null;
    if (related && (e.currentTarget as HTMLElement).contains(related)) return;
    setHoveredMediaSlot((h) => (h === slot ? null : h));
  }, []);

  const onMediaSlotDrop = useCallback(
    (slot: SongMediaUploadSlot, e: ReactDragEvent<HTMLElement>) => {
      if (mediaDragEligibleSlots && !mediaDragEligibleSlots.has(slot)) return;
      if (e.dataTransfer.types.includes('Files')) {
        const files = Array.from(e.dataTransfer.files ?? []);
        if (files.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        saveFilesToMediaSlot(slot, files);
        return;
      }
      if (hasPotentialUrlPayload(e.dataTransfer)) {
        const url = extractFirstUrlFromDataTransfer(e.dataTransfer);
        if (!url) return;
        e.preventDefault();
        e.stopPropagation();
        setDraft((d) => d && (applyMediaUrlToSongSlot(d, slot, url) ?? d));
      }
    },
    [mediaDragEligibleSlots, saveFilesToMediaSlot, setDraft],
  );

  const mediaHubFileDrop = useMemo(
    () => ({
      globalFileDragActive: songPageFileDragActive,
      hoveredSlot: hoveredMediaSlot,
      eligibleSlots: mediaDragEligibleSlots,
      onMediaSlotDragEnter,
      onMediaSlotDragLeave,
      onMediaSlotDragOver,
      onMediaSlotDrop,
    }),
    [
      songPageFileDragActive,
      hoveredMediaSlot,
      mediaDragEligibleSlots,
      onMediaSlotDragEnter,
      onMediaSlotDragLeave,
      onMediaSlotDragOver,
      onMediaSlotDrop,
    ],
  );

  const handleSongPageFileDrop = useCallback(
    (e: ReactDragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      if (perfOpen) return;
      const surface = getEncoreDropSurface();
      if (surface === 'performance' || surface === 'performance-modal') return;
      const fl = e.dataTransfer.files;
      if (!fl?.length) return;
      e.preventDefault();
      setIntentUploadFiles(Array.from(fl));
    },
    [perfOpen],
  );

  const openPerformanceEditor = useCallback(
    (opts: { performance?: EncorePerformance | null; file?: File | null; addVideo?: boolean }) => {
      setPerfEditing(opts.performance ?? null);
      setPerfAddVideoMode(Boolean(opts.addVideo));
      setPendingPerfDropFile(opts.file ?? null);
      setPerfOpen(true);
    },
    [],
  );

  const closePerformanceEditor = useCallback(() => {
    setPerfOpen(false);
    setPerfEditing(null);
    setPendingPerfDropFile(null);
    setPerfAddVideoMode(false);
  }, []);

  const setPerformancePrimaryVideo = useCallback(
    (performance: EncorePerformance, videoId: string) => {
      void savePerformance(performance, setPrimaryPerformanceVideo(performance, videoId));
    },
    [savePerformance],
  );

  const perfSectionDropEnabled = !isNew && Boolean(googleAccessToken) && !perfOpen;
  const {
    dragActive: perfSectionDragOver,
    sectionHandlers: perfSectionHandlers,
  } = usePerformanceSectionDrop({
    enabled: perfSectionDropEnabled,
    onDropVideo: (file) => {
      openPerformanceEditor({ file });
    },
  });

  const handleSaveJournal = async () => {
    setJournalSaving(true);
    try {
      await saveDraft();
    } finally {
      setJournalSaving(false);
    }
  };

  /** An exercise saves itself, so its song must be in the library first. */
  const changeExercises = useCallback(
    (mutate: (now: EncoreSong) => EncoreSong) => {
      if (!isNew) return changeSong(mutate);
      setDraft((d) => d && mutate(d));
      void saveDraft();
    },
    [isNew, changeSong, setDraft, saveDraft],
  );

  const { confirm: confirmDeleteSong, dialog: confirmDeleteSongDialog } = useLabsConfirm();
  const handleDelete = async () => {
    if (!draft || isNew) return;
    if (!(await confirmDeleteSong({ title: `Delete “${draft.title}” from your library?`, message: 'Its performances go too. You can undo this.' }))) return;
    await discardDraft();
    await deleteSong(draft.id);
    navigateEncore({ kind: 'library' });
  };

  const tagSuggestions = collectAllSongTags(songs);

  if (!isNew && liveSong.status === 'loading') {
    return (
      <Box
        sx={{ display: 'flex', justifyContent: 'center', py: 8 }}
        aria-busy="true"
        aria-label="Loading song"
      >
        <CircularProgress />
      </Box>
    );
  }

  if (!isNew && liveSong.status === 'missing') {
    return (
      <Container maxWidth="sm" sx={{ py: 6 }}>
        <Button
          startIcon={<ArrowBackIcon />}
          component="a"
          href={encoreAppHref({ kind: 'library' })}
          sx={{ mb: 2 }}
        >
          Back to library
        </Button>
        <Typography variant="h6" gutterBottom>
          Song not found
        </Typography>
        <Typography sx={{
          color: "text.secondary"
        }}>
          This id is not in your library. It may have been removed, or the link
          is wrong.
        </Typography>
      </Container>
    );
  }

  if (!draft) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  const songHeroBlocks: SongPageHeroBlocks = {
    albumArt: draft.albumArtUrl ? (
      <Box
        component="img"
        src={draft.albumArtUrl}
        alt=""
        sx={{
          width: { xs: 228, sm: 252, md: 280 },
          height: { xs: 228, sm: 252, md: 280 },
          objectFit: 'cover',
          borderRadius: 2,
          flexShrink: 0,
          display: 'block',
        }}
      />
    ) : (
      <Box
        sx={{
          ...encoreNoAlbumArtSurfaceSx(theme),
          width: { xs: 228, sm: 252, md: 280 },
          height: { xs: 228, sm: 252, md: 280 },
          borderRadius: 2,
          flexShrink: 0,
        }}
      >
        <MusicNoteIcon sx={{ ...encoreNoAlbumArtIconSx(theme), fontSize: 56 }} aria-hidden />
      </Box>
    ),
    titleField:
      isNew && spotifyLinked && clientId ? (
        <Autocomplete
          freeSolo
          size="small"
          options={mediaHub.spotifyOptions}
          loading={mediaHub.spotifyLoading}
          getOptionLabel={(o) => (typeof o === 'string' ? o : trackLabel(o))}
          isOptionEqualToValue={(a, b) =>
            typeof a !== 'string' && typeof b !== 'string' && a.id === b.id
          }
          value={null}
          inputValue={draft.title}
          onInputChange={(_, v, reason) => {
            if (reason === 'reset') return;
            setDraft((d) => (d ? { ...d, title: v } : d));
          }}
          onChange={(_, v) => {
            if (v && typeof v === 'object' && 'id' in v)
              mediaHub.applySpotifyDataSourceFromTrack(v as SpotifySearchTrack);
          }}
          filterOptions={(x) => x}
          renderOption={(props, t) => renderSpotifyTrackAutocompleteOption(props, t)}
          renderInput={(params) => (
            <TextField
              {...params}
              label="Title"
              required
              variant="outlined"
              size="small"
              helperText="Search Spotify, pick a match, or type a title. Paste a track link to import."
              onBlur={() => void mediaHub.resolveSpotifyDataSourcePaste(draft.title)}
              slotProps={{
                ...params.slotProps,

                input: {
                  ...params.slotProps.input,
                  startAdornment: (
                    <>
                      <SpotifyBrandIcon
                        sx={{
                          mr: 0.75,
                          opacity: 0.85,
                          fontSize: 18,
                          alignSelf: 'center',
                        }}
                      />
                      {params.slotProps.input.startAdornment}
                    </>
                  ),
                  endAdornment: (
                    <>
                      {mediaHub.spotifyLoading ? <CircularProgress color="inherit" size={16} /> : null}
                      {params.slotProps.input.endAdornment}
                    </>
                  ),
                }
              }}
            />
          )}
        />
      ) : (
        <TextField
          label="Title"
          value={draft.title}
          onChange={(e) => setDraft((d) => (d ? { ...d, title: e.target.value } : d))}
          fullWidth
          required
          size="small"
          variant="outlined"
        />
      ),
    artistField: (
      <TextField
        label="Artist"
        value={draft.artist}
        onChange={(e) => setDraft((d) => (d ? { ...d, artist: e.target.value } : d))}
        fullWidth
        size="small"
        variant="outlined"
      />
    ),
    tagsKeyPractice: (
      <Stack spacing={1.75} sx={{ width: 1 }}>
        <Box sx={{ minWidth: 0 }}>
          <InlineSongTagsCell
            tags={draft.tags ?? []}
            suggestions={tagSuggestions}
            onCommit={(next) =>
              setDraft((d) => (d ? { ...d, tags: next.length > 0 ? next : undefined } : d))
            }
          />
        </Box>
        <Stack
          direction="row"
          useFlexGap
          sx={{
            flexWrap: "wrap",
            alignItems: "center",
            gap: 1,
            width: 1,
            pt: 1.5,
            borderTop: 1,
            borderColor: 'divider'
          }}>
          {/*
            Single-border presentation: the chip itself carries the visible border. The previous
            wrapper Box added a second tinted-bg border around the chip which read as a heavy
            double frame for a single-value selector.
          */}
          <Typography
            component="span"
            variant="caption"
            sx={{
              fontWeight: 700,
              letterSpacing: '0.1em',
              color: 'text.secondary',
            }}
          >
            Key
          </Typography>
          <EncoreKeyChip
            value={draft.performanceKey}
            placeholder="Set key"
            clearable
            onChange={(next) =>
              setDraft((d) => (d ? { ...d, performanceKey: next.trim() || undefined } : d))
            }
          />
          <FormControlLabel
            sx={{ alignItems: 'center', m: 0, ml: { xs: 0, sm: 'auto' } }}
            control={
              <Switch
                checked={Boolean(draft.practicing)}
                onChange={(e) => {
                  // Route through `withPracticingToggle` so the tombstone flips correctly when
                  // the user turns Practicing off — the Spotify Learning Playlist sync reads
                  // that signal to avoid auto-re-adding the song on the next round-trip.
                  setDraft((d) => (d ? withPracticingToggle(d, e.target.checked) : d));
                }}
                slotProps={{
                  input: { 'aria-label': 'Currently practicing this song' }
                }}
              />
            }
            label={
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                Practicing
              </Typography>
            }
          />
        </Stack>
      </Stack>
    ),
  };
  const songTopHalfBlocks: SongPageTopHalfBlocks = {
    ...songHeroBlocks,
    catalogStrip: mediaHub.catalogStrip,
    spotifyAlerts: mediaHub.spotifyAlerts,
    resourceGroups: mediaHub.resourceGroups,
    searchWebFooter: mediaHub.searchWebFooter,
  };

  return (
    <Box
      sx={{
        alignSelf: 'stretch',
        flex: '1 1 auto',
        width: 1,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        boxSizing: 'border-box',
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={handleSongPageFileDrop}
    >
      <Box
        sx={{
          boxSizing: 'border-box',
          px: encoreScreenPaddingX,
          pt: encorePagePaddingTop,
          pb: { xs: 6, sm: 5 },
          ...encoreMaxWidthPage,
        }}
      >
        <SongPageChrome
          isNew={isNew}
          songMenuAnchor={songMenuAnchor}
          onSongMenuAnchorChange={setSongMenuAnchor}
          onRequestDelete={() => void handleDelete()}
          instrumental={Boolean(draft.instrumental)}
          onToggleInstrumental={() => setDraft((d) => (d ? { ...d, instrumental: !d.instrumental } : d))}
        />

        <Paper
          component="section"
          aria-label="Song details"
          elevation={0}
          sx={{ ...encoreSongPageCardPaperSx, mb: 2.5 }}
        >
          <Box sx={encoreSongPageCardPaddingSx}>
            <SongPageSongTopSection
              blocks={songTopHalfBlocks}
              mediaHubFileDrop={mediaHubFileDrop}
              practiceResourceDnD={mediaHub.practiceResourceDnD}
              stagedUploadPanel={mediaHub.stagedUploadPanel}
            />
          </Box>
        </Paper>

        {!isNew ? (
          <Paper
            component="section"
            elevation={0}
            aria-labelledby="encore-song-performances-heading"
            onDragEnter={perfSectionHandlers.onDragEnter}
            onDragOver={perfSectionHandlers.onDragOver}
            onDragLeave={perfSectionHandlers.onDragLeave}
            onDrop={perfSectionHandlers.onDrop}
            sx={(theme) => ({
              ...encoreSongPageCardPaperSx,
              mb: 2.5,
              position: 'relative',
              ...encorePerformanceSectionDropSx(theme, perfSectionDragOver),
              transition: theme.transitions.create(['border-color', 'box-shadow'], { duration: 150 }),
            })}
          >
            <Box sx={encoreSongPageCardPaddingSx}>
              <Typography
                id="encore-song-performances-heading"
                component="h2"
                variant="subtitle1"
                sx={{ fontWeight: 700, mb: 2 }}
              >
                Performances{songPerformances.length > 0 ? ` (${songPerformances.length})` : ''}
              </Typography>
              <SongPerformancesPanel
                performances={songPerformances}
                filteredPerformances={filteredSongPerformances}
                venueBreakdown={songPerformanceVenueBreakdown}
                venueFilter={perfVenueFilter}
                songTitle={draft.title}
                googleAccessToken={googleAccessToken}
                onSelectVenueFilter={setPerfVenueFilter}
                onAddPerformance={() => openPerformanceEditor({})}
                onEditPerformance={(p) => openPerformanceEditor({ performance: p })}
                onAddVideoToPerformance={(p, file) =>
                  openPerformanceEditor({ performance: p, file, addVideo: true })
                }
                onSetPrimaryVideo={setPerformancePrimaryVideo}
              />
            </Box>
            {perfSectionDragOver ? (
              <Box
                aria-hidden
                sx={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                  borderRadius: 'inherit',
                  zIndex: 1,
                }}
              >
                <Typography variant="caption" sx={(theme) => encorePerformanceDropHintSx(theme)}>
                  Drop to log a new performance
                </Typography>
              </Box>
            ) : null}
          </Paper>
        ) : null}

        <Paper
          component="section"
          elevation={0}
          aria-labelledby={!isNew ? 'encore-song-practice-heading' : undefined}
          aria-label={isNew ? 'Practice' : undefined}
          sx={encoreSongPageCardPaperSx}
        >
          <Box sx={encoreSongPageCardPaddingSx}>
            <Stack spacing={3}>
              {!isNew ? (
                <Typography
                  id="encore-song-practice-heading"
                  component="h2"
                  variant="subtitle1"
                  tabIndex={-1}
                  sx={{ fontWeight: 700, scrollMarginTop: { xs: 72, sm: 80 } }}
                >
                  Practice
                </Typography>
              ) : null}
              <PracticeExercisesSection
                song={draft}
                onChangeSong={changeExercises}
                saveSong={saveSong}
                googleAccessToken={googleAccessToken}
                signInWithGoogle={signInWithGoogle}
                withBlockingJob={withBlockingJob}
              />
              <SongMilestoneChecklist
                song={draft}
                milestoneTemplate={repertoireExtras.milestoneTemplate}
                onChange={changeSong}
              />

              <SongJournalEditor
                journalLocal={draft.journalMarkdown}
                committedJournal={savedSong?.journalMarkdown ?? ''}
                saving={journalSaving}
                onChangeLocal={(journalMarkdown) => setDraft((d) => d && { ...d, journalMarkdown })}
                onSave={() => void handleSaveJournal()}
              />

              {isNew ? (
                <Typography variant="body2" sx={{
                  color: "text.secondary"
                }}>
                  Save this song (add a title; it saves automatically) to log
                  performances.
                </Typography>
              ) : null}
            </Stack>
          </Box>
        </Paper>
      </Box>
      {!isNew && (
        <PerformanceEditorDialog
          open={perfOpen}
          performance={perfEditing}
          songId={draft.id}
          googleAccessToken={googleAccessToken}
          venueOptions={venueOptions}
          initialLocalVideoFile={pendingPerfDropFile}
          addVideoMode={perfAddVideoMode}
          onClose={closePerformanceEditor}
          onSave={async (p: EncorePerformance) => {
            await savePerformance(perfEditing, p);
          }}
          onDelete={
            perfEditing
              ? async (id) => {
                  await deletePerformance(id);
                }
              : undefined
          }
        />
      )}
      <SongMediaUploadIntentDialog
        open={intentUploadFiles !== null}
        files={intentUploadFiles ?? []}
        onClose={() => setIntentUploadFiles(null)}
        onChoose={(slot) => {
          const files = intentUploadFiles;
          setIntentUploadFiles(null);
          if (files && files.length > 0) saveFilesToMediaSlot(slot, files);
        }}
      />
      {confirmDeleteSongDialog}
    </Box>
  );
}
