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
import { useDelayedSave } from '../../shared/hooks/useDelayedSave';
import { useLabsUndo } from '../../shared/undo/LabsUndoContext';
import { useEncoreSongDraftUndo } from '../hooks/useEncoreSongDraftUndo';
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
import { songWithSyncedLegacyDriveIds } from '../utils/songAttachments';
import { applyTemplateProgressToSong } from '../repertoire/repertoireMilestones';
import { collectAllSongTags, normalizeSongTags } from '../repertoire/songTags';
import { EncoreKeyChip } from '../ui/EncoreKeyChip';
import { ensureSongHasDerivedMediaLinks } from '../repertoire/songMediaLinks';
import { withPracticingToggle } from '../repertoire/practicingToggle';
import { InlineSongTagsCell } from '../ui/InlineSongTagsCell';
import { renderSpotifyTrackAutocompleteOption } from '../ui/renderSpotifyTrackAutocompleteOption';
import { SongMediaUploadIntentDialog } from './song/SongMediaUploadIntentDialog';
import { EncoreSaveFailedNotice } from './EncoreSaveFailedNotice';
import { SongPageChrome } from './song/SongPageChrome';
import type { SongMediaUploadSlot } from './song/songMediaUploadSlot';
import {
  encoreSongPageCardPaddingSx,
  encoreSongPageCardPaperSx,
  newSong,
  songAutosaveDirty,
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

/** One key: the page mounts afresh for each song. */
const SAVE_KEY = 'song';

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
  const { push: pushUndo, clear: clearUndoStack } = useLabsUndo();
  const clientId =
    (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined)?.trim() ??
    '';

  const [loadState, setLoadState] = useState<'pending' | 'ok' | 'missing'>(
    () => (route.kind === 'songNew' ? 'ok' : 'pending')
  );
  const [draft, setDraft] = useState<EncoreSong | null>(() =>
    route.kind === 'songNew' ? newSong() : null
  );
  const [committedJournal, setCommittedJournal] = useState('');
  const [journalLocal, setJournalLocal] = useState('');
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

  /** Most-recently autosaved song, used by `songAutosaveDirty` to decide whether to schedule a write. */
  const lastAutosavedSongRef = useRef<EncoreSong | null>(null);
  /**
   * Snapshot of the song *as it was when SongPage first opened it* (or null for new songs).
   * Used to push a single combined undo entry on navigate-away rather than one per
   * autosave debounce tick.
   */
  const originalSongRef = useRef<EncoreSong | null>(null);
  /** Latest version successfully autosaved (silentUndo: true). Used as the redo target on commit. */
  const latestSavedRef = useRef<EncoreSong | null>(null);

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

  const isNew = route.kind === 'songNew';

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

  const milestoneSong = useMemo(
    () => (draft ? { ...draft, journalMarkdown: committedJournal } : null),
    [draft, committedJournal]
  );

  /**
   * Per-song selector via Dexie live query: SongPage rehydrates only when the *current* song
   * changes upstream — unrelated saves elsewhere (other songs, performances, extras) no longer
   * trigger SongPage's hydration effect, which used to throw away `draft`/`journalLocal` and
   * reset the editor focus.
   */
  const routeSongId = route.kind === 'song' ? route.id : null;
  const liveSongState = useEncoreSong(routeSongId);
  const hydratedSongIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (route.kind === 'songNew') {
      if (hydratedSongIdRef.current === '__new__') return;
      hydratedSongIdRef.current = '__new__';
      const s = newSong();
      setDraft(s);
      setCommittedJournal('');
      setJournalLocal('');
      setPerfVenueFilter(null);
      lastAutosavedSongRef.current = s;
      // New song: no "before" state; commit-time undo will simply delete the song.
      originalSongRef.current = null;
      latestSavedRef.current = null;
      setLoadState('ok');
      return;
    }
    if (liveSongState.status === 'loading') {
      setLoadState('pending');
      return;
    }
    if (liveSongState.status === 'missing') {
      hydratedSongIdRef.current = null;
      setDraft(null);
      setLoadState('missing');
      return;
    }
    const liveSong = liveSongState.song;
    // Re-bind editor state when the route id changes; subsequent live updates to the same row
    // do not reset draft/journal (autosave is already keeping local state in sync).
    if (hydratedSongIdRef.current === liveSong.id) return;
    hydratedSongIdRef.current = liveSong.id;
    const hydrated = ensureSongHasDerivedMediaLinks({ ...liveSong });
    setDraft(hydrated);
    setCommittedJournal(liveSong.journalMarkdown);
    setJournalLocal(liveSong.journalMarkdown);
    setPerfVenueFilter(null);
    lastAutosavedSongRef.current = liveSong;
    originalSongRef.current = { ...liveSong };
    latestSavedRef.current = { ...liveSong };
    setLoadState('ok');
  }, [route.kind, liveSongState]);

  // Before the commit-time undo effect below: on leaving, the waiting save must run first.
  const { saves, failed: saveFailed } = useDelayedSave(550);

  const persistSongNow = useCallback(
    async (raw: EncoreSong) => {
      const now = new Date().toISOString();
      const withMilestones = applyTemplateProgressToSong(
        raw,
        repertoireExtras.milestoneTemplate
      );
      const cleanedTags = normalizeSongTags(withMilestones.tags);
      const normalized = songWithSyncedLegacyDriveIds({
        ...withMilestones,
        title: withMilestones.title.trim() || 'Untitled',
        artist: withMilestones.artist.trim() || 'Unknown artist',
        tags: cleanedTags.length > 0 ? cleanedTags : undefined,
        updatedAt: now,
        createdAt: withMilestones.createdAt || now,
      });
      // Autosave path: skip per-tick undo entries; the page commits one combined
      // entry on navigate-away (see commit-time effect below).
      // Set before the write: on leaving, the undo entry is built before the write ends.
      latestSavedRef.current = { ...normalized };
      await saveSong(normalized, { silentUndo: true });
      if (isNew && saves.isMounted()) {
        navigateEncore({ kind: 'song', id: normalized.id });
      }
      lastAutosavedSongRef.current = normalized;
    },
    [isNew, repertoireExtras.milestoneTemplate, saveSong, saves]
  );

  const persistPracticeExerciseSong = useCallback(
    (next: EncoreSong) => {
      setDraft(next);
      void persistSongNow(next);
    },
    [persistSongNow],
  );

  const encoreScrollRouteKey = route.kind === 'song' ? route.id : null;
  const encoreScrollConsumedHashRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    encoreScrollConsumedHashRef.current = null;
  }, [encoreScrollRouteKey]);

  useLayoutEffect(() => {
    if (route.kind !== 'song' || loadState !== 'ok' || !draft) return;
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
  }, [route.kind, loadState, draft, encoreScrollRouteKey]);

  useEffect(() => {
    const payload = draft && loadState === 'ok' ? { ...draft, journalMarkdown: committedJournal } : null;
    if (
      payload &&
      (!isNew || payload.title.trim()) &&
      songAutosaveDirty(lastAutosavedSongRef.current, payload)
    ) {
      saves.schedule(SAVE_KEY, () => persistSongNow(payload));
    } else {
      saves.cancel(SAVE_KEY);
    }
  }, [draft, committedJournal, loadState, isNew, persistSongNow, saves]);

  /**
   * Commit-time undo: when the user navigates away (route change or unmount),
   * push *one* combined undo entry covering the entire editing session so the
   * autosave debounce stream collapses to a single ⌘Z step. See PR 4 of the
   * Encore quality sweep.
   */
  const songRouteKey = route.kind === 'song' ? route.id : 'new';
  useEffect(() => {
    void songRouteKey;
    return () => {
      const original = originalSongRef.current;
      const latest = latestSavedRef.current;
      if (!latest) return;
      if (!songAutosaveDirty(original, latest)) return;
      const id = latest.id;
      pushUndo({
        undo: async () => {
          if (original) {
            await saveSong({ ...original }, { silentUndo: true });
          } else {
            await deleteSong(id);
          }
        },
        redo: async () => {
          await saveSong({ ...latest }, { silentUndo: true });
        },
      });
    };
  }, [songRouteKey, pushUndo, saveSong, deleteSong]);

  const { applySongDraftChange } = useEncoreSongDraftUndo({
    draft,
    setDraft,
    persist: persistSongNow,
  });

  const prevRouteSongIdRef = useRef<string | null>(null);
  const activeRouteSongId = route.kind === 'song' ? route.id : null;
  useEffect(() => {
    const prev = prevRouteSongIdRef.current;
    prevRouteSongIdRef.current = activeRouteSongId;
    if (prev && activeRouteSongId && prev !== activeRouteSongId) {
      clearUndoStack();
    }
  }, [activeRouteSongId, clearUndoStack]);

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
    persistAfterMetadataRefresh: persistSongNow,
    applySongDraftChange,
  });
  const { saveFilesToMediaSlot } = mediaHub;

  useEffect(() => {
    if (!draft || loadState !== 'ok') {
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
  }, [draft, loadState, perfOpen]);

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
        setDraft((d) => {
          if (!d) return d;
          const next = applyMediaUrlToSongSlot(d, slot, url);
          if (!next) return d;
          void persistSongNow(next);
          return next;
        });
      }
    },
    [mediaDragEligibleSlots, saveFilesToMediaSlot, persistSongNow],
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
      void savePerformance(setPrimaryPerformanceVideo(performance, videoId));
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
    if (!draft) return;
    setJournalSaving(true);
    try {
      const next = {
        ...draft,
        journalMarkdown: journalLocal,
        updatedAt: new Date().toISOString(),
      };
      setCommittedJournal(journalLocal);
      await persistSongNow(next);
      setDraft(next);
    } finally {
      setJournalSaving(false);
    }
  };

  const { confirm: confirmDeleteSong, dialog: confirmDeleteSongDialog } = useLabsConfirm();
  const handleDelete = async () => {
    if (!draft || isNew) return;
    if (!(await confirmDeleteSong({ title: `Delete “${draft.title}” from your library?`, message: 'This cannot be undone.' }))) return;
    saves.cancel(SAVE_KEY);
    await deleteSong(draft.id);
    navigateEncore({ kind: 'library' });
  };

  const tagSuggestions = collectAllSongTags(songs);

  if (loadState === 'pending') {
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

  if (route.kind === 'song' && loadState === 'missing') {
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

  if (!draft || !milestoneSong) {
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
          instrumental={Boolean(draft?.instrumental)}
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
                onPersistSong={persistPracticeExerciseSong}
                googleAccessToken={googleAccessToken}
                signInWithGoogle={signInWithGoogle}
                withBlockingJob={withBlockingJob}
              />
              <SongMilestoneChecklist
                song={milestoneSong}
                milestoneTemplate={repertoireExtras.milestoneTemplate}
                onChange={setDraft}
              />

              <SongJournalEditor
                journalLocal={journalLocal}
                committedJournal={committedJournal}
                saving={journalSaving}
                onChangeLocal={setJournalLocal}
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
            await savePerformance(p);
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
      <EncoreSaveFailedNotice open={saveFailed} />
    </Box>
  );
}
