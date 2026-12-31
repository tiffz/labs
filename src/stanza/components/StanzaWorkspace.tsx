/**
 * StanzaWorkspace — top-level Stanza shell.
 *
 * Owns the library / viewer split, orchestrates the playback engine (YouTube IFrame
 * controller, local `<audio>` / `<video>` elements, Web Audio stem mixer, transpose
 * pipeline), routes URL deep-links (`?v=` for YouTube, `?df=` for Drive, `?f=` for local uploads), and wires
 * the section/marker timeline + metronome rail + pitch shift UI into a single shape.
 *
 * Why one big file (for now):
 *   - The transport / loop / timeline / mix surfaces share mutable refs (`timeRef`,
 *     `playingRef`, stem element map) that would become awkward to thread through
 *     extracted components without first growing test coverage on this component.
 *   - The decomposition pattern in `docs/COMPONENT_DECOMPOSITION_PATTERN.md`
 *     applies: split helpers first, then leaves, then hooks. Recommended next splits
 *     are documented in this file's audit (see chat history) and should land in
 *     dedicated PRs once unit tests exist for the marker / metronome flows.
 *
 * Anything visually independent that can move out cleanly already has (e.g.
 * `StanzaLibraryGrid`, `StanzaTimeline`, `StanzaSectionMetronomeRail`,
 * `StanzaMetronomeStrip`, `StanzaPracticeMixSection`, `StanzaLandingHero`,
 * `StanzaViewerHeaderBar`, `StanzaLibraryFooterPanel`, `StanzaLocalMainMedia`,
 * `StanzaWorkspaceDialogs`). Further splits follow
 * `docs/COMPONENT_DECOMPOSITION_PATTERN.md` — helpers and leaves live under
 * `components/stanzaWorkspace/`. Remaining bulk is transport/mix/deep-link logic;
 * next tranche extracts self-contained hooks (drive deep-link, transpose pipeline).
 */

import { describeStanzaSaveError } from '../utils/describeStanzaSaveError';
import { clampStanzaPlaybackRate } from '../utils/stanzaPlaybackRateLimits';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import Link from '@mui/material/Link';
import { useLabsUndo } from '../../shared/undo/LabsUndoContext';
import {
  stanzaDb,
  type StanzaMarker,
  type StanzaMetronomeTimingScope,
  type StanzaSong,
  type StanzaStemTrack,
} from '../db/stanzaDb';
import {
  buildLocalAudioStanzaSong,
  buildLocalPracticeAudioPatch,
  isLocalMediaFileForStanza,
  isStanzaBlobLikeVideo,
  stanzaSongTitleFromFileName,
} from '../db/stanzaLocalAudioImport';
import { getStanzaLocalMainMediaElement } from '../utils/stanzaLocalMainMediaElement';
import { resolveStanzaAccompanimentLoopEnd } from '../utils/stanzaTransportLoop';
import { runStanzaLibraryDedupeMigrationOnce } from '../db/stanzaConsolidateLocalLibrary';
import { useStanzaFileDrop } from '../hooks/useStanzaFileDrop';
import { useStanzaUploadStaging } from '../hooks/useStanzaUploadStaging';
import {
  canResolveYoutubePaste,
  resolveYoutubePaste,
} from '../utils/youtubePasteImport';
import {
  areContiguousSegmentIndices,
  deletableBoundaryMarkerAtTime,
  deriveSegments,
  ensureMarkerIds,
  findSegmentIndexAtTime,
  sanitizeStanzaMarkers,
  STANZA_TIME_EPS,
} from '../utils/segments';
import {
  stanzaSegmentLayoutDuration,
  stanzaMediaDurationForMarkerTrim,
} from '../utils/stanzaSegmentLayoutDuration';
import { pickRandomSectionIndex } from '../utils/pickRandomSectionIndex';
import {
  applySectionSelectionExtend,
  computeLoopHull,
  effectiveBpmForSelectedSpan,
  suggestMusicalLoopPadSec,
  type StanzaPlaybackLoopMode,
  type StanzaSectionSelectionExtend,
} from '../utils/stanzaPlaybackLoop';
import { resolveStanzaTimelineTransport } from '../utils/stanzaPlayheadDisplayTime';
import {
  resolveStanzaSkipTarget,
  type StanzaPlaybackFocus,
} from '../utils/stanzaPlaybackFocus';
import {
  snapSegmentBoundaryMarkersToBeats,
  commitSelectionSpanToHullBoundaryMarkers,
} from '../utils/stanzaBeatGrid';
import {
  canPlaceMarkerAtTime,
  markerTimesEqual,
} from '../utils/stanzaMarkerSpacing';
import type { StanzaMarkersChangeContext } from './StanzaTimeline';
import { useStanzaLocalDecodedDuration } from '../hooks/useStanzaLocalDecodedDuration';
import { useStanzaLocalPlaybackObjectUrls } from '../hooks/useStanzaLocalPlaybackObjectUrls';
import {
  stanzaPrimaryLocalBlobKey,
  stanzaStemBlobIdentityKeySorted,
  stanzaStemUrlKeyFromSong,
} from '../utils/stanzaPlaybackBlobUrlKeys';
import {
  readBestKnownMediaDurationSec,
  resolveStickyTransportDurationSec,
} from '../utils/stanzaMediaDuration';
import {
  primaryPlaybackMuted,
  stanzaSanitizeLinearBusGain,
  stemPlaybackMuted,
} from '../utils/stanzaPlaybackMute';
import {
  pruneStanzaSkippedBySegmentId,
  stanzaSkippedMapsEqual,
} from '../utils/stanzaSkippedMapPrune';
import { migrateStanzaSongSegmentKeysIfNeeded } from '../utils/stanzaSegmentMigration';
import { resolveStanzaRailCalibrationIndex } from '../utils/stanzaRailCalibrationTarget';
import {
  resolveStanzaMetronomeGridSync,
  STANZA_SONG_METRONOME_LIVE_ID,
} from '../utils/stanzaMetronomeResolution';
import {
  buildStanzaSegmentCalibration,
  calibrationEffectiveAnchorMediaTime,
  roundStanzaBpm,
  inheritedFirstBeatOffsetSecFromSongCalibration,
} from '../utils/stanzaMetronome';
import {
  resolveStanzaDrumInheritanceMode,
  stanzaDrumPatternsDiffer,
  stanzaEffectiveDrumPatternForSection,
  stanzaSectionHasCustomDrumPattern,
  stanzaSongDrumPattern,
} from '../utils/stanzaScopePractice';
import {
  probeFileAudioDurationSeconds,
  STANZA_STEM_DURATION_MATCH_EPS_SEC,
} from '../utils/probeFileAudioDuration';
import { backfillStanzaVideoThumbnailIfNeeded } from '../utils/stanzaVideoThumbnail';
import { fetchYoutubeOEmbedTitle } from '../utils/stanzaYoutubeMeta';
import {
  addStanzaDriveTombstone,
  clearStanzaDriveTombstone,
} from '../drive/stanzaDriveTombstones';
import {
  addStanzaYoutubeTombstone,
  clearStanzaYoutubeTombstone,
} from '../drive/stanzaYoutubeTombstones';
import {
  findStanzaSongByMediaFingerprint,
  resolveStanzaPlaybackUrlParamsForSong,
} from '../import/beatLibraryImport';
import {
  pushStanzaPlaybackUrlSearchParams,
  replaceStanzaPlaybackUrlSearchParams,
  STANZA_DRIVE_FILE_QUERY,
} from '../utils/stanzaDriveUrlParams';
import { stripStanzaYoutubeSearchParamPreservingDrive } from '../utils/stanzaUrlYoutube';
import StanzaYouTubePlayer, {
  type StanzaYouTubeController,
} from './StanzaYouTubePlayer';
import { StanzaViewerErrorBoundary } from './StanzaViewerErrorBoundary';
import StanzaTimeline from './StanzaTimeline';
import StanzaMetronomeStrip from './StanzaMetronomeStrip';
import StanzaSectionMetronomeRail from './StanzaSectionMetronomeRail';
import Button from '@mui/material/Button';
import { normalizeBeatOneAnchor } from '../utils/stanzaBeatLane';
import StanzaBeatLane from './StanzaBeatLane';
import StanzaListenPanel, {
  type StanzaListenResult,
} from '../listen/StanzaListenPanel';
import {
  onsetsFromSongStart,
  type StanzaHeardOnsets,
} from '../listen/stanzaListenBeats';
import { canListenToTab } from '../listen/stanzaTabListen';
import StanzaBeatCheck from '../listen/StanzaBeatCheck';
import {
  applyBeatFix,
  nearestBeat,
  type StanzaBeatFix,
  type StanzaBeatGrid,
} from '../listen/stanzaBeatFixes';
import { noteBeatAnswer, noteListen } from '../listen/stanzaListenLog';
import '../listen/stanza-listen.css';
import { stanzaTransportHotkeyFor } from '../utils/stanzaTransportHotkeys';
import {
  fillYoutubePlaceholderTitle,
  updateStanzaSongRow,
} from '../db/updateStanzaSongRow';
import {
  applyStanzaSongPatch,
  notePendingStanzaEdit,
  takeDroppedStanzaEdits,
  type StanzaSongPatch,
} from '../db/stanzaPendingEdits';
import { StanzaDelayedSave } from '../utils/stanzaDelayedSave';
import { stanzaSongRestoredByUndo } from '../utils/stanzaSongUndoRestore';
import { useStanzaOnsetEnvelope } from '../hooks/useStanzaOnsetEnvelope';
import StanzaScopeInheritanceControl from './stanzaWorkspace/StanzaScopeInheritanceControl';
import StanzaRailInheritanceHint from './stanzaWorkspace/StanzaRailInheritanceHint';
import { StanzaViewerLayout } from './StanzaViewerLayout';
import {
  primeStanzaMetronomeAudio,
  useStanzaMetronomeSync,
} from '../hooks/useStanzaMetronomeSync';
import { useMetronomePreferences } from '../../shared/audio/platform/metronome';
import { useStanzaMetronomePersistence } from '../hooks/useStanzaMetronomePersistence';
import { createMediaTimelineDrumScheduler } from '../../shared/audio/platform/hooks/useMediaTimelineDrumScheduler';
import StanzaLiveDrums from './stanzaWorkspace/StanzaLiveDrums';
import LabsFeedbackToast from '../../shared/components/LabsFeedbackToast';
import { useLabsConfirm } from '../../shared/components/useLabsConfirm';
import type { MusicKey } from '../../shared/music/musicInputConstants';
import {
  transposeSongKey,
  formatSongKeyButtonLabel,
  formatSongKeyDisplay,
} from '../../shared/music/songKeyFormat';
import { useStanzaLocalStemMixer } from '../hooks/useStanzaLocalStemMixer';
import { useStanzaSongKeyDetection } from '../hooks/useStanzaSongAnalysis';
import { StanzaLocalTransposeMirror } from '../audio/stanzaLocalTransposeMirror';
import { StanzaLocalTransposeStemBus } from '../audio/stanzaLocalTransposeStemBus';
import { preloadStretchLibrary } from '../../shared/audio/stretchNode';
import { decodeStanzaLocalBlobForPlayback } from '../audio/decodeStanzaLocalBlob';
import { getStanzaLocalMainDecodedBuffer } from '../audio/stanzaLocalMainDecodeCache';
import { readInitialStanzaViewerIntent } from '../utils/readInitialStanzaViewerIntent';
import { useStanzaTransportLoop } from '../hooks/useStanzaTransportLoop';
import type { UseStanzaTransportLoopRefs } from '../hooks/useStanzaTransportLoop';
import { useStanzaUnifiedTransport } from '../hooks/useStanzaUnifiedTransport';
import {
  resolveStanzaLocalAudiblePath,
  stanzaLocalElementMixForPath,
} from '../utils/stanzaLocalAudiblePath';
import { resolvePracticeSourceSwitchSeek } from '../utils/stanzaPracticeSourceSwitch';
import { useStanzaPlaybackWakeLock } from '../hooks/useStanzaPlaybackWakeLock';
import { showStanzaYoutubePlayback } from '../utils/stanzaPlaybackStateMerge';
import { labsPlaybackSafeCall } from '../../shared/utils/labsPlaybackSafeCall';
import { applyStanzaYoutubeControllerMix } from '../utils/stanzaYoutubeMixVolume';
import { useBeatLibraryMigration } from '../hooks/useBeatLibraryMigration';
import { backfillStanzaMarkerIds } from '../db/stanzaMarkerIdBackfill';
import { useStanzaDriveDeepLink } from '../hooks/useStanzaDriveDeepLink';
import StanzaSuggestSectionsDialog from './StanzaSuggestSectionsDialog';
import {
  resolveStanzaPracticeSource,
  songHasDualPracticeSources,
  type StanzaPracticeSource,
} from '../utils/stanzaPracticeSource';
import { stanzaSongAfterRemovingUploadedPracticeAudio } from '../utils/stanzaRemoveUploadedPracticeAudio';
import StanzaYoutubeLocalFeaturesNotice from './StanzaYoutubeLocalFeaturesNotice';
import StanzaDriveDeepLinkAlerts from './stanzaWorkspace/StanzaDriveDeepLinkAlerts';
import StanzaFileDropOverlay from './stanzaWorkspace/StanzaFileDropOverlay';
import StanzaHiddenStemAudios from './stanzaWorkspace/StanzaHiddenStemAudios';
import StanzaLandingHero from './stanzaWorkspace/StanzaLandingHero';
import StanzaLibraryFooterPanel from './stanzaWorkspace/StanzaLibraryFooterPanel';
import StanzaLocalMainMedia from './stanzaWorkspace/StanzaLocalMainMedia';
import StanzaPracticeMixSection from './stanzaWorkspace/StanzaPracticeMixSection';
import StanzaPracticePitchSection from './stanzaWorkspace/StanzaPracticePitchSection';
import StanzaViewerHeaderBar from './stanzaWorkspace/StanzaViewerHeaderBar';
import StanzaWorkspaceDialogs, {
  type StanzaStemDropConfirm,
} from './stanzaWorkspace/StanzaWorkspaceDialogs';
import {
  STANZA_DRUMS_DEFAULT_BPM,
  STANZA_DRUMS_DEFAULT_PATTERN,
  STANZA_DRUMS_DEFAULT_TIME_SIGNATURE,
  STANZA_DRUMS_NOTATION_HEIGHT,
  STANZA_DRUMS_NOTATION_STYLE,
  STANZA_DRUMS_NOTATION_WIDTH,
  STANZA_DRUM_PANEL_UX,
} from './stanzaWorkspace/stanzaPracticeRailConstants';
import {
  describeYoutubePlayerError,
  reorderStemsById,
} from './stanzaWorkspace/stanzaWorkspaceHelpers';

const STANZA_EMPTY_STEMS: StanzaStemTrack[] = [];
/**
 * Longest a Play waits for the click and drum samples before starting without them. Kept under a
 * second: the wait runs after the click handler returns, and some browsers only honour the click
 * for media and audio contexts for about that long.
 */
const STANZA_ACCOMPANIMENT_WAIT_MS = 1000;
/** While checking the click: low enough to hear it over a full mix, loud enough to follow the song. */
const BEAT_CHECK_VIDEO_GAIN = 0.3;
const BEAT_CHECK_REPLAY_SEC = 10;
const VIDEO_RAMP_MS = 3000;
/** Where in the song "Check later part" goes: far enough for a small tempo error to show. */
const BEAT_CHECK_LATER_SHARE = 0.75;

export default function StanzaWorkspace() {
  const songs = useLiveQuery(
    () => stanzaDb.songs.orderBy('updatedAt').reverse().toArray(),
    []
  );
  const songsRef = useRef(songs);
  songsRef.current = songs;
  const [droppedEditNotice, setDroppedEditNotice] = useState<string | null>(
    null
  );
  const libraryOpened = songs != null;
  useEffect(() => {
    // Unsaved edits are restored or dropped before the first read of the library answers.
    if (!libraryOpened) return;
    const dropped = takeDroppedStanzaEdits();
    if (dropped.length === 0) return;
    setDroppedEditNotice(
      dropped.length === 1
        ? `A newer version of ${dropped[0].title} replaced your unsaved ${dropped[0].changed}`
        : `Newer versions of ${dropped.length} songs replaced your unsaved changes`
    );
  }, [libraryOpened]);
  const {
    push: pushUndo,
    isReplayingRef,
    clear: clearUndoStack,
  } = useLabsUndo();
  /** Goes up each time the undo stack is cleared, so a save that began before adds no step. */
  const undoStackGenerationRef = useRef(0);
  const [initialViewerIntent] = useState(readInitialStanzaViewerIntent);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialViewerIntent.initialSelectedId
  );
  const [viewerShellPending, setViewerShellPending] = useState(
    initialViewerIntent.expectViewerShell
  );
  const { notice: beatLibraryNotice, dismissNotice: dismissBeatLibraryNotice } =
    useBeatLibraryMigration();

  /*
   * One-shot: give every stored marker a permanent id.
   *
   * Markers were allowed to exist without ids, and each subsystem invented its own, so skip flags
   * were pruned away, boundaries would not drag, and two devices disagreed about which marker was
   * which. `ensureMarkerIds` now derives a deterministic id so a session is self-consistent; this
   * persists a real one so identity survives a drag and a sync. Lossless by construction and
   * covered by stanzaMarkerIdBackfill.test.ts — it only fills a missing id, and leaves `updatedAt`
   * alone so it cannot outrank a real edit from another device.
   */
  useEffect(() => {
    void backfillStanzaMarkerIds().catch(() => {
      /* best-effort: derived ids keep the session correct until this succeeds */
    });
  }, []);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const [ytPaste, setYtPaste] = useState('');
  const [loopMode, setLoopMode] = useState<StanzaPlaybackLoopMode>('through');
  const [selectedSegmentIndices, setSelectedSegmentIndices] = useState<
    number[]
  >([]);
  /** Selected time span vs marker-defined section edges (markers unchanged). */
  const [sectionSelectionExtend, setSectionSelectionExtend] =
    useState<StanzaSectionSelectionExtend>({
      startDelta: 0,
      endDelta: 0,
    });
  /** Anchor for Shift+click range selection (last non-Shift section click). */
  const [segmentSelectionAnchor, setSegmentSelectionAnchor] = useState<
    number | null
  >(null);
  const [lastClickedSegmentIndex, setLastClickedSegmentIndex] = useState<
    number | null
  >(null);
  const [playback, setPlayback] = useState({
    currentTime: 0,
    duration: 0,
    isPlaying: false,
    playbackRate: 1,
  });
  const ytControllerRef = useRef<StanzaYouTubeController | null>(null);
  const pendingYoutubeBootstrapRef = useRef<{
    songId: string;
    seekSec?: number;
    rate?: number;
  } | null>(null);
  const localAudioRef = useRef<HTMLAudioElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  /** Bumped when Web Audio releases a hijacked `<video>` / `<audio>` so HTML output works again. */
  const [mainMediaRemountKey, setMainMediaRemountKey] = useState(0);
  const stemAudioRefs = useRef(new Map<string, HTMLAudioElement>());
  const stemFileInputRef = useRef<HTMLInputElement | null>(null);
  const timeRef = useRef(0);
  const durationRef = useRef(0);
  const playingRef = useRef(false);
  const seekDisplayRafRef = useRef(0);
  const seekDisplayPendingRef = useRef<number | null>(null);
  const isYoutubeForSeekRef = useRef(false);
  /**
   * True when metronome is on but the resolved BPM/anchor isn't usable yet (no calibration).
   * Surfaced inline on the metronome strip rather than as a full Alert (see ADR 0009 condense pass).
   */
  const [metronomeNeedsCalibration, setMetronomeNeedsCalibration] =
    useState(false);
  const [transposeBuffer, setTransposeBuffer] = useState<AudioBuffer | null>(
    null
  );
  const [transposeStemMixPackage, setTransposeStemMixPackage] = useState<{
    main: AudioBuffer;
  } | null>(null);
  const transposeStemMixPackageRef = useRef<{
    main: AudioBuffer;
  } | null>(null);
  const [transposeDecodeBusy, setTransposeDecodeBusy] = useState(false);
  const [transposeDecodeError, setTransposeDecodeError] = useState<
    string | null
  >(null);
  const [transposeDraftSemitones, setTransposeDraftSemitones] = useState(0);
  const [transposeStepperEditing, setTransposeStepperEditing] = useState(false);
  const [transposeSave] = useState(() => new StanzaDelayedSave());
  const [drumPatternSave] = useState(() => new StanzaDelayedSave());
  const [drumPatternDraft, setDrumPatternDraft] = useState<string | null>(null);
  /** The song and section `drumPatternDraft` belongs to. */
  const drumDraftTargetRef = useRef<string | null>(null);
  const transposeMirrorRef = useRef<StanzaLocalTransposeMirror | null>(null);
  const transposeStemBusRef = useRef<StanzaLocalTransposeStemBus | null>(null);
  const transposeDraftRef = useRef(0);
  transposeDraftRef.current = transposeDraftSemitones;
  const [removeConfirmSong, setRemoveConfirmSong] = useState<StanzaSong | null>(
    null
  );
  const [stemDropConfirm, setStemDropConfirm] =
    useState<StanzaStemDropConfirm | null>(null);
  /** Inline mix-rail label edit (stem id + draft value). */
  const [stemInlineEdit, setStemInlineEdit] = useState<{
    stemId: string;
    value: string;
  } | null>(null);
  const viewerMainColumnRef = useRef<HTMLDivElement>(null);
  const [stemReorderDragId, setStemReorderDragId] = useState<string | null>(
    null
  );
  const [stemReorderOverId, setStemReorderOverId] = useState<string | null>(
    null
  );
  /**
   * Mix sliders stay smooth while dragging: MUI Slider is controlled from Dexie via live query,
   * which updates after `persistSong` awaits — without local drafts the thumb can stick or jump.
   */
  const [mixPrimaryGainDraft, setMixPrimaryGainDraft] = useState<number | null>(
    null
  );
  const [mixStemGainDraftById, setMixStemGainDraftById] = useState<
    Record<string, number>
  >({});
  const [mixMetronomeGainDraft, setMixMetronomeGainDraft] = useState<
    number | null
  >(null);
  const [mixDrumsGainDraft, setMixDrumsGainDraft] = useState<number | null>(
    null
  );
  const [libraryMenu, setLibraryMenu] = useState<{
    anchor: HTMLElement;
    songId: string;
  } | null>(null);
  const [suggestSectionsOpen, setSuggestSectionsOpen] = useState(false);
  const oembedAttemptedRef = useRef(new Set<string>());
  const [localUploadError, setLocalUploadError] = useState<string | null>(null);
  const [youtubePlayerErrorCode, setYoutubePlayerErrorCode] = useState<
    number | null
  >(null);
  const lastPlaybackUrlSyncKey = useRef<string | undefined>(undefined);

  const selected = useMemo(
    () => songs?.find((s) => s.id === selectedId) ?? null,
    [songs, selectedId]
  );
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const isYoutube = Boolean(selected?.ytId);
  const practiceSource = resolveStanzaPracticeSource(selected);
  const hasDualPracticeSources = songHasDualPracticeSources(selected);
  const usesYoutubeTransport = practiceSource === 'youtube';
  const showYoutubePlayer = Boolean(
    selected?.ytId && practiceSource === 'youtube'
  );
  const showLocalPlayer = Boolean(
    selected?.localAudioBlob && practiceSource === 'local'
  );
  isYoutubeForSeekRef.current = usesYoutubeTransport;

  /** Identifies local media for beat-analysis cache (same song + same file → reuse analysis). */
  const stanzaBeatAnalysisCacheKey = useMemo(() => {
    if (!selected?.id) return '';
    const b = selected.localAudioBlob;
    if (!b) return `${selected.id}:no-local-blob`;
    const lm =
      typeof (b as File).lastModified === 'number'
        ? (b as File).lastModified
        : 0;
    return `${selected.id}:${b.size}:${b.type}:${lm}`;
  }, [selected?.id, selected?.localAudioBlob]);

  useEffect(() => {
    setStemInlineEdit(null);
    setStemReorderDragId(null);
    setStemReorderOverId(null);
    setMixPrimaryGainDraft(null);
    setMixStemGainDraftById({});
    setMixMetronomeGainDraft(null);
    setMixDrumsGainDraft(null);
    // Save the last song's waiting edits; dropping them lost the change. No undo step: the undo
    // stack now belongs to the song being opened.
    transposeSave.flush({ recordUndo: false });
    drumPatternSave.flush({ recordUndo: false });
    setTransposeStepperEditing(false);
  }, [drumPatternSave, selectedId, transposeSave]);

  useEffect(() => {
    setStemDropConfirm((cur) => {
      if (!cur) return null;
      if (selectedId !== cur.songId) return null;
      return cur;
    });
  }, [selectedId]);

  const isLocalVideo = Boolean(
    selected?.localAudioBlob &&
    isStanzaBlobLikeVideo(selected.localAudioBlob, selected.title)
  );
  const isLocalVideoRef = useRef(isLocalVideo);
  isLocalVideoRef.current = isLocalVideo;

  const getLocalMainMedia = useCallback(
    () =>
      getStanzaLocalMainMediaElement(
        isLocalVideoRef.current,
        localAudioRef,
        localVideoRef
      ),
    []
  );

  const bumpMainMediaRemount = useCallback(() => {
    setMainMediaRemountKey((k) => k + 1);
  }, []);

  const persistedTransposeSemitones = selected?.localTransposeSemitones ?? 0;
  const [transposeInputStr, setTransposeInputStr] = useState('0');

  useEffect(() => {
    const song = selectedRef.current;
    const shown = song
      ? (transposeSave.withUnsaved(song).localTransposeSemitones ?? 0)
      : 0;
    // eslint-disable-next-line labs-effects/no-draft-reset-in-effect -- `shown` already includes the unsaved edit
    setTransposeDraftSemitones(shown);
    setTransposeInputStr(String(shown));
  }, [selectedId, persistedTransposeSemitones, transposeSave]);

  useEffect(() => {
    const m = new StanzaLocalTransposeMirror();
    transposeMirrorRef.current = m;
    return () => {
      m.dispose();
      transposeMirrorRef.current = null;
    };
  }, []);

  useEffect(() => {
    const b = new StanzaLocalTransposeStemBus();
    transposeStemBusRef.current = b;
    return () => {
      b.dispose();
      transposeStemBusRef.current = null;
    };
  }, []);

  useEffect(() => {
    setYoutubePlayerErrorCode(null);
  }, [selected?.ytId]);

  useEffect(() => {
    if (!selectedId || !songs) return;
    const row = songs.find((s) => s.id === selectedId);
    if (
      !row?.localAudioBlob ||
      !isStanzaBlobLikeVideo(row.localAudioBlob, row.title)
    )
      return;
    if (row.localVideoThumbnailBlob) return;
    void backfillStanzaVideoThumbnailIfNeeded(selectedId);
  }, [selectedId, songs]);

  type UrlSyncState =
    | 'none'
    | 'pending'
    | { kind: 'yt'; youtubeId: string }
    | {
        kind: 'local';
        driveFileId: string | null;
        driveTitle: string | null;
        mediaFingerprint: string | null;
      };

  const urlSyncState = useMemo((): UrlSyncState => {
    if (!selectedId) return 'none';
    if (!songs) return 'pending';
    const row = songs.find((s) => s.id === selectedId);
    if (!row) return 'pending';
    if (row.ytId) return { kind: 'yt', youtubeId: row.ytId };
    const params = resolveStanzaPlaybackUrlParamsForSong(row);
    return {
      kind: 'local',
      driveFileId: params.driveFileId,
      driveTitle: params.driveTitle,
      mediaFingerprint: params.mediaFingerprint,
    };
  }, [selectedId, songs]);

  const sortedLibrarySongs = useMemo(() => {
    if (!songs?.length) return [];
    const copy = [...songs];
    // Most-recently-touched first. This used to float "practiced" songs above unpractised ones,
    // which was the library half of the unvetted progress-tracking feature.
    copy.sort((a, b) => b.updatedAt - a.updatedAt);
    return copy;
  }, [songs]);

  const ensureYoutubeSongByVideoId = useCallback(
    async (videoId: string): Promise<string> => {
      const existing = await stanzaDb.songs
        .where('ytId')
        .equals(videoId)
        .first();
      if (existing) return existing.id;
      const rowId = crypto.randomUUID();
      const row: StanzaSong = {
        id: rowId,
        ytId: videoId,
        title: `YouTube · ${videoId}`,
        markers: [],
        stats: {},
        updatedAt: Date.now(),
      };
      await stanzaDb.songs.put(row);
      if (!isReplayingRef.current) {
        const id = rowId;
        const snap = structuredClone(row);
        pushUndo({
          undo: async () => {
            await stanzaDb.takes.where('songId').equals(id).delete();
            await stanzaDb.songs.delete(id);
            setSelectedId((cur) => (cur === id ? null : cur));
          },
          redo: async () => {
            await stanzaDb.songs.put(stanzaSongRestoredByUndo(snap));
          },
        });
      }
      void (async () => {
        const t = await fetchYoutubeOEmbedTitle(videoId);
        if (!t) return;
        await fillYoutubePlaceholderTitle(rowId, t);
      })();
      return rowId;
    },
    [isReplayingRef, pushUndo]
  );

  const {
    driveDeepLinkError,
    setDriveDeepLinkError,
    fingerprintDeepLinkError,
    setFingerprintDeepLinkError,
    driveDeepLinkNeedsGesture,
    driveDeepLinkRemovedPrompt,
    driveDeepLinkBusy,
    completeGestureDriveImport,
    completeDriveDeepLinkReAdd,
    dismissDriveDeepLinkRemovedPrompt,
  } = useStanzaDriveDeepLink({
    songs,
    selected,
    selectedId,
    selectedIdRef,
    selectedRef,
    setSelectedId,
    setViewerShellPending,
    ensureYoutubeSongByVideoId,
  });

  /**
   * One-shot library dedupe migration. Before auto-sync was added, pasting the same YouTube
   * link on two devices created two rows with different `id`s but the same `ytId`; once Drive
   * sync started merging across devices, both rows showed up in the library grid as obvious
   * duplicates. This effect collapses them on first run, remaps any practice takes that pointed
   * at the discarded row, then sets a `localStorage` flag so subsequent loads are no-ops.
   * Runs independent of Drive sync so users without backup configured also get the cleanup.
   */
  useEffect(() => {
    void runStanzaLibraryDedupeMigrationOnce();
  }, []);

  useEffect(() => {
    if (urlSyncState === 'pending') return;
    if (urlSyncState === 'none') {
      const key = '__none_strip_youtube_only__';
      if (lastPlaybackUrlSyncKey.current === key) return;
      lastPlaybackUrlSyncKey.current = key;
      stripStanzaYoutubeSearchParamPreservingDrive();
      return;
    }
    let youtubeId: string | null = null;
    let driveFileId: string | null = null;
    let driveTitle: string | null = null;
    let mediaFingerprint: string | null = null;
    if (urlSyncState.kind === 'yt') {
      youtubeId = urlSyncState.youtubeId;
    } else {
      driveFileId = urlSyncState.driveFileId;
      driveTitle = urlSyncState.driveTitle;
      mediaFingerprint = urlSyncState.mediaFingerprint;
    }
    const key = `${youtubeId ?? ''}\0${driveFileId ?? ''}\0${driveTitle ?? ''}\0${mediaFingerprint ?? ''}`;
    if (lastPlaybackUrlSyncKey.current === key) return;
    lastPlaybackUrlSyncKey.current = key;
    replaceStanzaPlaybackUrlSearchParams({
      youtubeId,
      driveFileId,
      driveTitle,
      mediaFingerprint,
    });
  }, [urlSyncState]);

  useEffect(() => {
    const p = pendingYoutubeBootstrapRef.current;
    if (p && selectedId != null && p.songId !== selectedId)
      pendingYoutubeBootstrapRef.current = null;
  }, [selectedId]);

  useEffect(() => {
    setSelectedSegmentIndices([]);
    setSegmentSelectionAnchor(null);
    setLastClickedSegmentIndex(null);
    setLoopMode('through');
  }, [selectedId]);

  /** Stable key for the primary local file blob. id + size only; MIME can flip after Drive/Dexie hydrate. */
  const primaryLocalBlobKey = useMemo(
    () => stanzaPrimaryLocalBlobKey(selected),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Dexie churns `selected` reference; key uses stable id/size/yt.
    [selected?.id, selected?.ytId, selected?.localAudioBlob?.size]
  );

  /** Sorted id:size list. stable across stem row order from Dexie / UI reorder. */
  const stemBlobIdentityKey = stanzaStemBlobIdentityKeySorted(selected?.stems);
  const stemUrlKey = useMemo(
    () => stanzaStemUrlKeyFromSong(selected),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `stemBlobIdentityKey` captures stem bytes identity; avoids stems[] ref churn.
    [selected?.id, selected?.ytId, stemBlobIdentityKey]
  );

  /**
   * Sync `blob:` URLs for primary + stems; revoke only after commit (see hook) to avoid `ERR_FILE_NOT_FOUND`.
   * First paint still gets valid `src` from synchronous `useMemo` inside the hook.
   */
  const { localUrl, stemUrlById } = useStanzaLocalPlaybackObjectUrls({
    primaryLocalBlobKey,
    stemUrlKey,
    selectedRef,
  });

  /** Authoritative local duration from decoded PCM — preferred over short HTML5 metadata. */
  const decodedLocalDurationSec = useStanzaLocalDecodedDuration({
    enabled: practiceSource === 'local' && Boolean(selected?.localAudioBlob),
    mediaKey: primaryLocalBlobKey,
    blob: selected?.localAudioBlob,
    mediaUrl: localUrl,
    title: selected?.title ?? 'Stanza track',
    isVideo: isLocalVideo,
  });

  /** Pitch-shift playback reuses one decode per media identity; avoid re-decoding on unrelated Dexie churn. */
  const transposeBuffersWanted = persistedTransposeSemitones !== 0;

  useEffect(() => {
    let cancelled = false;
    const song = selectedRef.current;
    const t = song?.localTransposeSemitones ?? 0;
    const blob = song?.localAudioBlob;
    const stems = song?.stems ?? [];
    if (
      !song?.id ||
      resolveStanzaPracticeSource(song) !== 'local' ||
      t === 0 ||
      !blob ||
      !localUrl
    ) {
      transposeMirrorRef.current?.setBuffer(null);
      transposeStemBusRef.current?.setBuffers(null, new Map());
      setTransposeBuffer(null);
      setTransposeStemMixPackage(null);
      transposeStemMixPackageRef.current = null;
      setTransposeDecodeBusy(false);
      setTransposeDecodeError(null);
      return () => {
        cancelled = true;
      };
    }
    setTransposeDecodeBusy(true);
    setTransposeDecodeError(null);
    void (async () => {
      try {
        const mainBuf = await getStanzaLocalMainDecodedBuffer({
          mediaKey: primaryLocalBlobKey,
          blob,
          title: song.title || 'Stanza track',
          mediaUrl: localUrl,
          isVideo: isLocalVideo,
        });
        if (cancelled) return;
        const stemMap = new Map<string, AudioBuffer>();
        for (const st of stems) {
          const mediaUrl = stemUrlById[st.id];
          if (!mediaUrl) {
            throw new Error(
              'Stem audio URLs are not ready yet. Try again in a moment.'
            );
          }
          const sb = await decodeStanzaLocalBlobForPlayback({
            blob: st.localBlob,
            title: `${song.title || 'Stanza track'}. ${st.label}`,
            mediaUrl,
            isVideo: false,
          });
          if (cancelled) return;
          stemMap.set(st.id, sb);
        }
        // Before the element is silenced: if this fails, the song plays on in its own key.
        await preloadStretchLibrary();
        if (cancelled) return;
        transposeMirrorRef.current?.setBuffer(
          stems.length === 0 ? mainBuf : null
        );
        transposeStemBusRef.current?.setBuffers(
          stems.length > 0 ? mainBuf : null,
          stemMap
        );
        setTransposeBuffer(stems.length === 0 ? mainBuf : null);
        // Not the stems: the bus copies them to its nodes, and a second copy of every layer adds up.
        const pack = stems.length > 0 ? { main: mainBuf } : null;
        transposeStemMixPackageRef.current = pack;
        setTransposeStemMixPackage(pack);
      } catch (e) {
        if (!cancelled) {
          transposeMirrorRef.current?.setBuffer(null);
          transposeStemBusRef.current?.setBuffers(null, new Map());
          setTransposeBuffer(null);
          setTransposeStemMixPackage(null);
          transposeStemMixPackageRef.current = null;
          setTransposeDecodeError(
            e instanceof Error
              ? e.message
              : 'Could not decode audio for pitch shift.'
          );
        }
      } finally {
        if (!cancelled) setTransposeDecodeBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    localUrl,
    isLocalVideo,
    stemUrlById,
    transposeBuffersWanted,
    primaryLocalBlobKey,
    stemUrlKey,
    selectedId,
  ]);

  /** New song — reset transport; avoid carrying the previous track's duration into `timeupdate` NaN windows. */
  useEffect(() => {
    setPlayback({
      currentTime: 0,
      duration: 0,
      isPlaying: false,
      playbackRate: 1,
    });
  }, [selectedId]);

  /** New primary blob on the same song — seek to start but keep duration so section markers stay visible. */
  useEffect(() => {
    setPlayback((p) => ({
      ...p,
      currentTime: 0,
      isPlaying: false,
    }));
  }, [primaryLocalBlobKey]);

  /** Mix slider drafts apply to audible output immediately; Dexie persists on commit. */
  const playbackPrimaryGain = stanzaSanitizeLinearBusGain(
    mixPrimaryGainDraft ?? selected?.primaryGain
  );
  const playbackStems = useMemo((): StanzaStemTrack[] => {
    const stems = selected?.stems ?? STANZA_EMPTY_STEMS;
    if (Object.keys(mixStemGainDraftById).length === 0) return stems;
    return stems.map((s) =>
      mixStemGainDraftById[s.id] != null
        ? {
            ...s,
            gain: stanzaSanitizeLinearBusGain(mixStemGainDraftById[s.id]),
          }
        : s
    );
  }, [selected?.stems, mixStemGainDraftById]);

  /** "Does the click line up?" is open: the video is turned down and the click turned up. */
  const [beatCheck, setBeatCheck] = useState<{
    songId: string;
    unsure: boolean;
    /** A spot already lined up; a fix made far from it changes the tempo instead. */
    pinSec: number | null;
  } | null>(null);
  const checkingBeat =
    beatCheck != null &&
    beatCheck.songId === selected?.id &&
    practiceSource === 'youtube' &&
    selected.metronomeEnabled === true &&
    (selected.metronomeSongCalibration?.bpm ?? 0) > 0;
  // Closed by an undo, the metronome button or another song: do not spring open again later.
  const wasCheckingBeatRef = useRef(false);
  useEffect(() => {
    if (wasCheckingBeatRef.current && !checkingBeat) setBeatCheck(null);
    wasCheckingBeatRef.current = checkingBeat;
  }, [checkingBeat]);
  /** Grids this check has saved. A tempo from anywhere else, such as an undo, closes it. */
  const checkedGridsRef = useRef<StanzaBeatGrid[]>([]);
  /** The latest fix until its save lands, so two quick presses add up. */
  const unsavedFixRef = useRef<StanzaBeatGrid | null>(null);
  const checkSongBpm = selected?.metronomeSongCalibration?.bpm;
  const checkSongAnchor = selected?.metronomeSongCalibration?.anchorMediaTime;
  const seenGridRef = useRef<string | null>(null);
  useEffect(() => {
    const seen = seenGridRef.current;
    const grid = `${checkSongBpm} ${checkSongAnchor}`;
    seenGridRef.current = checkingBeat ? grid : null;
    if (!checkingBeat) {
      unsavedFixRef.current = null;
      return;
    }
    const isSaved = (g: StanzaBeatGrid) =>
      g.bpm === checkSongBpm &&
      Math.abs(g.anchorSec - (checkSongAnchor ?? 0)) < 0.001;
    if (unsavedFixRef.current && isSaved(unsavedFixRef.current))
      unsavedFixRef.current = null;
    if (seen != null && seen !== grid && !checkedGridsRef.current.some(isSaved))
      setBeatCheck(null);
  }, [checkingBeat, checkSongBpm, checkSongAnchor]);
  /** Turned down for the check only; the saved level and its slider do not move. */
  const heardVideoGain = checkingBeat
    ? Math.min(playbackPrimaryGain ?? 1, BEAT_CHECK_VIDEO_GAIN)
    : playbackPrimaryGain;
  /** Level to rise from when the check closes; null when no check was open. */
  const videoRampFromRef = useRef<number | null>(null);
  const playbackMixRef = useRef({ primaryGain: 1, stems: STANZA_EMPTY_STEMS });
  playbackMixRef.current = {
    primaryGain: playbackPrimaryGain,
    stems: playbackStems,
  };

  const primaryMixKey = `${primaryPlaybackMuted(selected) ? 1 : 0}:${playbackPrimaryGain}`;
  const stemMixKey = playbackStems
    .map(
      (s) =>
        `${s.id}:${stemPlaybackMuted(s) ? 1 : 0}:${stanzaSanitizeLinearBusGain(s.gain)}`
    )
    .join('|');

  const stemWebAudioMixerEnabled = Boolean(
    selected &&
    !usesYoutubeTransport &&
    (selected.stems?.length ?? 0) > 0 &&
    Boolean(stemUrlKey) &&
    (selected.localTransposeSemitones ?? 0) === 0
  );

  const transposeMirrorPlaybackActive = Boolean(
    selected &&
    !usesYoutubeTransport &&
    (selected.stems?.length ?? 0) === 0 &&
    (selected.localTransposeSemitones ?? 0) !== 0 &&
    transposeBuffer != null
  );

  const transposeStemBusPlaybackActive = Boolean(
    selected &&
    !usesYoutubeTransport &&
    (selected.stems?.length ?? 0) > 0 &&
    (selected.localTransposeSemitones ?? 0) !== 0 &&
    transposeStemMixPackage != null
  );

  /** If Web Audio graph setup fails (or is abandoned), restore audible levels on the underlying media elements. */
  const restoreHtmlStemVolumes = useCallback(() => {
    if (!selected || usesYoutubeTransport) return;
    const main = getLocalMainMedia();
    if (main) {
      main.volume = stanzaSanitizeLinearBusGain(selected.primaryGain);
      main.muted = primaryPlaybackMuted(selected);
    }
    for (const stem of selected.stems ?? []) {
      const el = stemAudioRefs.current.get(stem.id);
      if (!el) continue;
      el.volume = stanzaSanitizeLinearBusGain(stem.gain);
      el.muted = stemPlaybackMuted(stem);
    }
  }, [selected, usesYoutubeTransport, getLocalMainMedia]);

  const {
    webAudioMixReady,
    prepareStemMixerForPlaySync,
    finalizeStemMixerResume,
    abandonWebAudioMix,
  } = useStanzaLocalStemMixer({
    enabled: stemWebAudioMixerEnabled,
    stemUrlKey,
    expectedStemCount: selected?.stems?.length ?? 0,
    primaryMuted: primaryPlaybackMuted(selected),
    primaryGain: playbackPrimaryGain,
    stems: playbackStems,
    localVideoRef,
    localAudioRef,
    isLocalVideo,
    stemAudioRefs,
    onMixGraphReleased: bumpMainMediaRemount,
    onMixResumeFailed: restoreHtmlStemVolumes,
  });

  useEffect(() => {
    if (!selected || usesYoutubeTransport) return;
    const main = getLocalMainMedia();
    if (!main) return;

    const path = resolveStanzaLocalAudiblePath({
      transposeSemitones: selected.localTransposeSemitones ?? 0,
      stemCount: selected.stems?.length ?? 0,
      stemMixerEnabled: stemWebAudioMixerEnabled,
      stemMixerReady: webAudioMixReady,
      transposeMirrorReady: transposeMirrorPlaybackActive,
      transposeStemBusReady: transposeStemBusPlaybackActive,
    });
    const mix = stanzaLocalElementMixForPath(path, {
      primaryGain: playbackPrimaryGain,
      primaryMuted: primaryPlaybackMuted(selected),
      stemMuted: stemPlaybackMuted,
    });

    main.volume = mix.mainVolume;
    main.muted = mix.mainMuted;

    for (const stem of playbackStems) {
      const el = stemAudioRefs.current.get(stem.id);
      if (!el) continue;
      el.volume = mix.stemVolume(stem);
      el.muted = mix.stemMuted(stem);
    }
  }, [
    primaryMixKey,
    stemMixKey,
    playbackPrimaryGain,
    playbackStems,
    selected,
    stemWebAudioMixerEnabled,
    webAudioMixReady,
    transposeMirrorPlaybackActive,
    transposeStemBusPlaybackActive,
    usesYoutubeTransport,
    getLocalMainMedia,
  ]);

  const videoMuted = selected != null && primaryPlaybackMuted(selected);
  const openSongId = selected?.id;
  useEffect(() => {
    if (!usesYoutubeTransport || !openSongId) return;
    const to = stanzaSanitizeLinearBusGain(heardVideoGain, 1);
    const rampFrom = videoRampFromRef.current;
    videoRampFromRef.current = checkingBeat ? to : null;
    const apply = (linearGain: number) =>
      applyStanzaYoutubeControllerMix(ytControllerRef.current, {
        muted: videoMuted,
        linearGain,
      });
    if (checkingBeat || rampFrom == null || rampFrom >= to) {
      apply(to);
      return;
    }
    // Back up over a few seconds: at once, the song jumps 10 dB as the user listens for beat 1.
    const startedAt = performance.now();
    apply(rampFrom);
    const id = window.setInterval(() => {
      const share = Math.min(
        1,
        (performance.now() - startedAt) / VIDEO_RAMP_MS
      );
      apply(rampFrom + (to - rampFrom) * share);
      if (share === 1) window.clearInterval(id);
    }, 100);
    return () => window.clearInterval(id);
    // Not the whole song: any save, such as Beat 1, would cut the rise short.
  }, [
    usesYoutubeTransport,
    openSongId,
    videoMuted,
    primaryMixKey,
    heardVideoGain,
    checkingBeat,
  ]);

  useEffect(() => {
    if (!usesYoutubeTransport || !selected) return;
    for (const stem of playbackStems) {
      const el = stemAudioRefs.current.get(stem.id);
      if (!el) continue;
      el.volume = stanzaSanitizeLinearBusGain(stem.gain);
      el.muted = stemPlaybackMuted(stem);
    }
  }, [usesYoutubeTransport, selected, stemMixKey, playbackStems]);

  const prevPracticeSourceRef = useRef<StanzaPracticeSource | null>(null);

  useEffect(() => {
    if (!stemUrlKey) return;
    const syncStems = (t: number, shouldPlay: boolean) => {
      window.requestAnimationFrame(() => {
        stemAudioRefs.current.forEach((a) => {
          try {
            a.currentTime = t;
          } catch {
            /* ignore */
          }
          if (shouldPlay) void a.play().catch(() => {});
          else a.pause();
        });
      });
    };
    if (usesYoutubeTransport) {
      syncStems(timeRef.current, playingRef.current);
      return;
    }
    const main = getLocalMainMedia();
    if (!main) return;
    syncStems(main.currentTime, !main.paused);
  }, [stemUrlKey, usesYoutubeTransport, getLocalMainMedia]);

  const sectionLayoutDuration = useMemo(
    () =>
      stanzaSegmentLayoutDuration({
        markers: selected?.markers,
        playbackDuration: playback.duration,
        localMediaFingerprint: selected?.localMediaFingerprint,
      }),
    [selected?.markers, selected?.localMediaFingerprint, playback.duration]
  );

  /**
   * Media duration only — decoded PCM + fingerprint + live transport, never the marker layout
   * (YouTube sections can exceed the local file). This is also the only duration allowed to trim
   * markers; see `stanzaMediaDurationForMarkerTrim`.
   */
  const markerTrimDuration = useMemo(
    () =>
      stanzaMediaDurationForMarkerTrim({
        playbackDuration: playback.duration,
        localMediaFingerprint: selected?.localMediaFingerprint,
        decodedLocalDurationSec,
      }),
    [
      playback.duration,
      selected?.localMediaFingerprint,
      decodedLocalDurationSec,
    ]
  );
  const knownHorizonSecRef = useRef(0);
  knownHorizonSecRef.current = markerTrimDuration;
  const markerTrimDurationRef = useRef(0);
  markerTrimDurationRef.current = markerTrimDuration;

  useEffect(() => {
    if (!(decodedLocalDurationSec > 0)) return;
    setPlayback((p) =>
      p.duration >= decodedLocalDurationSec - 0.01
        ? p
        : { ...p, duration: decodedLocalDurationSec }
    );
    durationRef.current = Math.max(
      durationRef.current,
      decodedLocalDurationSec
    );
  }, [decodedLocalDurationSec]);

  useEffect(() => {
    timeRef.current = playback.currentTime;
    const transportDuration = playback.duration;
    if (transportDuration > 0) {
      durationRef.current = Math.max(durationRef.current, transportDuration);
    } else {
      durationRef.current = 0;
    }
    playingRef.current = playback.isPlaying;
  }, [playback]);

  useEffect(() => {
    return () => {
      if (seekDisplayRafRef.current !== 0) {
        window.cancelAnimationFrame(seekDisplayRafRef.current);
        seekDisplayRafRef.current = 0;
      }
      seekDisplayPendingRef.current = null;
    };
  }, [selectedId]);

  const selectedSegmentsKey = selectedSegmentIndices.join(',');
  useEffect(() => {
    setSectionSelectionExtend({ startDelta: 0, endDelta: 0 });
  }, [selectedSegmentsKey]);

  const segments = useMemo(
    () =>
      deriveSegments(
        selected?.markers ?? [],
        Math.max(
          sectionLayoutDuration,
          playback.duration > 0 ? playback.duration : 0
        )
      ),
    [selected?.markers, sectionLayoutDuration, playback.duration]
  );

  const segmentSelectionLoopHull = useMemo(
    () => computeLoopHull(segments, selectedSegmentIndices),
    [segments, selectedSegmentIndices]
  );

  const effectiveSelectionSpan = useMemo(() => {
    if (!segmentSelectionLoopHull || !(playback.duration > 0)) return null;
    return applySectionSelectionExtend(
      segmentSelectionLoopHull,
      sectionSelectionExtend,
      playback.duration
    );
  }, [segmentSelectionLoopHull, sectionSelectionExtend, playback.duration]);

  const playbackFocus = useMemo(
    (): StanzaPlaybackFocus => ({
      loopMode,
      selectionSpan: effectiveSelectionSpan,
    }),
    [effectiveSelectionSpan, loopMode]
  );

  const loopModeRef = useRef(loopMode);
  loopModeRef.current = loopMode;
  const effectiveSelectionSpanRef = useRef(effectiveSelectionSpan);
  effectiveSelectionSpanRef.current = effectiveSelectionSpan;
  // Mirrored so callbacks (e.g. {@link userSeekUnified}) and the playback RAF
  // can read the latest segment list without taking it as a closure dep —
  // segments change reference on every Dexie write and would otherwise churn
  // every downstream `useCallback`.
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;
  /** Mirrored early so unified transport can read skips without ordering issues. */
  const skippedBySegmentIdRef = useRef(selected?.skippedBySegmentId);
  skippedBySegmentIdRef.current = selected?.skippedBySegmentId;
  /** Where a loop wraps, for the metronome and drums: a hit there belongs to the next pass. */
  const readAccompanimentLoopEnd = useCallback(
    (transportTime: number) =>
      resolveStanzaAccompanimentLoopEnd({
        transportTime,
        loopMode: loopModeRef.current,
        duration: durationRef.current,
        selectionSpan: effectiveSelectionSpanRef.current,
        segments: segmentsRef.current,
        skipped: skippedBySegmentIdRef.current ?? {},
      }),
    []
  );

  const playbackSegIdx = useMemo(
    () =>
      segments.length > 0
        ? findSegmentIndexAtTime(segments, playback.currentTime)
        : null,
    [segments, playback.currentTime]
  );
  const playbackMetSeg =
    playbackSegIdx != null ? segments[playbackSegIdx]! : null;
  const playbackMetCal =
    playbackMetSeg && selected
      ? selected.metronomeBySegmentId?.[playbackMetSeg.id]
      : undefined;

  const railCalibSegIdx = useMemo(
    () =>
      resolveStanzaRailCalibrationIndex({
        segmentCount: segments.length,
        lastClickedIndex: lastClickedSegmentIndex,
        selectedIndices: selectedSegmentIndices,
        playbackIndex: playbackSegIdx,
      }),
    [
      segments.length,
      lastClickedSegmentIndex,
      selectedSegmentIndices,
      playbackSegIdx,
    ]
  );

  const railCalibSeg =
    railCalibSegIdx != null ? segments[railCalibSegIdx]! : null;

  const [railLiveTiming, setRailLiveTiming] = useState<{
    segmentId: string;
    bpm: number;
    anchorMediaTime: number;
  } | null>(null);

  /** Tempo suggestion dialog: hear metronome clicks even when the strip toggle is off (does not persist). */
  const [stanzaBeatAnalysisModalOpen, setStanzaBeatAnalysisModalOpen] =
    useState(false);
  const [stanzaTapMetronomePreviewActive, setStanzaTapMetronomePreviewActive] =
    useState(false);
  /** Listening to the tab: the click and drums stay silent, so Stanza does not hear itself. */
  const [stanzaListening, setStanzaListening] = useState(false);
  /** What listening heard, kept for this visit so the lane can show the music's hits. */
  const [heardSong, setHeardSong] = useState<{
    songId: string;
    onsets: StanzaHeardOnsets;
  } | null>(null);
  /** The tempo rail shows these songs' own controls instead of the listen panel, or the reverse. */
  const [byHandSongId, setByHandSongId] = useState<string | null>(null);
  /** Open the tap dialog when the rail next appears, once. */
  const [tapNext, setTapNext] = useState(false);
  const clearTapNext = useCallback(() => setTapNext(false), []);
  const [listenAgainSongId, setListenAgainSongId] = useState<string | null>(
    null
  );
  const [stanzaTapMetronomeTapActive, setStanzaTapMetronomeTapActive] =
    useState(false);
  const handleBeatAnalysisModalOpenChange = useCallback((open: boolean) => {
    setStanzaBeatAnalysisModalOpen(open);
  }, []);
  const handleTapMetronomePreviewChange = useCallback((active: boolean) => {
    setStanzaTapMetronomePreviewActive(active);
  }, []);
  const handleTapMetronomeTapActiveChange = useCallback((active: boolean) => {
    setStanzaTapMetronomeTapActive(active);
  }, []);

  useEffect(() => {
    if (stanzaBeatAnalysisModalOpen || stanzaTapMetronomePreviewActive) {
      primeStanzaMetronomeAudio();
    }
  }, [stanzaBeatAnalysisModalOpen, stanzaTapMetronomePreviewActive]);

  const metronomeRailScopeRef = useRef<{
    songId: string;
    scope: StanzaMetronomeTimingScope;
  } | null>(null);

  useEffect(() => {
    if (!selected) {
      metronomeRailScopeRef.current = null;
      return;
    }
    const songId = selected.id;
    const scope = selected.metronomeTimingScope ?? 'song';
    const prev = metronomeRailScopeRef.current;
    metronomeRailScopeRef.current = { songId, scope };
    if (!prev || prev.songId !== songId) return;
    if (prev.scope !== scope) setRailLiveTiming(null);
  }, [selected]);

  const handleRailLiveTiming = useCallback(
    (info: { segmentId: string; bpm: number; anchorMediaTime: number }) => {
      setRailLiveTiming(info);
    },
    []
  );

  useEffect(() => {
    if (!railCalibSeg) setRailLiveTiming(null);
  }, [railCalibSeg]);

  useEffect(() => {
    if (!selectedId) setRailLiveTiming(null);
  }, [selectedId]);

  /** Desktop: cap practice rail to measured main-column height (video + playback). */
  useLayoutEffect(() => {
    const mainEl = viewerMainColumnRef.current;
    if (!mainEl || !selectedId) return;
    const gridEl = mainEl.closest('.stanza-viewer-body-grid');
    if (!(gridEl instanceof HTMLElement)) return;
    const mql = window.matchMedia('(min-width: 900px)');
    const syncRailHeight = () => {
      if (!mql.matches) {
        gridEl.style.removeProperty('--stanza-viewer-rail-max-height');
        return;
      }
      gridEl.style.setProperty(
        '--stanza-viewer-rail-max-height',
        `${mainEl.offsetHeight}px`
      );
    };
    syncRailHeight();
    const ro = new ResizeObserver(syncRailHeight);
    ro.observe(mainEl);
    mql.addEventListener('change', syncRailHeight);
    return () => {
      ro.disconnect();
      mql.removeEventListener('change', syncRailHeight);
      gridEl.style.removeProperty('--stanza-viewer-rail-max-height');
    };
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId || sectionLayoutDuration <= 0 || !songs) return;
    const song = songs.find((s) => s.id === selectedId);
    if (!song) return;
    void migrateStanzaSongSegmentKeysIfNeeded(song, sectionLayoutDuration);
  }, [selectedId, sectionLayoutDuration, songs]);

  useEffect(() => {
    undoStackGenerationRef.current += 1;
    clearUndoStack();
  }, [selectedId, clearUndoStack]);

  useEffect(() => {
    if (!songs?.length) return;
    for (const s of songs) {
      if (!s.ytId) continue;
      if (s.title !== `YouTube · ${s.ytId}`) continue;
      if (oembedAttemptedRef.current.has(s.id)) continue;
      oembedAttemptedRef.current.add(s.id);
      void (async () => {
        const t = await fetchYoutubeOEmbedTitle(s.ytId!);
        if (!t) return;
        await fillYoutubePlaceholderTitle(s.id, t);
      })();
    }
  }, [songs]);

  /** Run a slow song write with the edit noted first, so a reload during it keeps the edit. */
  const writeNoted = useCallback(
    async <T,>(
      patch: StanzaSongPatch,
      opts: { now: number; touchUpdatedAt: boolean },
      write: () => Promise<T>
    ): Promise<T> => {
      const note = notePendingStanzaEdit(
        patch,
        songsRef.current?.find((s) => s.id === patch.id),
        opts
      );
      try {
        const result = await write();
        note.clear();
        return result;
      } catch (error) {
        note.failed();
        setLocalUploadError(
          describeStanzaSaveError(
            error,
            "Couldn't save your last change. Reload the page to try again."
          )
        );
        throw error;
      }
    },
    []
  );

  const persistSong = useCallback(
    async (
      rawPatch: Partial<StanzaSong> & Pick<StanzaSong, 'id'>,
      opts?: {
        recordUndo?: boolean;
        touchUpdatedAt?: boolean;
        /** When dragging a boundary, undo restores to pointer-down markers (not DB mid-drag). */
        markerUndoBaseline?: StanzaMarker[];
      }
    ) => {
      const recordUndo = opts?.recordUndo !== false && !isReplayingRef.current;
      const touchUpdatedAt = opts?.touchUpdatedAt !== false;
      const now = Date.now();
      const undoStackGeneration = undoStackGenerationRef.current;
      const patch =
        rawPatch.markers != null
          ? {
              ...rawPatch,
              // Media duration only. Trimming against the marker-derived layout duration deleted
              // the newest section on save (see `stanzaMediaDurationForMarkerTrim`).
              markers: sanitizeStanzaMarkers(
                ensureMarkerIds(rawPatch.markers),
                markerTrimDurationRef.current
              ),
            }
          : rawPatch;
      // One transaction, so a second quick edit starts from the first one's result.
      const saved = await writeNoted(patch, { now, touchUpdatedAt }, () =>
        updateStanzaSongRow(patch.id, (row) =>
          applyStanzaSongPatch(row, patch, { now, touchUpdatedAt })
        )
      );
      if (!recordUndo || !saved) return;
      // The song was closed while this was saving, even if it is open again: the stack is new.
      if (undoStackGenerationRef.current !== undoStackGeneration) return;
      const prevSnap = structuredClone(saved.prev);
      const { next } = saved;
      const nextMarkers = next.markers;
      const markersOnlyPatch =
        patch.markers != null &&
        (Object.keys(patch) as (keyof typeof patch)[]).every(
          (k) => k === 'id' || k === 'markers'
        );

      if (markersOnlyPatch) {
        const prevMarkers = structuredClone(
          opts?.markerUndoBaseline != null
            ? ensureMarkerIds(opts.markerUndoBaseline)
            : prevSnap.markers
        );
        const nextMarkersSnap = structuredClone(nextMarkers);
        if (markerTimesEqual(prevMarkers, nextMarkersSnap)) return;
        const putMarkers = (markers: StanzaMarker[]) => {
          const at = Date.now();
          return writeNoted(
            { id: patch.id, markers },
            { now: at, touchUpdatedAt: true },
            () =>
              updateStanzaSongRow(patch.id, (r) => ({
                ...r,
                markers,
                updatedAt: at,
              }))
          );
        };
        pushUndo({
          undo: async () => void (await putMarkers(prevMarkers)),
          redo: async () => void (await putMarkers(nextMarkersSnap)),
        });
        return;
      }

      const nextSnap = structuredClone(next);
      const restore = async (snap: StanzaSong) => {
        const at = Date.now();
        // Note only what this edit changed; the write puts back the whole row.
        const undone = Object.fromEntries(
          Object.keys(patch).map((k) => [k, snap[k as keyof StanzaSong]])
        );
        await writeNoted(
          { ...undone, id: patch.id },
          { now: at, touchUpdatedAt: true },
          () => stanzaDb.songs.put(stanzaSongRestoredByUndo(snap, at))
        );
      };
      pushUndo({
        undo: () => restore(prevSnap),
        redo: () => restore(nextSnap),
      });
    },
    [isReplayingRef, pushUndo, writeNoted]
  );

  /** One-time cleanup for redundant 0:00 / track-end markers left from older builds or hover rename. */
  useEffect(() => {
    if (!selected) return;
    const raw = selected.markers ?? [];
    // `markerTrimDuration` may be 0 (YouTube player still loading, or errored). That is fine and
    // deliberate: it disables the end-trim while leaving the 0:00 ghost trim this effect exists
    // for. Gating the whole effect on a known duration would be the same bug in reverse.
    const clean = sanitizeStanzaMarkers(
      ensureMarkerIds(raw),
      markerTrimDuration
    );
    if (!markerTimesEqual(raw, clean)) {
      void persistSong(
        { id: selected.id, markers: clean },
        { recordUndo: false }
      );
    }
  }, [selected, markerTrimDuration, persistSong]);

  const commitMarkers = useCallback(
    async (markers: StanzaMarker[], context?: StanzaMarkersChangeContext) => {
      if (!selected) return;
      await persistSong(
        { id: selected.id, markers },
        { markerUndoBaseline: context?.dragBaseline }
      );
    },
    [persistSong, selected]
  );

  const [markerEditNotice, setMarkerEditNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!markerEditNotice) return;
    const t = window.setTimeout(() => setMarkerEditNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [markerEditNotice]);

  const { saveSegmentMetronome, saveSongMetronome } =
    useStanzaMetronomePersistence(selected ?? undefined, persistSong);

  const clearRailSegmentMetronome = useCallback(() => {
    if (!selected || !railCalibSeg) return;
    const prev = selected.metronomeBySegmentId ?? {};
    const next = { ...prev };
    delete next[railCalibSeg.id];
    void persistSong({
      id: selected.id,
      metronomeBySegmentId: Object.keys(next).length > 0 ? next : undefined,
    });
  }, [persistSong, railCalibSeg, selected]);

  const clearRailSegmentDrumPattern = useCallback(() => {
    if (!selected || !railCalibSeg) return;
    const prev = selected.drumPatternBySegmentId ?? {};
    if (!prev[railCalibSeg.id]) {
      drumPatternSave.cancel();
      return;
    }
    const next = { ...prev };
    delete next[railCalibSeg.id];
    void persistSong({
      id: selected.id,
      drumPatternBySegmentId: Object.keys(next).length > 0 ? next : undefined,
    });
    drumPatternSave.cancel();
    setDrumPatternDraft(stanzaSongDrumPattern(selected));
  }, [drumPatternSave, persistSong, railCalibSeg, selected]);

  const schedulePersistDrumPattern = useCallback(
    (pattern: string) => {
      if (!selected) return;
      const trimmed = pattern.trim();
      setDrumPatternDraft(
        trimmed.length > 0 ? trimmed : STANZA_DRUMS_DEFAULT_PATTERN
      );
      const timingScope = selected.metronomeTimingScope ?? 'song';
      // Another section's pattern may still be saving. This edit rewrites the whole map, so it
      // must include that one.
      const song = drumPatternSave.withWrites(selected);
      const save = (patch: Partial<StanzaSong>) =>
        drumPatternSave.schedule(
          { id: selected.id, ...patch },
          selected,
          persistSong
        );
      if (timingScope === 'section' && railCalibSeg) {
        const normalized =
          trimmed.length > 0 ? trimmed : STANZA_DRUMS_DEFAULT_PATTERN;
        const { [railCalibSeg.id]: own, ...others } =
          song.drumPatternBySegmentId ?? {};
        if (stanzaDrumPatternsDiffer(normalized, stanzaSongDrumPattern(song))) {
          save({
            drumPatternBySegmentId: {
              ...others,
              [railCalibSeg.id]: normalized,
            },
          });
        } else if (own) {
          save({
            drumPatternBySegmentId:
              Object.keys(others).length > 0 ? others : undefined,
          });
        } else {
          // Back to the song's pattern before the change was saved: nothing to save.
          drumPatternSave.cancel();
        }
        return;
      }
      save({ drumPattern: trimmed.length > 0 ? trimmed : undefined });
    },
    [drumPatternSave, persistSong, railCalibSeg, selected]
  );

  useEffect(() => {
    if (!selected) {
      setDrumPatternDraft(null);
      return;
    }
    const timingScope = selected.metronomeTimingScope ?? 'song';
    const target = `${selected.id}:${timingScope === 'section' ? railCalibSeg?.id : ''}`;
    if (drumDraftTargetRef.current !== target) {
      // Another song or section: save what was typed for the last one, then show this one.
      drumDraftTargetRef.current = target;
      drumPatternSave.flush();
    }
    // Any write to the song runs this, so the stored pattern may be older than the typed one.
    const song = drumPatternSave.withUnsaved(selected);
    if (timingScope === 'section' && railCalibSeg) {
      setDrumPatternDraft(
        stanzaEffectiveDrumPatternForSection(song, railCalibSeg.id).pattern
      );
      return;
    }
    setDrumPatternDraft(stanzaSongDrumPattern(song));
  }, [
    drumPatternSave,
    railCalibSeg,
    railCalibSeg?.id,
    selected?.drumPattern,
    selected?.drumPatternBySegmentId,
    selected?.id,
    selected?.metronomeTimingScope,
    selected,
  ]);

  const schedulePersistTransposeSemitones = useCallback(
    (next: number) => {
      if (!selected) return;
      const clamped = Math.max(-12, Math.min(12, next));
      setTransposeDraftSemitones(clamped);
      setTransposeInputStr(String(clamped));
      transposeSave.schedule(
        {
          id: selected.id,
          localTransposeSemitones: clamped === 0 ? undefined : clamped,
        },
        selected,
        persistSong
      );
    },
    [persistSong, selected, transposeSave]
  );

  const commitSongTitle = useCallback(
    async (nextTitle: string) => {
      if (!selected) return;
      await persistSong({ id: selected.id, title: nextTitle });
      if (selected.driveSourceFileId && !selected.ytId) {
        replaceStanzaPlaybackUrlSearchParams({
          youtubeId: null,
          driveFileId: selected.driveSourceFileId,
          driveTitle: nextTitle,
          mediaFingerprint: null,
        });
      }
    },
    [persistSong, selected]
  );

  const finishStemInlineEdit = useCallback(
    async (stemId: string, raw: string, fallbackLabel: string) => {
      if (!selectedId) return;
      const trimmed = raw.trim();
      const nextLabel = trimmed.length > 0 ? trimmed : fallbackLabel;
      setStemInlineEdit(null);
      const row = await stanzaDb.songs.get(selectedId);
      if (!row) return;
      await persistSong({
        id: row.id,
        stems: (row.stems ?? []).map((s) =>
          s.id === stemId ? { ...s, label: nextLabel } : s
        ),
      });
    },
    [persistSong, selectedId]
  );

  const reorderStemsPersist = useCallback(
    async (fromId: string, toId: string) => {
      if (!selectedId) return;
      const row = await stanzaDb.songs.get(selectedId);
      if (!row?.stems?.length) return;
      const next = reorderStemsById(row.stems, fromId, toId);
      await persistSong({ id: row.id, stems: next });
    },
    [persistSong, selectedId]
  );

  const addStemFromFile = useCallback(
    async (file: File) => {
      if (!selected) return;
      if (!isLocalMediaFileForStanza(file)) {
        setLocalUploadError(
          `Not a supported recording: ${file.name || 'unnamed file'}`
        );
        return;
      }
      const blob = new Blob([await file.arrayBuffer()], {
        type: file.type || 'audio/mpeg',
      });
      const stem: StanzaStemTrack = {
        id: crypto.randomUUID(),
        label: stanzaSongTitleFromFileName(file.name),
        localBlob: blob,
        gain: 1,
        muted: false,
      };
      await persistSong({
        id: selected.id,
        stems: [...(selected.stems ?? []), stem],
      });
    },
    [selected, persistSong]
  );

  const appendStemsFromFiles = useCallback(
    async (songId: string, files: File[]) => {
      const row = await stanzaDb.songs.get(songId);
      if (!row) return;
      const newStems: StanzaStemTrack[] = [];
      for (const file of files) {
        if (!isLocalMediaFileForStanza(file)) continue;
        const blob = new Blob([await file.arrayBuffer()], {
          type: file.type || 'audio/mpeg',
        });
        newStems.push({
          id: crypto.randomUUID(),
          label: stanzaSongTitleFromFileName(file.name),
          localBlob: blob,
          gain: 1,
          muted: false,
        });
      }
      if (newStems.length === 0) {
        setLocalUploadError(
          'No supported audio or video files to add as layers.'
        );
        return;
      }
      await persistSong({
        id: songId,
        stems: [...(row.stems ?? []), ...newStems],
      });
    },
    [persistSong]
  );

  const attachLocalPracticeAudio = useCallback(
    async (songId: string, file: File, opts?: { replaceYoutube?: boolean }) => {
      setLocalUploadError(null);
      try {
        const patch = await buildLocalPracticeAudioPatch(file);
        const row = await stanzaDb.songs.get(songId);
        if (!row) return;
        await persistSong({
          id: songId,
          ...patch,
          practiceSource: 'local',
          ...(opts?.replaceYoutube ? { ytId: null } : {}),
        });
      } catch (e) {
        setLocalUploadError(describeStanzaSaveError(e));
      }
    },
    [persistSong]
  );

  const addYoutubeSong = useCallback(async () => {
    const imp = resolveYoutubePaste(ytPaste);
    if (!imp) return;

    // Dedupe by ytId so pasting the same video on two devices doesn't create two library cards
    // pointing at the same source. Without this, Drive auto-sync would faithfully merge both
    // rows together and the user would see obvious-looking duplicates side by side.
    const existing = await stanzaDb.songs
      .where('ytId')
      .equals(imp.videoId)
      .first();
    if (existing) {
      const boot: { songId: string; seekSec?: number; rate?: number } = {
        songId: existing.id,
      };
      if (imp.seekSec != null) boot.seekSec = imp.seekSec;
      if (imp.playbackRate != null && Math.abs(imp.playbackRate - 1) > 0.0001)
        boot.rate = imp.playbackRate;
      pendingYoutubeBootstrapRef.current =
        boot.seekSec != null || boot.rate != null ? boot : null;
      // Carry forward fresh markers from the paste only when the existing row has none yet —
      // never clobber user-edited markers on a song they've been practicing.
      if (imp.markers.length > 0 && (existing.markers?.length ?? 0) === 0) {
        await stanzaDb.songs.put({
          ...existing,
          markers: ensureMarkerIds(imp.markers),
          updatedAt: Date.now(),
        });
      }
      pushStanzaPlaybackUrlSearchParams({
        youtubeId: imp.videoId,
        driveFileId: null,
        driveTitle: null,
        mediaFingerprint: null,
      });
      setSelectedId(existing.id);
      setYtPaste('');
      return;
    }

    const rowId = crypto.randomUUID();
    const boot: { songId: string; seekSec?: number; rate?: number } = {
      songId: rowId,
    };
    if (imp.seekSec != null) boot.seekSec = imp.seekSec;
    if (imp.playbackRate != null && Math.abs(imp.playbackRate - 1) > 0.0001)
      boot.rate = imp.playbackRate;
    pendingYoutubeBootstrapRef.current =
      boot.seekSec != null || boot.rate != null ? boot : null;

    const row: StanzaSong = {
      id: rowId,
      ytId: imp.videoId,
      title: `YouTube · ${imp.videoId}`,
      markers: ensureMarkerIds(imp.markers),
      stats: {},
      updatedAt: Date.now(),
    };
    await stanzaDb.songs.put(row);
    // Push a real history entry so a subsequent browser Back returns to the library hero
    // instead of leaving Stanza for whatever site preceded it.
    pushStanzaPlaybackUrlSearchParams({
      youtubeId: imp.videoId,
      driveFileId: null,
      driveTitle: null,
      mediaFingerprint: null,
    });
    setSelectedId(row.id);
    setYtPaste('');
    if (!isReplayingRef.current) {
      const id = rowId;
      const snap = structuredClone(row);
      pushUndo({
        undo: async () => {
          await stanzaDb.takes.where('songId').equals(id).delete();
          await stanzaDb.songs.delete(id);
          setSelectedId((cur) => (cur === id ? null : cur));
        },
        redo: async () => {
          await stanzaDb.songs.put(stanzaSongRestoredByUndo(snap));
          setSelectedId(id);
        },
      });
    }
    void (async () => {
      const t = await fetchYoutubeOEmbedTitle(imp.videoId);
      if (!t) return;
      await fillYoutubePlaceholderTitle(rowId, t);
    })();
  }, [ytPaste, isReplayingRef, pushUndo]);

  const addLocalSong = useCallback(
    async (file: File) => {
      setLocalUploadError(null);
      try {
        const row = await buildLocalAudioStanzaSong(file);
        const fp = row.localMediaFingerprint?.trim();
        if (fp) {
          const existing = await findStanzaSongByMediaFingerprint(fp);
          if (existing) {
            pushStanzaPlaybackUrlSearchParams(
              resolveStanzaPlaybackUrlParamsForSong(existing)
            );
            setSelectedId(existing.id);
            return;
          }
        }
        await stanzaDb.songs.put(row);
        // Push a real history entry so a subsequent browser Back returns to the library hero
        // instead of leaving Stanza for whatever site preceded it.
        pushStanzaPlaybackUrlSearchParams(
          resolveStanzaPlaybackUrlParamsForSong(row)
        );
        setSelectedId(row.id);
        if (!isReplayingRef.current) {
          const id = row.id;
          const snap = structuredClone(row);
          pushUndo({
            undo: async () => {
              await stanzaDb.takes.where('songId').equals(id).delete();
              await stanzaDb.songs.delete(id);
              setSelectedId((cur) => (cur === id ? null : cur));
            },
            redo: async () => {
              await stanzaDb.songs.put(stanzaSongRestoredByUndo(snap));
              setSelectedId(id);
            },
          });
        }
      } catch (e) {
        setLocalUploadError(describeStanzaSaveError(e));
      }
    },
    [isReplayingRef, pushUndo]
  );

  // Picks and drops stage for review; they are added on confirm (ADR 0030).
  const {
    stageSongFiles,
    saveSongFiles,
    stageStemFiles,
    panels: stagedUploadPanels,
  } = useStanzaUploadStaging({
    addLocalSong,
    addStemFromFile,
    openSongTitle: selected?.title ?? null,
  });

  /**
   * Drag-and-drop: OS files onto the Stanza surface import as a new library song, or — when a
   * piece is already open and each file's metadata duration matches the loaded track (±0.28s) —
   * attach as stem layer(s). `useStanzaFileDrop` uses capture so nested controls never block drops.
   */
  const handleDroppedAudioFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      setLocalUploadError(null);
      try {
        const sid = selectedIdRef.current;
        const refDur = durationRef.current;
        const row = sid ? await stanzaDb.songs.get(sid) : null;
        const canTryStemHeuristic = Boolean(row && refDur > 0.25);

        if (!canTryStemHeuristic) {
          saveSongFiles(files);
          return;
        }

        const eps = STANZA_STEM_DURATION_MATCH_EPS_SEC;
        const probed = await Promise.all(
          files.map(async (file) => ({
            file,
            dur: await probeFileAudioDurationSeconds(file),
          }))
        );
        const matching = probed.filter(
          (p) => p.dur != null && Math.abs(p.dur - refDur) <= eps
        );

        if (matching.length === 0) {
          saveSongFiles(files);
          return;
        }

        setStemDropConfirm({
          songId: row!.id,
          files: matching.map((m) => m.file),
          rows: matching.map((m) => ({
            name: m.file.name,
            durationSec: m.dur!,
          })),
          refSec: refDur,
          hasYoutube: Boolean(row?.ytId),
        });
      } catch (e) {
        setLocalUploadError(describeStanzaSaveError(e));
      }
    },
    [saveSongFiles]
  );

  const fileDropDisabled = Boolean(stemDropConfirm);

  const { isDragging: isFileDragging } = useStanzaFileDrop({
    onAudioFiles: handleDroppedAudioFiles,
    disabled: fileDropDisabled,
  });

  const removeSongById = useCallback(
    async (id: string) => {
      const row = await stanzaDb.songs.get(id);
      if (!row) return;
      const prevSnap = structuredClone(row);
      const prevTakes = (
        await stanzaDb.takes.where('songId').equals(id).toArray()
      ).map((t) => structuredClone(t));
      const wasSelected = selectedId === id;
      await stanzaDb.takes.where('songId').equals(id).delete();
      await stanzaDb.songs.delete(id);
      if (wasSelected) setSelectedId(null);

      // ADR 0006 — Drive deletion tombstone. When a Drive-backed row is removed, persist a
      // `driveSourceFileId` tombstone so the auto-pull merge stops re-adding it from Drive's
      // `progress.json`, the URL bootstrap stops re-importing the same `?df=` link, and other
      // devices see the deletion via the next push of the envelope's `deletedDriveSourceFileIds`.
      const driveFileId = prevSnap.driveSourceFileId?.trim();
      const youtubeVideoId = prevSnap.ytId?.trim();
      if (driveFileId) {
        addStanzaDriveTombstone(driveFileId);
        // If the current URL still points at this Drive file, strip the deep-link params so a
        // refresh doesn't fall into the bootstrap path (and so the address bar reflects reality).
        if (typeof window !== 'undefined') {
          const sp = new URLSearchParams(window.location.search);
          if (sp.get(STANZA_DRIVE_FILE_QUERY)?.trim() === driveFileId) {
            replaceStanzaPlaybackUrlSearchParams({
              youtubeId: null,
              driveFileId: null,
              driveTitle: null,
              mediaFingerprint: null,
            });
          }
        }
      }
      if (youtubeVideoId) {
        addStanzaYoutubeTombstone(youtubeVideoId);
      }

      if (!isReplayingRef.current) {
        pushUndo({
          undo: async () => {
            await stanzaDb.songs.put(stanzaSongRestoredByUndo(prevSnap));
            for (const t of prevTakes) {
              await stanzaDb.takes.put(t);
            }
            // Undoing the delete = "I didn't mean to remove this" — drop the tombstone so the
            // next sync doesn't immediately wipe the row again from another device.
            if (driveFileId) clearStanzaDriveTombstone(driveFileId);
            if (youtubeVideoId) clearStanzaYoutubeTombstone(youtubeVideoId);
            if (wasSelected) setSelectedId(prevSnap.id);
          },
          redo: async () => {
            await stanzaDb.takes.where('songId').equals(id).delete();
            await stanzaDb.songs.delete(id);
            if (driveFileId) addStanzaDriveTombstone(driveFileId);
            if (youtubeVideoId) addStanzaYoutubeTombstone(youtubeVideoId);
            if (wasSelected) setSelectedId(null);
          },
        });
      }
    },
    [selectedId, isReplayingRef, pushUndo]
  );

  /** `tickAccompaniment` and `haltAccompaniment`, which need the transport first. */
  const accompanimentRef = useRef({
    seeking: (): void => undefined,
    pausing: (): void => undefined,
  });
  const {
    syncTransposeMirrorFromMain,
    applyPlaybackRate,
    readLiveTransportTime,
    readLivePlaybackRate,
    resolvePlayheadTimeForMarkers,
    userSeekUnified,
    pauseStemAudios,
    snapStemsToMainAndPlay,
    scheduleAlignStemAudiosToMain,
    playUnified,
    pauseUnified,
    pauseAskedRef,
    onYoutubePlayerReady,
    playUnifiedRef,
    seekUnifiedRef,
    lastUserEnteredSectionIdRef,
  } = useStanzaUnifiedTransport({
    usesYoutubeTransport,
    getLocalMainMedia,
    setPlayback,
    selectedRef,
    stemCount: selected?.stems?.length ?? 0,
    ytControllerRef,
    stemAudioRefs,
    transposeMirrorRef,
    transposeStemBusRef,
    transposeStemMixPackageRef,
    playbackMixRef,
    timeRef,
    durationRef,
    playingRef,
    loopModeRef,
    effectiveSelectionSpanRef,
    segmentsRef,
    skippedBySegmentIdRef,
    seekDisplayRafRef,
    seekDisplayPendingRef,
    isYoutubeForSeekRef,
    stemWebAudioMixerEnabled,
    prepareStemMixerForPlaySync,
    finalizeStemMixerResume,
    abandonWebAudioMix,
    restoreHtmlStemVolumes,
    transposeMirrorPlaybackActive,
    transposeStemBusPlaybackActive,
    primaryMixKey,
    stemMixKey,
    accompanimentRef,
  });

  /*
   * Apply the speed AND save it.
   *
   * `applyPlaybackRate` sets the media element and React state and stops there, so every reload
   * reset the song to 1x — which reads as "the playback speed I configured is missing". Persisting
   * on change is what makes it a practice setting rather than a session accident.
   *
   * `touchUpdatedAt: false` on purpose: nudging a speed slider must not make this song look newer
   * than the same song on another device and win a sync merge against real edits made there.
   * `recordUndo: false` for the same reason a volume drag is not an undo step.
   */
  const applyAndPersistPlaybackRate = useCallback(
    (rate: number) => {
      applyPlaybackRate(rate);
      const songId = selectedRef.current?.id;
      if (!songId) return;
      void persistSong(
        { id: songId, playbackRate: clampStanzaPlaybackRate(rate) },
        { recordUndo: false, touchUpdatedAt: false }
      );
    },
    [applyPlaybackRate, persistSong]
  );

  /*
   * Restore the saved speed when a song loads.
   *
   * Persisting without this would be worse than not persisting at all: the value would sit in the
   * database looking correct while the app kept playing at 1x. Keyed on the song id so switching
   * songs re-applies, and it deliberately does NOT depend on the live rate — that would fight the
   * user mid-adjustment.
   */
  const restoredRateForSongRef = useRef<string | null>(null);
  useEffect(() => {
    const song = selected;
    if (!song) {
      restoredRateForSongRef.current = null;
      return;
    }
    if (restoredRateForSongRef.current === song.id) return;
    restoredRateForSongRef.current = song.id;
    const saved = song.playbackRate;
    if (saved == null) return;
    const clamped = clampStanzaPlaybackRate(saved);
    if (Math.abs(clamped - 1) < 0.0001) return;
    applyPlaybackRate(clamped);
  }, [selected, applyPlaybackRate]);

  const setPracticeSource = useCallback(
    async (source: StanzaPracticeSource) => {
      if (!selected || source === practiceSource) return;
      pauseUnified();
      setPlayback((p) => ({ ...p, isPlaying: false }));
      await persistSong({ id: selected.id, practiceSource: source });
    },
    [persistSong, practiceSource, selected, pauseUnified]
  );

  useEffect(() => {
    if (!selected || !practiceSource) {
      prevPracticeSourceRef.current = practiceSource;
      return;
    }
    const prev = prevPracticeSourceRef.current;
    prevPracticeSourceRef.current = practiceSource;
    if (prev == null || prev === practiceSource) return;

    const t = timeRef.current;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      const el = getLocalMainMedia();
      const fd = el ? readBestKnownMediaDurationSec(el) : null;
      const sticky = resolveStickyTransportDurationSec({
        previousDurationSec: durationRef.current,
        elementDurationSec: fd,
        knownHorizonSec: knownHorizonSecRef.current,
      });
      const d = sticky > 0 ? sticky : durationRef.current;
      const clamped = resolvePracticeSourceSwitchSeek({
        previousTime: t,
        destinationDurationSec: d > 0 ? d : null,
        timeEps: STANZA_TIME_EPS,
      });
      seekUnifiedRef.current(clamped, { flushPlaybackState: true });
      setPlayback((p) => ({
        ...p,
        currentTime: clamped,
        isPlaying: false,
        duration: resolveStickyTransportDurationSec({
          previousDurationSec: p.duration,
          elementDurationSec: fd,
          knownHorizonSec: knownHorizonSecRef.current,
        }),
      }));
    };

    const id = window.requestAnimationFrame(() =>
      window.requestAnimationFrame(run)
    );
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(id);
    };
  }, [practiceSource, selected, getLocalMainMedia, seekUnifiedRef]);

  const { confirm: confirmRemoveAudio, dialog: confirmRemoveAudioDialog } =
    useLabsConfirm();
  const removeUploadedPracticeAudio = useCallback(async () => {
    if (!selected?.localAudioBlob) return;
    if (
      !(await confirmRemoveAudio({
        title: 'Remove the uploaded file from this song?',
        message: 'YouTube playback and your sections stay.',
        confirmLabel: 'Remove',
      }))
    ) {
      return;
    }
    // Before the write: by the time it lands, another song may be open and playing.
    pauseUnified();
    setPlayback((p) => ({ ...p, isPlaying: false }));
    const undoStackGeneration = undoStackGenerationRef.current;
    const saved = await updateStanzaSongRow(
      selected.id,
      (row) =>
        row.localAudioBlob
          ? stanzaSongAfterRemovingUploadedPracticeAudio(row)
          : row
    ).catch((e: unknown) => {
      setLocalUploadError(
        describeStanzaSaveError(e, "Couldn't remove the file. Try again.")
      );
      return null;
    });
    if (!saved?.prev.localAudioBlob) return;
    const prevSnap = structuredClone(saved.prev);
    const { next } = saved;
    // As in `persistSong`: closing the song cleared its undo steps, this one included.
    if (
      !isReplayingRef.current &&
      undoStackGenerationRef.current === undoStackGeneration
    ) {
      pushUndo({
        undo: async () => {
          await stanzaDb.songs.put(stanzaSongRestoredByUndo(prevSnap));
        },
        redo: async () => {
          await stanzaDb.songs.put(stanzaSongRestoredByUndo(next));
        },
      });
    }
  }, [confirmRemoveAudio, isReplayingRef, pauseUnified, pushUndo, selected]);

  const getTime = useCallback(() => {
    if (playingRef.current) {
      return readLiveTransportTime();
    }
    return timeRef.current;
  }, [readLiveTransportTime]);

  const skippedBySegmentId = selected?.skippedBySegmentId;
  const hasAnySkippedSection = useMemo(
    () =>
      Boolean(skippedBySegmentId && Object.keys(skippedBySegmentId).length > 0),
    [skippedBySegmentId]
  );

  // Refs that mirror frequently-changing values consumed by the playback RAF.
  // Without these, every Dexie write to `selected` would change
  // `skippedBySegmentId` / etc. references, tearing down and re-establishing
  // the RAF every render. Mirroring on each render lets us register the RAF
  // once and read live values inside the tick. (`segmentsRef`,
  // `effectiveSelectionSpanRef`, `loopModeRef` are mirrored earlier in this
  // component for the same reason.)
  skippedBySegmentIdRef.current = skippedBySegmentId;
  const hasAnySkippedSectionRef = useRef(hasAnySkippedSection);
  hasAnySkippedSectionRef.current = hasAnySkippedSection;
  const isYoutubeRef = useRef(usesYoutubeTransport);
  isYoutubeRef.current = usesYoutubeTransport;
  const pauseStemAudiosRef = useRef(pauseStemAudios);
  pauseStemAudiosRef.current = pauseStemAudios;

  const ytBufferingRef = useRef(false);
  /** What YouTube last said, ahead of the render that shows it. */
  const ytPlayingRef = useRef(false);
  const isMediaLoading = useCallback(
    () =>
      usesYoutubeTransport && (ytControllerRef.current?.isLoading() ?? false),
    [usesYoutubeTransport]
  );
  const isMediaSeeking = useCallback(
    () => !usesYoutubeTransport && (getLocalMainMedia()?.seeking ?? false),
    [getLocalMainMedia, usesYoutubeTransport]
  );
  /** The element's own length: `durationRef` can grow with the playhead, and would then end it here. */
  const readSongEnd = useCallback(
    () =>
      usesYoutubeTransport
        ? durationRef.current
        : getLocalMainMedia()?.duration,
    [getLocalMainMedia, usesYoutubeTransport]
  );

  const transportLoopRefsRef = useRef<UseStanzaTransportLoopRefs>(null!);
  const transposeMirrorStopRef = useRef<(() => void) | null>(null);
  const transposeStemBusStopRef = useRef<(() => void) | null>(null);
  transposeMirrorStopRef.current = () => {
    transposeMirrorRef.current?.stop();
  };
  transposeStemBusStopRef.current = () => {
    transposeStemBusRef.current?.stop();
  };
  transportLoopRefsRef.current = {
    playingRef,
    pauseAskedRef,
    timeRef,
    durationRef,
    knownHorizonSecRef,
    loopModeRef,
    effectiveSelectionSpanRef,
    segmentsRef,
    skippedBySegmentIdRef,
    hasAnySkippedSectionRef,
    isYoutubeRef,
    ytBufferingRef,
    lastUserEnteredSectionIdRef,
    seekUnifiedRef,
    playUnifiedRef,
    pauseStemAudiosRef,
    ytControllerRef,
    transposeMirrorStopRef,
    transposeStemBusStopRef,
  };

  const { handleLoopAtMediaEnd, handleLocalMediaEnded } =
    useStanzaTransportLoop({
      refsRef: transportLoopRefsRef,
      readLiveTransportTime,
      getLocalMainMedia,
      setPlayback,
    });

  useStanzaPlaybackWakeLock(playback.isPlaying);

  /*
   * Practice-time accumulation is OFF.
   *
   * The progress-tracking feature (per-section focus time, "last practiced", the "Not started"
   * library caption) was never vetted and never used, but the tracker still wrote to Dexie every
   * 15s and synced the result to Drive, where `stats` is union-merged and never pruned — so it grew
   * without bound in `progress.json` and orphaned a key on every section split.
   *
   * The stored `stats` field is deliberately LEFT IN PLACE and simply unread: removing the data
   * would be irreversible, and nothing now writes to it. Re-enable by restoring this call.
   */

  const addMarkerAtCurrentTime = useCallback(() => {
    if (!selected) return;
    const d = playback.duration;
    if (!(d > 0)) return;
    const at = resolvePlayheadTimeForMarkers();
    const existing = ensureMarkerIds(selected.markers ?? []);
    if (!canPlaceMarkerAtTime(at, existing, d)) {
      setMarkerEditNotice(
        'A split already exists near the playhead. Scrub elsewhere or drag the nearby boundary.'
      );
      return;
    }
    const n = existing.length + 1;
    const markers = [
      ...existing,
      { id: crypto.randomUUID(), time: at, label: `Marker ${n}` },
    ];
    void persistSong({ id: selected.id, markers });
  }, [resolvePlayheadTimeForMarkers, playback.duration, persistSong, selected]);

  const applySuggestedSectionMarkers = useCallback(
    (incoming: StanzaMarker[]) => {
      if (!selected) return;
      const d = playback.duration;
      if (!(d > 0)) return;
      const existing = ensureMarkerIds(selected.markers ?? []);
      const merged = [...existing];
      for (const marker of incoming) {
        if (!canPlaceMarkerAtTime(marker.time, merged, d)) continue;
        merged.push(marker);
      }
      merged.sort((a, b) => a.time - b.time);
      void persistSong({ id: selected.id, markers: ensureMarkerIds(merged) });
    },
    [persistSong, playback.duration, selected]
  );

  const handleSelectSegments = useCallback(
    (i: number, event: React.MouseEvent) => {
      const seg = segments[i];
      if (!seg) return;
      setLastClickedSegmentIndex(i);
      if (event.shiftKey) {
        const anchor = segmentSelectionAnchor ?? i;
        const lo = Math.min(anchor, i);
        const hi = Math.max(anchor, i);
        setSelectedSegmentIndices(
          Array.from({ length: hi - lo + 1 }, (_, k) => lo + k)
        );
      } else {
        setSegmentSelectionAnchor(i);
        setSelectedSegmentIndices([i]);
        userSeekUnified(seg.start);
      }
    },
    [segmentSelectionAnchor, segments, userSeekUnified]
  );

  const practiceRandomSection = useCallback(() => {
    const segs = segmentsRef.current;
    const idx = pickRandomSectionIndex(segs.length);
    if (idx == null) return;
    const seg = segs[idx];
    if (!seg) return;
    setLastClickedSegmentIndex(idx);
    setSegmentSelectionAnchor(idx);
    setSelectedSegmentIndices([idx]);
    lastUserEnteredSectionIdRef.current = seg.id;
    userSeekUnified(seg.start, { flushPlaybackState: true });
    requestAnimationFrame(() => playUnifiedRef.current());
  }, [userSeekUnified, lastUserEnteredSectionIdRef, playUnifiedRef]);

  const clearSegmentSelection = useCallback(() => {
    setSelectedSegmentIndices([]);
    setSegmentSelectionAnchor(null);
    // Also release the calibration rail. Without this the rail keeps editing the section you just
    // deselected, with no way back short of switching songs — the reported dead end.
    setLastClickedSegmentIndex(null);
    setSectionSelectionExtend({ startDelta: 0, endDelta: 0 });
    setLoopMode((m) => (m === 'loopSelection' ? 'through' : m));
  }, []);

  /** Loop selection without a span is invalid — fall back to play-through. */
  useEffect(() => {
    if (selectedSegmentIndices.length === 0 && loopMode === 'loopSelection') {
      setLoopMode('through');
    }
  }, [loopMode, selectedSegmentIndices.length]);

  const nudgeSectionSelectionExtend = useCallback(
    (axis: 'start' | 'end', deltaSec: number) => {
      setSectionSelectionExtend((prev) =>
        axis === 'start'
          ? { ...prev, startDelta: prev.startDelta + deltaSec }
          : { ...prev, endDelta: prev.endDelta + deltaSec }
      );
    },
    []
  );

  const applyMusicalSelectionPad = useCallback(() => {
    const pad = suggestMusicalLoopPadSec(
      selectedSegmentIndices,
      segments,
      selected?.metronomeBySegmentId,
      selected?.metronomeSongCalibration
    );
    setSectionSelectionExtend((prev) => ({
      startDelta: prev.startDelta - pad,
      endDelta: prev.endDelta + pad,
    }));
  }, [
    selected?.metronomeBySegmentId,
    selected?.metronomeSongCalibration,
    selectedSegmentIndices,
    segments,
  ]);

  const selectionSpanBeatDeltaSec = useMemo(() => {
    const bpm = effectiveBpmForSelectedSpan(
      selectedSegmentIndices,
      segments,
      selected?.metronomeBySegmentId,
      selected?.metronomeSongCalibration
    );
    return 60 / bpm;
  }, [
    selected?.metronomeBySegmentId,
    selected?.metronomeSongCalibration,
    selectedSegmentIndices,
    segments,
  ]);

  const snapHoveredSectionBoundariesToBeat = useCallback(
    (segmentIndex: number) => {
      if (!selected || !(playback.duration > 0)) return;
      const result = snapSegmentBoundaryMarkersToBeats(
        segmentIndex,
        segments,
        selected.markers ?? [],
        playback.duration,
        selected.metronomeBySegmentId,
        selected.metronomeSongCalibration
      );
      if (!result) return;
      // Apply markers + (when present) the re-anchored section calibration in a
      // single Dexie write so the rail's BPM grid and the timeline never disagree
      // mid-frame.
      const patch: Partial<StanzaSong> & Pick<StanzaSong, 'id'> = {
        id: selected.id,
        markers: result.markers,
      };
      if (result.updatedSegmentCalibration) {
        const upd = result.updatedSegmentCalibration;
        patch.metronomeBySegmentId = {
          ...(selected.metronomeBySegmentId ?? {}),
          [upd.segmentId]: upd.calibration,
        };
      }
      void persistSong(patch);
    },
    [persistSong, playback.duration, segments, selected]
  );

  const resetSectionSelectionExtend = useCallback(() => {
    setSectionSelectionExtend({ startDelta: 0, endDelta: 0 });
  }, []);

  const selectionCommitControl = useMemo(() => {
    if (
      !selected ||
      !segmentSelectionLoopHull ||
      !effectiveSelectionSpan ||
      selectedSegmentIndices.length === 0
    ) {
      return null;
    }
    const h = segmentSelectionLoopHull;
    const e = effectiveSelectionSpan;
    const hasNonZeroExtend =
      Math.abs(sectionSelectionExtend.startDelta) > 1e-9 ||
      Math.abs(sectionSelectionExtend.endDelta) > 1e-9;
    const differs =
      Math.abs(e.start - h.start) > STANZA_TIME_EPS ||
      Math.abs(e.end - h.end) > STANZA_TIME_EPS;
    const preview = commitSelectionSpanToHullBoundaryMarkers(
      selected.markers ?? [],
      playback.duration,
      h,
      e
    );
    const needsNudge = !hasNonZeroExtend && !differs;
    if (needsNudge) {
      return {
        disabled: true,
        title:
          'Adjust the selection span first using Edit selection (pad or nudge Start/End). Then this resizes the section to match.',
      };
    }
    if (preview == null) {
      return {
        disabled: true,
        title:
          "Can't resize: the new boundaries would overlap another split or the track end. Try a smaller selection span.",
      };
    }
    return {
      disabled: false,
      title:
        'Resize the selected sections so their outer edges match the selection span (including padding). Inner splits stay put.',
    };
  }, [
    effectiveSelectionSpan,
    playback.duration,
    sectionSelectionExtend,
    segmentSelectionLoopHull,
    selected,
    selectedSegmentIndices.length,
  ]);

  const commitSelectionSpanToSectionBoundaries = useCallback(() => {
    if (!selected || !segmentSelectionLoopHull || !effectiveSelectionSpan)
      return;
    const next = commitSelectionSpanToHullBoundaryMarkers(
      selected.markers ?? [],
      playback.duration,
      segmentSelectionLoopHull,
      effectiveSelectionSpan
    );
    if (next) {
      void persistSong({ id: selected.id, markers: next });
      setSectionSelectionExtend({ startDelta: 0, endDelta: 0 });
    }
  }, [
    effectiveSelectionSpan,
    persistSong,
    playback.duration,
    segmentSelectionLoopHull,
    selected,
  ]);

  const onLoopModeChange = useCallback(
    (m: StanzaPlaybackLoopMode) => {
      setLoopMode(m);
      if (m === 'loopSelection' && segments.length > 0) {
        setSelectedSegmentIndices((prev) => {
          if (prev.length > 0) return prev;
          const idx = findSegmentIndexAtTime(segments, timeRef.current) ?? 0;
          return [idx];
        });
      }
    },
    [segments]
  );

  const deleteMarkerById = useCallback(
    (markerId: string) => {
      if (!selected) return;
      void persistSong({
        id: selected.id,
        markers: ensureMarkerIds(selected.markers ?? []).filter(
          (m) => m.id !== markerId
        ),
      });
    },
    [persistSong, selected]
  );

  const joinSelectedContiguousSections = useCallback(() => {
    if (!selected || !areContiguousSegmentIndices(selectedSegmentIndices))
      return;
    const d = playback.duration;
    if (!(d > 0)) return;
    const markers = ensureMarkerIds(selected.markers ?? []);
    const sorted = [...new Set(selectedSegmentIndices)].sort((a, b) => a - b);
    const i0 = sorted[0]!;
    const i1 = sorted[sorted.length - 1]!;
    if (i1 <= i0) return;
    const eps = STANZA_TIME_EPS * 3;
    const removeIds = new Set<string>();
    for (let k = i0; k < i1; k++) {
      const boundary = segments[k + 1]?.start;
      if (boundary == null) continue;
      for (const m of markers) {
        if (m.id && Math.abs(m.time - boundary) < eps) removeIds.add(m.id);
      }
    }
    const next = markers.filter((m) => m.id && !removeIds.has(m.id));
    void persistSong({ id: selected.id, markers: next });
    setSelectedSegmentIndices([i0]);
    setSegmentSelectionAnchor(i0);
  }, [
    persistSong,
    playback.duration,
    segments,
    selected,
    selectedSegmentIndices,
  ]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest('input, textarea, [contenteditable="true"], button'))
        return;
      if (selectedSegmentIndices.length === 0) return;
      const d = playback.duration;
      if (!(d > 0)) return;
      const i = Math.min(...selectedSegmentIndices);
      const seg = segments[i];
      if (!seg) return;
      const m = deletableBoundaryMarkerAtTime(
        seg.start,
        ensureMarkerIds(selected.markers ?? []),
        d
      );
      if (!m?.id) return;
      e.preventDefault();
      const next = ensureMarkerIds(selected.markers ?? []).filter(
        (x) => x.id !== m.id
      );
      void persistSong({ id: selected.id, markers: next });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [
    persistSong,
    playback.duration,
    segments,
    selected,
    selectedSegmentIndices,
  ]);

  const renameSectionFromLabel = useCallback(
    (segmentIndex: number, label: string) => {
      if (!selected) return;
      const seg = segments[segmentIndex];
      if (!seg) return;
      const trimmed = label.trim();
      if (!trimmed || trimmed === seg.label) return;
      const d = playback.duration;
      const sorted = sanitizeStanzaMarkers(
        [...ensureMarkerIds(selected.markers ?? [])].sort(
          (a, b) => a.time - b.time
        ),
        d
      );
      const at = sorted.find(
        (m) => Math.abs(m.time - seg.start) < STANZA_TIME_EPS
      );
      if (at) {
        void persistSong({
          id: selected.id,
          markers: sorted.map((m) =>
            m.id === at.id ? { ...m, label: trimmed } : m
          ),
        });
        return;
      }
      if (seg.start < STANZA_TIME_EPS) {
        // First section has no interior start marker; only persist a custom label at 0:00.
        void persistSong({
          id: selected.id,
          markers: [
            { id: crypto.randomUUID(), time: 0, label: trimmed },
            ...sorted,
          ],
        });
        return;
      }
      void persistSong({
        id: selected.id,
        markers: [
          ...sorted,
          { id: crypto.randomUUID(), time: seg.start, label: trimmed },
        ].sort((a, b) => a.time - b.time),
      });
    },
    [persistSong, playback.duration, selected, segments]
  );

  /** Drop orphaned skip flags when section ids change (duration / dual-source layout). */
  useEffect(() => {
    if (!selected) return;
    const pruned = pruneStanzaSkippedBySegmentId(
      selected.skippedBySegmentId,
      segments
    );
    if (stanzaSkippedMapsEqual(pruned, selected.skippedBySegmentId)) return;
    void persistSong(
      { id: selected.id, skippedBySegmentId: pruned },
      { recordUndo: false }
    );
  }, [persistSong, segments, selected]);

  /**
   * Toggle "skip during playback" for a section. Stored as a sparse
   * `{ [segmentId]: true }` map so the on-disk record only carries skipped
   * sections (not all sections); deleting from the map keeps the JSON small
   * after Drive backup. Section ids are stable across marker drags (see
   * ADR 0008), so a skip flag survives boundary tweaks.
   */
  const setSegmentSkipped = useCallback(
    (segmentId: string, next: boolean) => {
      if (!selected) return;
      const prev = selected.skippedBySegmentId ?? {};
      const isCurrentlySkipped = prev[segmentId] === true;
      if (next === isCurrentlySkipped) return;
      let nextMap: Record<string, true> | undefined;
      if (next) {
        nextMap = { ...prev, [segmentId]: true };
      } else {
        const { [segmentId]: _drop, ...rest } = prev;
        void _drop;
        nextMap = Object.keys(rest).length > 0 ? rest : undefined;
      }
      void persistSong({ id: selected.id, skippedBySegmentId: nextMap });
    },
    [persistSong, selected]
  );

  const skipToLoopStart = useCallback(() => {
    const target = resolveStanzaSkipTarget('start', {
      focus: playbackFocus,
      duration: durationRef.current,
      segments,
      skipped: selected?.skippedBySegmentId,
    });
    if (target != null) userSeekUnified(target);
  }, [playbackFocus, segments, selected?.skippedBySegmentId, userSeekUnified]);

  const skipToLoopEnd = useCallback(() => {
    const target = resolveStanzaSkipTarget('end', {
      focus: playbackFocus,
      duration: durationRef.current,
      segments,
      skipped: selected?.skippedBySegmentId,
    });
    if (target != null) userSeekUnified(target);
  }, [playbackFocus, segments, selected?.skippedBySegmentId, userSeekUnified]);

  const metronomeEnabledForPlayback =
    Boolean(selected?.metronomeEnabled) ||
    stanzaBeatAnalysisModalOpen ||
    stanzaTapMetronomePreviewActive;

  const timingGridSource = useMemo(() => {
    const songCal = selected?.metronomeSongCalibration;
    // The check is about the whole song's saved tempo, whatever section or rail edit is in play.
    if (checkingBeat && songCal)
      return { bpm: songCal.bpm, anchor: songCal.anchorMediaTime };
    const r = resolveStanzaMetronomeGridSync({
      playbackSeg: playbackMetSeg,
      songCal: selected?.metronomeSongCalibration,
      segmentCal: playbackMetCal,
      railLive: railLiveTiming,
      railFocusSegmentId: railCalibSeg?.id ?? null,
    });
    return { bpm: r.bpm, anchor: r.anchor };
  }, [
    selected?.metronomeSongCalibration,
    playbackMetSeg,
    playbackMetCal,
    railLiveTiming,
    railCalibSeg?.id,
    checkingBeat,
  ]);

  const metronomeSyncSource = useMemo(() => {
    if (!metronomeEnabledForPlayback) {
      return { bpm: undefined, anchor: undefined };
    }
    return timingGridSource;
  }, [metronomeEnabledForPlayback, timingGridSource]);

  /**
   * The beat lane edits whichever calibration produced the grid that is playing: the section's
   * override when it has one, else the whole-song timing. Shown only with the metronome on, the
   * one context where lining up Beat 1 matters.
   */
  const beatLaneTarget = useMemo(() => {
    if (!selected || !metronomeEnabledForPlayback) return null;
    const { bpm, anchor } = timingGridSource;
    if (bpm == null || !(bpm > 0) || anchor == null || !Number.isFinite(anchor))
      return null;
    // A whole-song edit in the rail is what plays, so it is what the lane edits: pairing its tempo
    // with the section's calibration saved the song's BPM over the section's own.
    const songPlays =
      checkingBeat ||
      railLiveTiming?.segmentId === STANZA_SONG_METRONOME_LIVE_ID;
    if (
      !songPlays &&
      playbackMetSeg &&
      playbackMetCal &&
      playbackMetCal.bpm > 0
    ) {
      return {
        segment: playbackMetSeg,
        cal: playbackMetCal,
        bpm,
        anchor,
        scopeStart: playbackMetSeg.start,
      };
    }
    const songCal = selected.metronomeSongCalibration;
    if (songCal && songCal.bpm > 0)
      return { segment: null, cal: songCal, bpm, anchor, scopeStart: 0 };
    return null;
  }, [
    metronomeEnabledForPlayback,
    playbackMetCal,
    playbackMetSeg,
    selected,
    timingGridSource,
    checkingBeat,
    railLiveTiming?.segmentId,
  ]);

  const beatLaneEnvelope = useStanzaOnsetEnvelope(
    practiceSource === 'local' ? selected?.localAudioBlob : undefined,
    beatLaneTarget != null
  );

  const previewBeatLaneAnchor = useCallback(
    (anchorMediaTime: number) => {
      if (!beatLaneTarget) return;
      setRailLiveTiming({
        segmentId: beatLaneTarget.segment?.id ?? STANZA_SONG_METRONOME_LIVE_ID,
        bpm: beatLaneTarget.bpm,
        anchorMediaTime,
      });
    },
    [beatLaneTarget]
  );

  const commitBeatGrid = useCallback(
    (
      anchorMediaTime: number,
      change: { bpm?: number; beatOneSet?: boolean } = {}
    ) => {
      if (!beatLaneTarget) return null;
      // No preview here: the lane then shows the saved anchor, never one an undo cannot reach yet.
      // A drag has already previewed its anchor; it is cleared below once the save lands.
      const { segment, cal, scopeStart } = beatLaneTarget;
      const bpm = roundStanzaBpm(change.bpm ?? beatLaneTarget.bpm);
      const anchor = normalizeBeatOneAnchor(anchorMediaTime, bpm, scopeStart);
      // Moving Beat 1 does not change where the tempo came from: keep `source`, so a detected
      // tempo nudged into phase is not mistaken for a tapped one (the tempo eval trusts 'tap').
      const next = {
        ...buildStanzaSegmentCalibration({
          segmentStart: scopeStart,
          bpm,
          firstBeatOffsetSec: anchor - scopeStart,
          source: cal.source,
          confidence: cal.confidence,
          analyzedAt: cal.analyzedAt,
        }),
        ...(cal.beatOneUnset && !change.beatOneSet
          ? { beatOneUnset: true as const }
          : {}),
      };
      const saved = segment
        ? saveSegmentMetronome(segment.id, next)
        : saveSongMetronome(next);
      // Once saved, the calibration carries this anchor: drop the preview, or it would keep
      // overriding the saved value — and an undo would change the database but not the click.
      void Promise.resolve(saved).then(() =>
        setRailLiveTiming((live) =>
          live != null &&
          (change.bpm != null || live.anchorMediaTime === anchorMediaTime)
            ? null
            : live
        )
      );
      return { bpm, anchorSec: next.anchorMediaTime };
    },
    [beatLaneTarget, saveSegmentMetronome, saveSongMetronome]
  );

  const commitBeatLaneAnchor = useCallback(
    (anchorMediaTime: number) => {
      commitBeatGrid(anchorMediaTime);
    },
    [commitBeatGrid]
  );
  const setBeatOneAt = useCallback(
    (anchorMediaTime: number) => {
      commitBeatGrid(anchorMediaTime, { beatOneSet: true });
    },
    [commitBeatGrid]
  );
  const beatOneUnset = beatLaneTarget?.cal.beatOneUnset === true;

  const metronomeUserGain = stanzaSanitizeLinearBusGain(
    mixMetronomeGainDraft ?? selected?.metronomeGain,
    1
  );
  const metronomeUserMuted = selected?.metronomeMuted === true;
  const {
    preferences: stanzaMetronomePreferences,
    setPreferences: setStanzaMetronomePreferences,
  } = useMetronomePreferences({
    storageKey: 'stanza-metronome-prefs',
    timeSignature: { numerator: 4, denominator: 4 },
  });
  /**
   * The Mix "Metronome" slider and the metronome panel's "Overall volume" are ONE control shown in
   * two places, not two controls.
   *
   * They used to be independent values that `applyMetronomeBusGain` MULTIPLIED together
   * (`mixGain × masterVolume`). Since `masterVolume` defaults to 50, a Mix slider at 100 actually
   * played at 50%, and moving either slider changed the level by an amount neither slider showed.
   * Both now read and write the per-song `metronomeGain`, and the gain is applied exactly once.
   */
  const metronomePanelPreferences = useMemo(
    () => ({
      ...stanzaMetronomePreferences,
      masterVolume: Math.round(metronomeUserGain * 100),
    }),
    [stanzaMetronomePreferences, metronomeUserGain]
  );

  const handleMetronomePreferencesChange = useCallback(
    (next: typeof stanzaMetronomePreferences) => {
      const nextGain = Math.max(0, Math.min(1, next.masterVolume / 100));
      if (selected && Math.abs(nextGain - metronomeUserGain) > 0.001) {
        setMixMetronomeGainDraft(nextGain);
        void persistSong({ id: selected.id, metronomeGain: nextGain });
      }
      // Keep every other preference (subdivisions, sounds, mutes) in its own store; only the
      // overall level is shared with the Mix slider.
      setStanzaMetronomePreferences({
        ...next,
        masterVolume: stanzaMetronomePreferences.masterVolume,
      });
    },
    [
      selected,
      metronomeUserGain,
      persistSong,
      setMixMetronomeGainDraft,
      setStanzaMetronomePreferences,
      stanzaMetronomePreferences,
    ]
  );

  /** The check plays plain beats at full level, whatever is saved: the question is where they land. */
  const heardMetronomePreferences = useMemo(
    () =>
      checkingBeat
        ? {
            ...metronomePanelPreferences,
            masterVolume: 100,
            masterMuted: false,
            subdivisionLevel: 1 as const,
            sourceEnabled: { click: true, voice: false, drum: false },
            subdivisionVolumes: {
              ...metronomePanelPreferences.subdivisionVolumes,
              accent: 1,
              quarter: 1,
            },
            levelChannelMutes: [],
            channelClickMutes: [],
          }
        : metronomePanelPreferences,
    [checkingBeat, metronomePanelPreferences]
  );
  const metronomeClickStyle = useMemo(
    () => ({ bright: true, accentBeatOne: !beatOneUnset && !checkingBeat }),
    [beatOneUnset, checkingBeat]
  );

  const stanzaMetronomeReadiness = useStanzaMetronomeSync({
    enabled: Boolean(
      metronomeEnabledForPlayback &&
      metronomeSyncSource.bpm != null &&
      metronomeSyncSource.bpm > 0
    ),
    // The tempo arrives a database read after the song; the click sample need not wait for it.
    preload: metronomeEnabledForPlayback,
    bpm: metronomeSyncSource.bpm,
    anchorMediaTime: metronomeSyncSource.anchor,
    // Not `getTime`: that is a stored playhead until `isPlaying` renders, and the cue ticks before.
    getMediaTime: readLiveTransportTime,
    getPlaybackRate: readLivePlaybackRate,
    isMediaLoading,
    isMediaSeeking,
    getSongEnd: readSongEnd,
    getLoopEnd: readAccompanimentLoopEnd,
    isPlaying: playback.isPlaying,
    audioEnabled: true,
    // `metronomePanelPreferences.masterVolume` already carries the user's level, so the bus gain
    // is identity here — applying it again is the double-multiply this replaced.
    gain: 1,
    muted:
      (metronomeUserMuted && !checkingBeat) ||
      stanzaTapMetronomeTapActive ||
      stanzaListening,
    preferences: heardMetronomePreferences,
    clickStyle: metronomeClickStyle,
  });

  /**
   * Linear drums level 0–1 (default 0.7). The shared `DrumAccompaniment` consumes 0–100, so we
   * scale at the boundary. Sliding the Mix slider updates this immediately via a draft, and the
   * persisted value is what we hand the drum component.
   */
  const drumsUserGain = stanzaSanitizeLinearBusGain(
    mixDrumsGainDraft ?? selected?.drumsGain,
    0.7
  );
  const drumsUserMuted = selected?.drumsMuted === true;
  /**
   * Drums follow the same BPM + Beat 1 grid as the metronome calibration, but audible playback
   * is gated only by `drumsEnabled` and transport (not the metronome toggle). Without calibration
   * we fall back to {@link STANZA_DRUMS_DEFAULT_BPM} and anchor 0 so sounds still play.
   */
  const drumsHasGrid =
    timingGridSource.bpm != null &&
    timingGridSource.bpm > 0 &&
    timingGridSource.anchor != null &&
    Number.isFinite(timingGridSource.anchor);
  const drumsBpm =
    timingGridSource.bpm && timingGridSource.bpm > 0
      ? timingGridSource.bpm
      : STANZA_DRUMS_DEFAULT_BPM;
  const drumsAnchorMediaTime = drumsHasGrid
    ? (timingGridSource.anchor as number)
    : 0;
  const drumsPlaybackPattern = useMemo(() => {
    if (!selected) return STANZA_DRUMS_DEFAULT_PATTERN;
    if (playbackMetSeg) {
      return stanzaEffectiveDrumPatternForSection(selected, playbackMetSeg.id)
        .pattern;
    }
    return stanzaSongDrumPattern(selected);
  }, [playbackMetSeg, selected]);

  const practiceTimingScope = selected?.metronomeTimingScope ?? 'song';
  const railSectionHasCustomDrums =
    selected && railCalibSeg
      ? stanzaSectionHasCustomDrumPattern(
          railCalibSeg.id,
          selected.drumPatternBySegmentId
        )
      : false;
  const drumInheritanceMode =
    selected && railCalibSeg
      ? resolveStanzaDrumInheritanceMode({
          timingScope: practiceTimingScope,
          segmentId: railCalibSeg.id,
          song: selected,
        })
      : 'direct';

  const drumsActuallyPlaying = Boolean(
    selected?.drumsEnabled &&
    playback.isPlaying &&
    !drumsUserMuted &&
    // Silence the groove during tap-tempo count-in/tapping (metronome clicks are muted too).
    !stanzaTapMetronomeTapActive &&
    !stanzaListening &&
    !checkingBeat
  );

  /**
   * ONE long-lived drum scheduler for the session.
   *
   * This used to be a `useMemo` keyed on bpm / anchor / isPlaying, with no cleanup — and
   * `createMediaTimelineDrumScheduler` mints an `AudioPlayer` and therefore an `AudioContext`.
   * `drumsActuallyPlaying` flips on every play and pause, and `drumsAnchorMediaTime` changes at
   * every section boundary, so looping a section leaked one AudioContext plus a full set of
   * decoded samples PER WRAP, none of them ever released. Browsers cap contexts per document and
   * then throw; before that the memory climbs. That is the "crashes after a while of looping"
   * report, and it is the same shape as the Encore playback OOM that produced ADR 0025.
   *
   * The options object is mutated in place instead — the scheduler reads `opts.*` at tick time —
   * so retuning tempo or anchor never re-mints hardware.
   */
  const drumSchedulerOptsRef = useRef({
    bpm: drumsBpm,
    timeSignature: STANZA_DRUMS_DEFAULT_TIME_SIGNATURE,
    anchorMediaTime: drumsAnchorMediaTime,
    getMediaTime: readLiveTransportTime,
    getPlaybackRate: readLivePlaybackRate,
    isMediaLoading,
    isMediaSeeking,
    getSongEnd: readSongEnd,
    getLoopEnd: readAccompanimentLoopEnd,
    isPlaying: drumsActuallyPlaying,
  });
  drumSchedulerOptsRef.current.bpm = drumsBpm;
  drumSchedulerOptsRef.current.anchorMediaTime = drumsAnchorMediaTime;
  drumSchedulerOptsRef.current.getMediaTime = readLiveTransportTime;
  drumSchedulerOptsRef.current.getPlaybackRate = readLivePlaybackRate;
  drumSchedulerOptsRef.current.isMediaLoading = isMediaLoading;
  drumSchedulerOptsRef.current.isMediaSeeking = isMediaSeeking;
  drumSchedulerOptsRef.current.getSongEnd = readSongEnd;
  drumSchedulerOptsRef.current.isPlaying = drumsActuallyPlaying;

  const stanzaDrumScheduler = useMemo(
    () => createMediaTimelineDrumScheduler(drumSchedulerOptsRef.current),
    []
  );

  // Start/stop the driver when playback state changes, without recreating the scheduler.
  useEffect(() => {
    // Rendered: `drumsActuallyPlaying` decides from here, not the cue.
    if (playback.isPlaying) stanzaDrumScheduler.uncue();
    stanzaDrumScheduler.syncPlayback();
  }, [
    stanzaDrumScheduler,
    playback.isPlaying,
    drumsActuallyPlaying,
    drumsBpm,
    drumsAnchorMediaTime,
  ]);

  // Release the context and decoded samples when the workspace unmounts.
  useEffect(() => () => stanzaDrumScheduler.destroy(), [stanzaDrumScheduler]);

  // Start decoding the drum samples as soon as a song with drums opens, so Play rarely waits.
  useEffect(() => {
    if (selected?.drumsEnabled) void stanzaDrumScheduler.whenReady();
  }, [selected?.drumsEnabled, stanzaDrumScheduler]);

  /**
   * Start both layers at the media `play` event, ahead of the render that says it is playing. Does
   * nothing for a layer that is already playing.
   */
  const cueAccompaniment = useCallback(() => {
    stanzaMetronomeReadiness.cue();
    if (
      selected?.drumsEnabled &&
      !drumsUserMuted &&
      !stanzaTapMetronomeTapActive &&
      !stanzaListening &&
      !checkingBeat
    )
      stanzaDrumScheduler.cue();
  }, [
    selected?.drumsEnabled,
    drumsUserMuted,
    stanzaTapMetronomeTapActive,
    stanzaListening,
    checkingBeat,
    stanzaDrumScheduler,
    stanzaMetronomeReadiness,
  ]);
  /** Stop both layers with the music, ahead of the render that says it stopped. */
  const haltAccompaniment = useCallback(() => {
    stanzaMetronomeReadiness.halt();
    stanzaDrumScheduler.halt();
  }, [stanzaDrumScheduler, stanzaMetronomeReadiness]);
  /** Sound the beat a player's report brings, ahead of the render and the frame it leads to. */
  const tickAccompaniment = useCallback(() => {
    stanzaMetronomeReadiness.tickNow();
    stanzaDrumScheduler.tickNow();
  }, [stanzaDrumScheduler, stanzaMetronomeReadiness]);
  accompanimentRef.current = {
    seeking: tickAccompaniment,
    pausing: haltAccompaniment,
  };

  /**
   * Play once the click and drum samples are decoded, waiting at most
   * `STANZA_ACCOMPANIMENT_WAIT_MS`, then without whatever is still missing.
   *
   * Both layers schedule from the playhead and skip any beat it has passed, so samples that land
   * after Play lose beat 1. A CI run pressed Play 43 ms after the load began and the first drum
   * never sounded. Once loaded, which is every Play after the first moments, this starts in the
   * same turn as the click, as before. Loop wraps and resumes call `playUnified` directly.
   */
  const accompanimentWaitRef = useRef(0);
  useEffect(() => {
    accompanimentWaitRef.current = 0;
  }, [selected?.id]);
  const playWhenAccompanimentReady = useCallback(() => {
    const waits: Promise<void>[] = [];
    if (
      selected?.drumsEnabled &&
      !drumsUserMuted &&
      !stanzaDrumScheduler.isReady()
    ) {
      waits.push(stanzaDrumScheduler.whenReady());
    }
    if (!stanzaMetronomeReadiness.isReady())
      waits.push(stanzaMetronomeReadiness.whenReady());
    if (waits.length === 0) {
      playUnified();
      return;
    }
    // A Play pressed again while one waits changes nothing.
    if (accompanimentWaitRef.current) return;
    // Resume the click context while the click still counts as a user gesture.
    primeStanzaMetronomeAudio();
    const token = Date.now();
    accompanimentWaitRef.current = token;
    const cap = new Promise<void>((resolve) =>
      window.setTimeout(resolve, STANZA_ACCOMPANIMENT_WAIT_MS)
    );
    void Promise.race([Promise.all(waits), cap]).then(() => {
      // Another song opened while waiting.
      if (accompanimentWaitRef.current !== token) return;
      accompanimentWaitRef.current = 0;
      playUnifiedRef.current();
    });
  }, [
    selected?.drumsEnabled,
    drumsUserMuted,
    stanzaDrumScheduler,
    stanzaMetronomeReadiness,
    playUnified,
    playUnifiedRef,
  ]);

  const heardOnsetsForSong =
    heardSong && heardSong.songId === selected?.id ? heardSong : null;
  const heardLaneEnvelope = useMemo(
    () =>
      heardOnsetsForSong
        ? onsetsFromSongStart(heardOnsetsForSong.onsets)
        : null,
    [heardOnsetsForSong]
  );
  const songTempoBpm = selected?.metronomeSongCalibration?.bpm ?? 0;
  const hasSectionTempo = Object.values(
    selected?.metronomeBySegmentId ?? {}
  ).some((cal) => cal.bpm > 0);
  const showListenPanel =
    selected != null &&
    practiceSource === 'youtube' &&
    canListenToTab() &&
    (listenAgainSongId === selected.id ||
      (!(songTempoBpm > 0) &&
        !hasSectionTempo &&
        !selected.drumsEnabled &&
        byHandSongId !== selected.id));

  // The rail is gone, so its last tempo must not play on: an undone listen kept clicking.
  useEffect(() => {
    if (showListenPanel) setRailLiveTiming(null);
  }, [showListenPanel, selectedId]);

  const speedBeforeListeningRef = useRef<number | null>(null);
  const startListeningPlayback = useCallback(() => {
    // The click has to be ready to sound the moment listening ends, with no press in between.
    primeStanzaMetronomeAudio();
    speedBeforeListeningRef.current = readLivePlaybackRate();
    // Heard at the speed it was recorded at: a slowed song would give a slowed tempo.
    applyPlaybackRate(1);
    if (!playingRef.current) playUnified();
  }, [applyPlaybackRate, playUnified, readLivePlaybackRate]);
  const handleListeningChange = useCallback(
    (listening: boolean) => {
      setStanzaListening(listening);
      const before = speedBeforeListeningRef.current;
      if (listening || before == null) return;
      speedBeforeListeningRef.current = null;
      applyPlaybackRate(before);
    },
    [applyPlaybackRate]
  );

  const replayBeatCheck = useCallback(() => {
    void userSeekUnified(
      Math.max(0, readLiveTransportTime() - BEAT_CHECK_REPLAY_SEC),
      { flushPlaybackState: true }
    );
    if (!playingRef.current) playUnified();
  }, [playUnified, readLiveTransportTime, userSeekUnified]);

  const applyListenResult = useCallback(
    (songId: string, result: StanzaListenResult) => {
      const { anchorSec, maybeBetween, onsets } = result;
      const bpm = roundStanzaBpm(result.bpm);
      setHeardSong({ songId, onsets });
      noteListen({ songId, bpm, score: result.score });
      // A tempo typed in the rail before this would otherwise still play over the new one.
      setRailLiveTiming(null);
      setListenAgainSongId(null);
      const anchor = normalizeBeatOneAnchor(anchorSec, bpm, 0);
      checkedGridsRef.current = [{ bpm, anchorSec: anchor }];
      setBeatCheck({ songId, unsure: maybeBetween, pinSec: null });
      // One save, so one undo takes back the tempo and the click together.
      void persistSong({
        id: songId,
        metronomeEnabled: true,
        metronomeTimingScope: 'song',
        metronomeSongCalibration: {
          ...buildStanzaSegmentCalibration({
            segmentStart: 0,
            bpm,
            firstBeatOffsetSec: anchor,
            source: 'analysis',
            analyzedAt: Date.now(),
          }),
          beatOneUnset: true,
        },
      });
      // Back over music it heard, then on into music it did not.
      replayBeatCheck();
    },
    [persistSong, replayBeatCheck]
  );

  const fixBeat = useCallback(
    (fix: StanzaBeatFix) => {
      if (!beatLaneTarget) return;
      if (beatCheck)
        noteBeatAnswer(
          beatCheck.songId,
          beatCheck.pinSec == null ? fix : `later-${fix}`
        );
      const next = applyBeatFix(
        unsavedFixRef.current ?? {
          bpm: beatLaneTarget.bpm,
          anchorSec: beatLaneTarget.anchor,
        },
        fix,
        readLiveTransportTime(),
        beatCheck?.pinSec ?? null
      );
      const saved = commitBeatGrid(next.anchorSec, { bpm: next.bpm });
      if (!saved) return;
      unsavedFixRef.current = saved;
      checkedGridsRef.current.push(saved);
    },
    [beatCheck, beatLaneTarget, commitBeatGrid, readLiveTransportTime]
  );

  const checkLaterInSong = useCallback(() => {
    const now = readLiveTransportTime();
    setBeatCheck((c) => (c ? { ...c, pinSec: c.pinSec ?? now } : c));
    void userSeekUnified(playback.duration * BEAT_CHECK_LATER_SHARE, {
      flushPlaybackState: true,
    });
    if (!playingRef.current) playUnified();
  }, [playUnified, playback.duration, readLiveTransportTime, userSeekUnified]);

  // Space / K play-pause and M split — see `stanzaTransportHotkeyFor` for who keeps their keys.
  const togglePlay = useCallback(() => {
    // The page can show the last press half a second late, so ask the player. A looping song at its end
    // is stopped for a moment and still counts as playing: only a pause we asked for ends it.
    const media = getLocalMainMedia();
    const playerPlays = usesYoutubeTransport
      ? ytPlayingRef.current
      : media != null && !media.paused;
    const waiting = accompanimentWaitRef.current !== 0;
    if (
      waiting ||
      playerPlays ||
      (playingRef.current && !pauseAskedRef.current)
    ) {
      accompanimentWaitRef.current = 0;
      pauseUnified();
    } else playWhenAccompanimentReady();
  }, [
    getLocalMainMedia,
    pauseAskedRef,
    pauseUnified,
    playWhenAccompanimentReady,
    usesYoutubeTransport,
  ]);
  const transportHotkeyHandlersRef = useRef({
    togglePlay,
    split: addMarkerAtCurrentTime,
  });
  useEffect(() => {
    transportHotkeyHandlersRef.current = {
      togglePlay,
      split: addMarkerAtCurrentTime,
    };
  }, [addMarkerAtCurrentTime, togglePlay]);
  const hasSelectedSong = selected != null;
  useEffect(() => {
    if (!hasSelectedSong) return;
    let swallowSpaceKeyUp = false;
    // How focus last moved. `:focus-visible` cannot say: Chromium turns it on for a clicked button
    // the moment any key is pressed, so a clicked Play read as tabbed-to and kept Space.
    let focusMovedByPointer = false;
    const onPointerDown = () => {
      focusMovedByPointer = true;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Tab') focusMovedByPointer = false;
      const action = stanzaTransportHotkeyFor(e, { focusMovedByPointer });
      if (!action) return;
      e.preventDefault();
      if (action === 'toggle-play') {
        // A clicked button would otherwise also fire on Space's keyup.
        swallowSpaceKeyUp = e.code === 'Space';
        if (e.repeat) return;
        transportHotkeyHandlersRef.current.togglePlay();
        return;
      }
      if (e.repeat) return;
      void transportHotkeyHandlersRef.current.split();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !swallowSpaceKeyUp) return;
      swallowSpaceKeyUp = false;
      e.preventDefault();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [hasSelectedSong]);

  const analysisAudioContextRef = useRef<AudioContext | null>(null);
  const getAnalysisAudioContext = useCallback((): AudioContext | null => {
    if (!analysisAudioContextRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as typeof window & { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (Ctx) analysisAudioContextRef.current = new Ctx();
    }
    return analysisAudioContextRef.current;
  }, []);

  // Close it on unmount. Browsers cap AudioContexts per document at ~6; leaving this one open for
  // the life of the tab permanently spends one of them and narrows the margin for the leak class
  // that just caused crashes.
  useEffect(
    () => () => {
      void analysisAudioContextRef.current?.close();
      analysisAudioContextRef.current = null;
    },
    []
  );

  const stanzaCanAnalyze =
    practiceSource === 'local' && Boolean(selected?.localAudioBlob && localUrl);
  const stanzaAnalysisDisabledReason =
    practiceSource !== 'local' && isYoutube
      ? 'Switch to your uploaded file or add one to use pitch and key tools.'
      : !selected?.localAudioBlob
        ? 'Add a local audio or video file to use analysis.'
        : undefined;

  const keyDetection = useStanzaSongKeyDetection({
    canAnalyze: stanzaCanAnalyze,
    localAudioBlob: selected?.localAudioBlob,
    localSongTitle: selected?.title ?? '',
    mediaUrl: localUrl ?? '',
    isLocalVideo,
    onPersistOriginalKey: (key: MusicKey) => {
      if (!selected) return;
      void persistSong({ id: selected.id, localOriginalKey: key });
    },
    getAudioContext: getAnalysisAudioContext,
  });

  const playbackMusicKey = useMemo(() => {
    if (!selected?.localOriginalKey) return null;
    return transposeSongKey(selected.localOriginalKey, transposeDraftSemitones);
  }, [selected?.localOriginalKey, transposeDraftSemitones]);

  const showPlaybackKeyChip = Boolean(
    selected?.localOriginalKey && playbackMusicKey
  );
  const playbackKeyChipLabel = showPlaybackKeyChip
    ? transposeDraftSemitones === 0
      ? `Playback key: ${formatSongKeyDisplay(playbackMusicKey!)}`
      : `Playback key: ${formatSongKeyDisplay(playbackMusicKey!)} (${transposeDraftSemitones >= 0 ? '+' : ''}${transposeDraftSemitones})`
    : '';
  const playbackKeyChipShortLabel = showPlaybackKeyChip
    ? formatSongKeyButtonLabel(playbackMusicKey!)
    : '';

  // Surface the "set BPM" hint on the metronome strip itself when the toggle is on but no usable
  // calibration has resolved (no full Alert row needed).
  useEffect(() => {
    if (!selected?.metronomeEnabled) {
      setMetronomeNeedsCalibration(false);
      return;
    }
    const hasClicks =
      metronomeSyncSource.bpm != null &&
      metronomeSyncSource.bpm > 0 &&
      typeof metronomeSyncSource.anchor === 'number' &&
      Number.isFinite(metronomeSyncSource.anchor);
    setMetronomeNeedsCalibration(!hasClicks);
  }, [
    selected?.metronomeEnabled,
    metronomeSyncSource.bpm,
    metronomeSyncSource.anchor,
  ]);

  /**
   * User-initiated navigation to a song. Pushes a real history entry so the **browser Back
   * button** returns to the library instead of leaving Stanza for whatever site preceded it.
   * Use this from anything that walks a user from the library or an import flow into the viewer
   * (library row click, paste-YouTube, upload-file, "open in Drive" import). Programmatic /
   * passive selection paths (URL bootstrap, popstate handler, undo/redo, drive deep-link
   * resolution) should keep using `setSelectedId` directly so they don't stack history.
   */
  const navigateToSong = useCallback((song: StanzaSong) => {
    pushStanzaPlaybackUrlSearchParams(
      resolveStanzaPlaybackUrlParamsForSong(song)
    );
    setSelectedId(song.id);
  }, []);

  /**
   * "Back to library" — pushes a no-params entry so a subsequent browser Back returns to the
   * song the user just left, mirroring `navigateToSong`.
   */
  const goHome = useCallback(() => {
    pushStanzaPlaybackUrlSearchParams({
      youtubeId: null,
      driveFileId: null,
      driveTitle: null,
      mediaFingerprint: null,
    });
    setSelectedId(null);
  }, []);

  const libraryMenuSong = libraryMenu
    ? songs?.find((x) => x.id === libraryMenu.songId)
    : null;
  const showLandingHero =
    !viewerShellPending && !selectedId && songs !== undefined;

  const driveDeepLinkAlerts = (
    <StanzaDriveDeepLinkAlerts
      beatLibraryNotice={beatLibraryNotice}
      dismissBeatLibraryNotice={dismissBeatLibraryNotice}
      localUploadError={localUploadError}
      onDismissLocalUploadError={() => setLocalUploadError(null)}
      fingerprintDeepLinkError={fingerprintDeepLinkError}
      onDismissFingerprintDeepLinkError={() =>
        setFingerprintDeepLinkError(null)
      }
      driveDeepLinkBusy={driveDeepLinkBusy}
      driveDeepLinkError={driveDeepLinkError}
      onDismissDriveDeepLinkError={() => setDriveDeepLinkError(null)}
      driveDeepLinkNeedsGesture={driveDeepLinkNeedsGesture}
      driveDeepLinkRemovedPrompt={driveDeepLinkRemovedPrompt}
      selected={selected}
      onCompleteGestureDriveImport={completeGestureDriveImport}
      onDismissDriveDeepLinkRemovedPrompt={dismissDriveDeepLinkRemovedPrompt}
      onCompleteDriveDeepLinkReAdd={completeDriveDeepLinkReAdd}
    />
  );

  return (
    <Box
      className={`stanza-root${selected ? ' stanza-viewer-root' : ''}`}
      sx={{
        maxWidth: 'none',
        mx: 'auto',
        display: selected ? 'flex' : 'block',
        flexDirection: selected ? 'column' : undefined,
        minHeight: selected ? '100dvh' : undefined,
        bgcolor: 'transparent',
      }}
    >
      {isFileDragging ? (
        <StanzaFileDropOverlay viewerOpen={Boolean(selected)} />
      ) : null}
      {viewerShellPending && !selected ? (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '50vh',
          }}
          aria-busy="true"
          aria-label="Loading song"
        >
          <CircularProgress size={36} />
        </Box>
      ) : null}
      {showLandingHero && (
        <StanzaLandingHero
          alerts={
            <>
              {driveDeepLinkAlerts}
              {stagedUploadPanels}
            </>
          }
          ytPaste={ytPaste}
          onYtPasteChange={setYtPaste}
          canLoadYoutube={canResolveYoutubePaste(ytPaste)}
          onLoadYoutube={() => void addYoutubeSong()}
          onUploadFile={(f) => stageSongFiles([f])}
          librarySongs={sortedLibrarySongs}
          libraryCount={songs?.length ?? 0}
          selectedId={selectedId}
          onNavigateToSong={navigateToSong}
          onOpenLibraryMenu={(anchor, songId) =>
            setLibraryMenu({ anchor, songId })
          }
        />
      )}
      {selected && (
        <StanzaViewerErrorBoundary>
          <StanzaViewerLayout
            alerts={
              <>
                {driveDeepLinkAlerts}
                {stagedUploadPanels}
              </>
            }
            header={
              <StanzaViewerHeaderBar
                song={selected}
                practiceSource={practiceSource}
                hasDualPracticeSources={hasDualPracticeSources}
                playbackRate={playback.playbackRate}
                transposeSemitones={transposeDraftSemitones}
                durationSec={
                  playback.duration > 0 ? playback.duration : undefined
                }
                primaryGain={playbackPrimaryGain}
                stems={playbackStems}
                onCommitTitle={(t) => void commitSongTitle(t)}
                onBack={goHome}
                onChangePracticeSource={(source) =>
                  void setPracticeSource(source)
                }
                onRemoveUpload={() => void removeUploadedPracticeAudio()}
              />
            }
            footer={
              <StanzaLibraryFooterPanel
                ytPaste={ytPaste}
                onYtPasteChange={setYtPaste}
                canAddYoutube={canResolveYoutubePaste(ytPaste)}
                onAddYoutube={() => void addYoutubeSong()}
                onUploadFile={(f) => stageSongFiles([f])}
                librarySongs={sortedLibrarySongs}
                libraryCount={songs?.length ?? 0}
                selectedId={selectedId}
                onNavigateToSong={navigateToSong}
                onOpenLibraryMenu={(anchor, songId) =>
                  setLibraryMenu({ anchor, songId })
                }
              />
            }
          >
            <Box
              ref={viewerMainColumnRef}
              className="stanza-viewer-main-column"
            >
              <Box className="stanza-viewer-media-stack">
                <Box className="stanza-video-column">
                  {isYoutube &&
                    selected.ytId &&
                    youtubePlayerErrorCode != null &&
                    practiceSource === 'youtube' && (
                      <Alert severity="warning" sx={{ mb: 1.5 }}>
                        <Typography variant="body2" sx={{ mb: 0.75 }}>
                          {describeYoutubePlayerError(youtubePlayerErrorCode)}
                        </Typography>
                        <Link
                          href={`https://www.youtube.com/watch?v=${encodeURIComponent(selected.ytId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          variant="body2"
                          underline="hover"
                        >
                          Open this video on YouTube
                        </Link>
                      </Alert>
                    )}
                  {showYoutubePlayer && selected.ytId && (
                    <StanzaYouTubePlayer
                      videoId={selected.ytId}
                      onPlayerError={setYoutubePlayerErrorCode}
                      onEnded={
                        usesYoutubeTransport ? handleLoopAtMediaEnd : undefined
                      }
                      onControllerReady={(c) => {
                        ytControllerRef.current = c;
                        ytBufferingRef.current = false;
                        ytPlayingRef.current = false;
                        if (!c) {
                          onYoutubePlayerReady(false);
                          return;
                        }
                        applyStanzaYoutubeControllerMix(c, {
                          muted: primaryPlaybackMuted(selected),
                          linearGain: heardVideoGain,
                        });
                        const p = pendingYoutubeBootstrapRef.current;
                        if (p && p.songId === selected.id) {
                          if (p.seekSec != null) c.seekTo(p.seekSec);
                          if (p.rate != null) c.setPlaybackRate(p.rate);
                          pendingYoutubeBootstrapRef.current = null;
                          if (p.seekSec != null || p.rate != null) {
                            setPlayback((prev) => ({
                              ...prev,
                              currentTime: p.seekSec ?? prev.currentTime,
                              playbackRate: p.rate ?? prev.playbackRate,
                            }));
                          }
                        }
                        // After the start position and speed, so it starts there.
                        onYoutubePlayerReady(true);
                      }}
                      onStateChange={(s) => {
                        if (!usesYoutubeTransport) return;
                        labsPlaybackSafeCall('YouTube onStateChange', () => {
                          const { isBuffering, ...snapshot } = s;
                          ytBufferingRef.current = isBuffering;
                          // Loading counts as playing. Taken for a stop, it hid the start position
                          // from the drums and the click, and beat 1 of every play and pass was lost.
                          const isPlaying = s.isPlaying || isBuffering;
                          ytPlayingRef.current = isPlaying;
                          if (isPlaying) cueAccompaniment();
                          else haltAccompaniment();
                          tickAccompaniment();
                          showStanzaYoutubePlayback(setPlayback, {
                            ...snapshot,
                            isPlaying,
                          });
                          if (!s.isPlaying) {
                            pauseStemAudios();
                          } else if ((selected.stems?.length ?? 0) > 0) {
                            scheduleAlignStemAudiosToMain();
                          }
                        });
                      }}
                    />
                  )}
                  {showLocalPlayer && localUrl && (
                    <StanzaLocalMainMedia
                      songId={selected.id}
                      remountKey={mainMediaRemountKey}
                      localUrl={localUrl}
                      isLocalVideo={isLocalVideo}
                      videoRef={localVideoRef}
                      audioRef={localAudioRef}
                      knownHorizonSecRef={knownHorizonSecRef}
                      setPlayback={setPlayback}
                      onRequestPlay={playWhenAccompanimentReady}
                      onRequestPause={pauseUnified}
                      onMainPlay={() => {
                        cueAccompaniment();
                        snapStemsToMainAndPlay();
                        scheduleAlignStemAudiosToMain();
                        syncTransposeMirrorFromMain();
                      }}
                      onMainPlaying={tickAccompaniment}
                      onMainPause={() => {
                        haltAccompaniment();
                        transposeMirrorRef.current?.stop();
                        transposeStemBusRef.current?.stop();
                        pauseStemAudios();
                      }}
                      onMainEnded={() => {
                        transposeMirrorRef.current?.stop();
                        transposeStemBusRef.current?.stop();
                        handleLocalMediaEnded();
                      }}
                    />
                  )}
                  <StanzaHiddenStemAudios
                    stems={selected.stems ?? STANZA_EMPTY_STEMS}
                    stemUrlById={stemUrlById}
                    stemAudioRefs={stemAudioRefs}
                  />
                </Box>
              </Box>

              <Box className="stanza-viewer-timeline-slot">
                {markerEditNotice ? (
                  <Alert
                    severity="info"
                    onClose={() => setMarkerEditNotice(null)}
                    sx={{ mb: 1 }}
                  >
                    {markerEditNotice}
                  </Alert>
                ) : null}
                <StanzaTimeline
                  calibratedBpm={timingGridSource.bpm}
                  beatLane={
                    beatLaneTarget ? (
                      <>
                        <StanzaBeatLane
                          bpm={beatLaneTarget.bpm}
                          anchorSec={beatLaneTarget.anchor}
                          scopeStart={beatLaneTarget.scopeStart}
                          currentTime={playback.currentTime}
                          isPlaying={playback.isPlaying}
                          getMediaTime={getTime}
                          envelope={beatLaneEnvelope ?? heardLaneEnvelope}
                          showPhaseMeter={
                            practiceSource === 'local' &&
                            Boolean(selected.localAudioBlob)
                          }
                          onPreviewAnchor={previewBeatLaneAnchor}
                          onCommitAnchor={commitBeatLaneAnchor}
                          beatOneUnset={beatOneUnset || checkingBeat}
                          hideBeatOne={checkingBeat}
                          // Stanza placed these beats and the user agreed: a press picks one, never moves them.
                          alignPress={
                            practiceSource === 'youtube' &&
                            beatLaneTarget.cal.source === 'analysis'
                              ? (at) =>
                                  nearestBeat(
                                    {
                                      bpm: beatLaneTarget.bpm,
                                      anchorSec: beatLaneTarget.anchor,
                                    },
                                    at
                                  )
                              : undefined
                          }
                          onSetBeatOne={setBeatOneAt}
                        />
                        {checkingBeat ? (
                          <StanzaBeatCheck
                            key={selected.id}
                            grid={{
                              bpm: beatLaneTarget.bpm,
                              anchorSec: beatLaneTarget.anchor,
                            }}
                            unsure={beatCheck?.unsure === true}
                            later={beatCheck?.pinSec != null}
                            onFix={fixBeat}
                            onCheckLater={checkLaterInSong}
                            onReplay={replayBeatCheck}
                            onClose={() => setBeatCheck(null)}
                            onTapInstead={() => {
                              noteBeatAnswer(selected.id, 'tap');
                              setBeatCheck(null);
                              setTapNext(true);
                            }}
                            onYes={() => {
                              noteBeatAnswer(
                                selected.id,
                                beatCheck?.pinSec == null ? 'yes' : 'later-yes'
                              );
                              setBeatCheck(null);
                              // Next question: keep the keyboard on it.
                              requestAnimationFrame(() =>
                                document
                                  .querySelector<HTMLElement>(
                                    '.stanza-beat-lane__here'
                                  )
                                  ?.focus({ preventScroll: true })
                              );
                            }}
                          />
                        ) : null}
                      </>
                    ) : null
                  }
                  duration={playback.duration}
                  currentTime={playback.currentTime}
                  transportTime={resolveStanzaTimelineTransport(
                    playback.currentTime,
                    seekDisplayPendingRef.current
                  )}
                  markers={selected.markers ?? []}
                  selectedSegmentIndices={selectedSegmentIndices}
                  loopMode={loopMode}
                  onLoopModeChange={onLoopModeChange}
                  isPlaying={playback.isPlaying}
                  onPlay={playWhenAccompanimentReady}
                  onPause={pauseUnified}
                  onSeek={userSeekUnified}
                  onSelectSegments={handleSelectSegments}
                  onPracticeRandomSection={practiceRandomSection}
                  onMarkersChange={(m, ctx) => void commitMarkers(m, ctx)}
                  onDeleteMarker={deleteMarkerById}
                  onRenameSectionFromLabel={renameSectionFromLabel}
                  onSkipToLoopStart={skipToLoopStart}
                  onSkipToLoopEnd={skipToLoopEnd}
                  onAddMarker={addMarkerAtCurrentTime}
                  onSuggestSections={
                    selected.localAudioBlob && practiceSource === 'local'
                      ? () => setSuggestSectionsOpen(true)
                      : undefined
                  }
                  onJoinSections={joinSelectedContiguousSections}
                  joinSectionsEnabled={areContiguousSegmentIndices(
                    selectedSegmentIndices
                  )}
                  onClearSegmentSelection={clearSegmentSelection}
                  playbackRate={playback.playbackRate}
                  onPlaybackRateChange={applyAndPersistPlaybackRate}
                  selectionTimeSpan={
                    selectedSegmentIndices.length > 0
                      ? (effectiveSelectionSpan ??
                        segmentSelectionLoopHull ??
                        undefined)
                      : undefined
                  }
                  selectionSpanBeatDeltaSec={selectionSpanBeatDeltaSec}
                  metronomeBySegmentId={selected.metronomeBySegmentId}
                  metronomeSongCalibration={selected.metronomeSongCalibration}
                  onSnapSectionBoundariesToBeat={
                    snapHoveredSectionBoundariesToBeat
                  }
                  skippedBySegmentId={selected.skippedBySegmentId}
                  onSegmentSkippedChange={setSegmentSkipped}
                  onSelectionSpanNudge={nudgeSectionSelectionExtend}
                  onSelectionMusicalPad={applyMusicalSelectionPad}
                  onResetSelectionSpan={resetSectionSelectionExtend}
                  onCommitSelectionToBoundaries={
                    selectionCommitControl
                      ? commitSelectionSpanToSectionBoundaries
                      : undefined
                  }
                  commitSelectionToBoundariesDisabled={
                    selectionCommitControl?.disabled ?? false
                  }
                  commitSelectionToBoundariesTitle={
                    selectionCommitControl?.title
                  }
                  selectionExtendActive={
                    sectionSelectionExtend.startDelta !== 0 ||
                    sectionSelectionExtend.endDelta !== 0
                  }
                />
              </Box>
            </Box>

            <Paper
              className="stanza-panel stanza-practice-rail stanza-practice-rail--dense stanza-viewer-rail-slot"
              elevation={0}
              sx={{
                display: 'flex',
                flexDirection: 'column',
                minHeight: 0,
                overflow: 'hidden',
                p: { xs: 1, md: 1.25 },
              }}
            >
              <Box
                sx={{
                  minHeight: 0,
                  flex: '1 1 auto',
                  overflowY: 'auto',
                  overflowX: 'hidden',
                }}
              >
                <Stack className="stanza-rail-stack" spacing={0}>
                  {isYoutube &&
                  practiceSource === 'youtube' &&
                  hasDualPracticeSources ? (
                    <StanzaYoutubeLocalFeaturesNotice
                      hasUploadedFile
                      onSwitchToUploaded={() => void setPracticeSource('local')}
                    />
                  ) : null}
                  <Box className="stanza-rail-section stanza-rail-section--tempo">
                    <StanzaMetronomeStrip
                      enabled={Boolean(selected.metronomeEnabled)}
                      onToggle={() => {
                        if (!selected.metronomeEnabled) {
                          primeStanzaMetronomeAudio();
                        }
                        void persistSong({
                          id: selected.id,
                          metronomeEnabled: !selected.metronomeEnabled,
                        });
                      }}
                      bpm={metronomeSyncSource.bpm}
                      anchorMediaTime={metronomeSyncSource.anchor}
                      getMediaTime={getTime}
                      isPlaying={playback.isPlaying}
                      needsCalibration={metronomeNeedsCalibration}
                      beatOneUnset={beatOneUnset || checkingBeat}
                      preferences={metronomePanelPreferences}
                      onPreferencesChange={handleMetronomePreferencesChange}
                      timeSignature={STANZA_DRUMS_DEFAULT_TIME_SIGNATURE}
                    />
                    {showListenPanel ? (
                      <StanzaListenPanel
                        key={selected.id}
                        getMediaTime={readLiveTransportTime}
                        isPlaying={() => playingRef.current}
                        getPlaybackRate={readLivePlaybackRate}
                        onListeningChange={handleListeningChange}
                        onStartPlayback={startListeningPlayback}
                        onResult={(result) =>
                          applyListenResult(selected.id, result)
                        }
                        onNoTempo={(problem) =>
                          noteListen({ songId: selected.id, problem })
                        }
                        onTapInstead={() => {
                          setListenAgainSongId(null);
                          setByHandSongId(selected.id);
                          setTapNext(true);
                        }}
                        onTypeInstead={() => {
                          setListenAgainSongId(null);
                          setByHandSongId(selected.id);
                        }}
                        onCancel={
                          songTempoBpm > 0
                            ? () => setListenAgainSongId(null)
                            : undefined
                        }
                      />
                    ) : railCalibSeg && !checkingBeat ? (
                      <StanzaSectionMetronomeRail
                        beatOneUnset={beatOneUnset}
                        startWithTap={tapNext}
                        onStartedWithTap={clearTapNext}
                        segment={railCalibSeg}
                        timingScope={selected.metronomeTimingScope ?? 'song'}
                        songDurationSec={playback.duration}
                        songCalibration={selected.metronomeSongCalibration}
                        segmentCalibration={
                          selected.metronomeBySegmentId?.[railCalibSeg.id]
                        }
                        canAnalyze={stanzaCanAnalyze}
                        analyzeDisabledReason={stanzaAnalysisDisabledReason}
                        localAudioBlob={selected.localAudioBlob}
                        localSongTitle={selected.title}
                        mediaUrl={localUrl ?? ''}
                        isLocalVideo={isLocalVideo}
                        playbackIsPlaying={playback.isPlaying}
                        getMediaTime={getTime}
                        beatAnalysisCacheKey={stanzaBeatAnalysisCacheKey}
                        analysisCache={selected.analysisCache}
                        onPersistAnalysisCache={(cache) =>
                          void persistSong({
                            id: selected.id,
                            analysisCache: cache,
                          })
                        }
                        onAnalysisModalOpenChange={
                          handleBeatAnalysisModalOpenChange
                        }
                        onTapMetronomePreviewChange={
                          handleTapMetronomePreviewChange
                        }
                        onTapMetronomeTapActiveChange={
                          handleTapMetronomeTapActiveChange
                        }
                        onRequestPlay={playWhenAccompanimentReady}
                        onRequestPause={pauseUnified}
                        onRequestSeek={(t) => {
                          void userSeekUnified(t, { flushPlaybackState: true });
                        }}
                        onLiveTimingChange={handleRailLiveTiming}
                        onPersistSongCalibration={(cal, opts) => {
                          // A tempo edit says nothing about which beat is 1; moving Beat 1 does.
                          const was = selected.metronomeSongCalibration;
                          const sameBeat =
                            was?.beatOneUnset === true &&
                            Math.abs(
                              cal.anchorMediaTime - was.anchorMediaTime
                            ) < 0.002;
                          void saveSongMetronome(
                            sameBeat ? { ...cal, beatOneUnset: true } : cal,
                            opts
                          );
                        }}
                        onPersistSegmentCalibration={(cal, opts) => {
                          const own =
                            selected.metronomeBySegmentId?.[railCalibSeg.id];
                          const song = selected.metronomeSongCalibration;
                          const was = own ?? song;
                          const wasAnchor =
                            own?.anchorMediaTime ??
                            (song
                              ? railCalibSeg.start +
                                inheritedFirstBeatOffsetSecFromSongCalibration(
                                  railCalibSeg.start,
                                  song
                                )
                              : null);
                          const sameBeat =
                            was?.beatOneUnset === true &&
                            wasAnchor != null &&
                            Math.abs(cal.anchorMediaTime - wasAnchor) < 0.002;
                          void saveSegmentMetronome(
                            railCalibSeg.id,
                            sameBeat ? { ...cal, beatOneUnset: true } : cal,
                            opts
                          );
                        }}
                        onClearSegmentCalibration={clearRailSegmentMetronome}
                        onSnapSectionBoundariesToBeat={
                          railCalibSegIdx != null
                            ? () =>
                                snapHoveredSectionBoundariesToBeat(
                                  railCalibSegIdx
                                )
                            : undefined
                        }
                        onPrimeMetronomeAudio={primeStanzaMetronomeAudio}
                        scopeHeader={
                          <StanzaScopeInheritanceControl
                            timingScope={
                              selected.metronomeTimingScope ?? 'song'
                            }
                            onTimingScopeChange={(scope) =>
                              void persistSong({
                                id: selected.id,
                                metronomeTimingScope: scope,
                              })
                            }
                            sectionDisplayName={
                              railCalibSeg.label ||
                              `Section ${railCalibSeg.index + 1}`
                            }
                            sectionToggleLabel={
                              railCalibSeg.label ||
                              `Section ${railCalibSeg.index + 1}`
                            }
                            segmentCalibration={
                              selected.metronomeBySegmentId?.[railCalibSeg.id]
                            }
                            songCalibration={selected.metronomeSongCalibration}
                            liveRailBpm={
                              railLiveTiming?.segmentId === railCalibSeg.id
                                ? railLiveTiming.bpm
                                : undefined
                            }
                            sectionHasCustomDrumPattern={
                              railSectionHasCustomDrums
                            }
                          />
                        }
                        grooveFooter={
                          <Box className="stanza-rail-groove-drums">
                            <Box className="stanza-rail-groove-drums__head">
                              <FormControlLabel
                                className="stanza-rail-section-toggle stanza-rail-groove-drums__toggle"
                                control={
                                  <Checkbox
                                    size="small"
                                    checked={Boolean(selected.drumsEnabled)}
                                    onChange={(e) => {
                                      const enabled = e.target.checked;
                                      if (enabled) {
                                        primeStanzaMetronomeAudio();
                                      }
                                      void persistSong({
                                        id: selected.id,
                                        drumsEnabled: enabled,
                                      });
                                    }}
                                    sx={{ p: 0.25 }}
                                  />
                                }
                                label="Add drums"
                              />
                            </Box>
                            {selected.drumsEnabled ? (
                              <Box className="stanza-drums-panel">
                                <StanzaLiveDrums
                                  {...STANZA_DRUM_PANEL_UX}
                                  bpm={drumsBpm}
                                  timeSignature={
                                    STANZA_DRUMS_DEFAULT_TIME_SIGNATURE
                                  }
                                  isPlaying={drumsActuallyPlaying}
                                  transportPlaying={playback.isPlaying}
                                  getTime={getTime}
                                  anchorMediaTime={drumsAnchorMediaTime}
                                  hasGrid={drumsHasGrid}
                                  pausedTime={playback.currentTime}
                                  metronomeEnabled={Boolean(
                                    selected.metronomeEnabled
                                  )}
                                  volume={Math.round(drumsUserGain * 100)}
                                  notationValue={
                                    drumsActuallyPlaying
                                      ? drumsPlaybackPattern
                                      : (drumPatternDraft ??
                                        STANZA_DRUMS_DEFAULT_PATTERN)
                                  }
                                  onNotationValueChange={
                                    schedulePersistDrumPattern
                                  }
                                  notationWidth={STANZA_DRUMS_NOTATION_WIDTH}
                                  notationHeight={STANZA_DRUMS_NOTATION_HEIGHT}
                                  notationStyle={STANZA_DRUMS_NOTATION_STYLE}
                                  notationFrameClassName={[
                                    'stanza-drums-notation-frame',
                                    practiceTimingScope === 'section'
                                      ? 'stanza-rail-groove-drums__pattern-shell'
                                      : '',
                                    practiceTimingScope === 'section' &&
                                    drumInheritanceMode === 'inherit'
                                      ? 'stanza-rail-groove-drums__pattern-shell--inherit'
                                      : '',
                                    practiceTimingScope === 'section' &&
                                    drumInheritanceMode === 'custom'
                                      ? 'stanza-rail-groove-drums__pattern-shell--custom'
                                      : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' ')}
                                  notationToolbarLeading={
                                    practiceTimingScope === 'section' &&
                                    drumInheritanceMode === 'inherit' ? (
                                      <StanzaRailInheritanceHint
                                        mode="inherit"
                                        inheritLabel="From whole song"
                                        variant="embedded"
                                      />
                                    ) : undefined
                                  }
                                  notationToolbarExtra={
                                    practiceTimingScope === 'section' &&
                                    drumInheritanceMode === 'custom' ? (
                                      <StanzaRailInheritanceHint
                                        mode="custom"
                                        onResetToParent={
                                          clearRailSegmentDrumPattern
                                        }
                                        resetLabel="Use song pattern"
                                        showCustomStatus={false}
                                      />
                                    ) : undefined
                                  }
                                  scheduler={stanzaDrumScheduler}
                                />
                              </Box>
                            ) : null}
                          </Box>
                        }
                      />
                    ) : null}
                  </Box>

                  {isYoutube && practiceSource === 'youtube' ? (
                    // The tempo controls above wait for the song's length. Shown before them, these
                    // buttons would drop out from under a press.
                    showListenPanel || checkingBeat || !railCalibSeg ? null : (
                      <Box className="stanza-listen__row stanza-listen-links">
                        {songTempoBpm > 0 ? (
                          <Button
                            size="small"
                            color="inherit"
                            onClick={() => {
                              primeStanzaMetronomeAudio();
                              checkedGridsRef.current = [
                                {
                                  bpm: songTempoBpm,
                                  anchorSec:
                                    selected.metronomeSongCalibration
                                      ?.anchorMediaTime ?? 0,
                                },
                              ];
                              setBeatCheck({
                                songId: selected.id,
                                unsure: false,
                                pinSec: null,
                              });
                              if (!selected.metronomeEnabled)
                                void persistSong({
                                  id: selected.id,
                                  metronomeEnabled: true,
                                });
                              if (!playingRef.current) playUnified();
                            }}
                          >
                            Check the click
                          </Button>
                        ) : null}
                        {canListenToTab() ? (
                          <Button
                            size="small"
                            color="inherit"
                            onClick={() => setListenAgainSongId(selected.id)}
                          >
                            Listen for tempo
                          </Button>
                        ) : hasDualPracticeSources ? null : (
                          <StanzaYoutubeLocalFeaturesNotice />
                        )}
                      </Box>
                    )
                  ) : (
                    <StanzaPracticePitchSection
                      selected={selected}
                      stanzaCanAnalyze={stanzaCanAnalyze}
                      stanzaAnalysisDisabledReason={
                        stanzaAnalysisDisabledReason ?? null
                      }
                      keyDetectBusy={keyDetection.keyDetectBusy}
                      keyDetectError={keyDetection.keyDetectError}
                      onDismissKeyDetectError={() =>
                        keyDetection.setKeyDetectError(null)
                      }
                      onDetectOriginalKey={() =>
                        keyDetection.runDetectOriginalKey()
                      }
                      onOriginalKeyChange={(key) =>
                        void persistSong({
                          id: selected.id,
                          localOriginalKey: key,
                        })
                      }
                      transposeDraftSemitones={transposeDraftSemitones}
                      transposeInputStr={transposeInputStr}
                      transposeStepperEditing={transposeStepperEditing}
                      transposeDecodeBusy={transposeDecodeBusy}
                      transposeDecodeError={transposeDecodeError}
                      onDismissTransposeDecodeError={() =>
                        setTransposeDecodeError(null)
                      }
                      onTransposeInputChange={(raw) => {
                        if (!/^-?\d*$/.test(raw)) return;
                        setTransposeInputStr(raw);
                        if (raw === '' || raw === '-') return;
                        const n = Number.parseInt(raw, 10);
                        if (!Number.isFinite(n)) return;
                        schedulePersistTransposeSemitones(n);
                      }}
                      onTransposeInputFocus={() =>
                        setTransposeStepperEditing(true)
                      }
                      onTransposeInputBlur={() => {
                        setTransposeStepperEditing(false);
                        const n = Number.parseInt(transposeInputStr, 10);
                        if (!Number.isFinite(n)) {
                          setTransposeInputStr(String(transposeDraftSemitones));
                          return;
                        }
                        schedulePersistTransposeSemitones(n);
                      }}
                      onTransposeInputKeyDown={(key) => {
                        if (key === 'ArrowUp') {
                          schedulePersistTransposeSemitones(
                            transposeDraftRef.current + 1
                          );
                        }
                        if (key === 'ArrowDown') {
                          schedulePersistTransposeSemitones(
                            transposeDraftRef.current - 1
                          );
                        }
                      }}
                      onTransposeBump={(delta) =>
                        schedulePersistTransposeSemitones(
                          transposeDraftRef.current + delta
                        )
                      }
                      onResetTranspose={() => {
                        setTransposeDraftSemitones(0);
                        setTransposeInputStr('0');
                        void persistSong({
                          id: selected.id,
                          localTransposeSemitones: undefined,
                        });
                        transposeSave.cancel();
                      }}
                      showPlaybackKeyChip={showPlaybackKeyChip}
                      playbackKeyChipLabel={playbackKeyChipLabel}
                      playbackKeyChipShortLabel={playbackKeyChipShortLabel}
                    />
                  )}
                  <div
                    inert={checkingBeat}
                    className={checkingBeat ? 'stanza-mix-paused' : undefined}
                  >
                    <StanzaPracticeMixSection
                      selected={selected}
                      primaryTrackKind={
                        practiceSource === 'youtube' ? 'video' : 'file'
                      }
                      metronomeUserMuted={metronomeUserMuted}
                      metronomeUserGain={metronomeUserGain}
                      mixMetronomeGainDraft={mixMetronomeGainDraft}
                      onMetronomeMutedChange={(muted) =>
                        void persistSong({
                          id: selected.id,
                          metronomeMuted: muted,
                        })
                      }
                      onMetronomeGainDraftChange={setMixMetronomeGainDraft}
                      onMetronomeGainCommit={async (gain) => {
                        await persistSong({
                          id: selected.id,
                          metronomeGain: gain,
                        });
                        setMixMetronomeGainDraft(null);
                      }}
                      drumsEnabled={Boolean(selected.drumsEnabled)}
                      drumsUserMuted={drumsUserMuted}
                      drumsUserGain={drumsUserGain}
                      mixDrumsGainDraft={mixDrumsGainDraft}
                      onDrumsMutedChange={(muted) =>
                        void persistSong({ id: selected.id, drumsMuted: muted })
                      }
                      onDrumsGainDraftChange={setMixDrumsGainDraft}
                      onDrumsGainCommit={async (gain) => {
                        await persistSong({ id: selected.id, drumsGain: gain });
                        setMixDrumsGainDraft(null);
                      }}
                      mixPrimaryGainDraft={mixPrimaryGainDraft}
                      onPrimaryGainDraftChange={setMixPrimaryGainDraft}
                      onPrimaryGainCommit={async (gain) => {
                        await persistSong({
                          id: selected.id,
                          primaryGain: gain,
                        });
                        setMixPrimaryGainDraft(null);
                      }}
                      onPrimaryMutedChange={(muted) =>
                        void persistSong({
                          id: selected.id,
                          primaryMuted: muted,
                        })
                      }
                      stems={selected.stems ?? STANZA_EMPTY_STEMS}
                      mixStemGainDraftById={mixStemGainDraftById}
                      onStemGainDraftChange={(stemId, gain) =>
                        setMixStemGainDraftById((prev) => ({
                          ...prev,
                          [stemId]: gain,
                        }))
                      }
                      onStemGainCommit={async (stemId, gain) => {
                        await persistSong({
                          id: selected.id,
                          stems: (selected.stems ?? []).map((s) =>
                            s.id === stemId ? { ...s, gain } : s
                          ),
                        });
                        setMixStemGainDraftById((prev) => {
                          const next = { ...prev };
                          delete next[stemId];
                          return next;
                        });
                      }}
                      onStemMutedChange={(stemId, muted) =>
                        void persistSong({
                          id: selected.id,
                          stems: (selected.stems ?? []).map((s) =>
                            s.id === stemId ? { ...s, muted } : s
                          ),
                        })
                      }
                      onRemoveStem={(stemId) =>
                        void persistSong({
                          id: selected.id,
                          stems: (selected.stems ?? []).filter(
                            (s) => s.id !== stemId
                          ),
                        })
                      }
                      stemInlineEdit={stemInlineEdit}
                      onStemInlineEditChange={setStemInlineEdit}
                      onFinishStemInlineEdit={finishStemInlineEdit}
                      stemReorderDragId={stemReorderDragId}
                      stemReorderOverId={stemReorderOverId}
                      onStemReorderDragIdChange={setStemReorderDragId}
                      onStemReorderOverIdChange={setStemReorderOverId}
                      onStemDragLeave={(stemId) =>
                        setStemReorderOverId((id) =>
                          id === stemId ? null : id
                        )
                      }
                      onReorderStems={reorderStemsPersist}
                      stemFileInputRef={stemFileInputRef}
                      onAddStemFromFile={(f) => stageStemFiles([f])}
                    />
                  </div>
                </Stack>
              </Box>
            </Paper>
            {selected.localAudioBlob && practiceSource === 'local' ? (
              <StanzaSuggestSectionsDialog
                open={suggestSectionsOpen}
                onClose={() => setSuggestSectionsOpen(false)}
                localAudioBlob={selected.localAudioBlob}
                localSongTitle={selected.title}
                mediaUrl={localUrl ?? ''}
                isLocalVideo={isLocalVideo}
                songDurationSec={playback.duration}
                bpm={
                  selected.metronomeSongCalibration?.bpm ??
                  selected.analysisCache?.beat.bpm
                }
                beatOneSec={
                  selected.metronomeSongCalibration
                    ? calibrationEffectiveAnchorMediaTime(
                        0,
                        selected.metronomeSongCalibration
                      )
                    : undefined
                }
                existingMarkerCount={selected.markers?.length ?? 0}
                onApplyMarkers={applySuggestedSectionMarkers}
              />
            ) : null}
          </StanzaViewerLayout>
        </StanzaViewerErrorBoundary>
      )}
      <StanzaWorkspaceDialogs
        libraryMenuAnchor={libraryMenu?.anchor ?? null}
        onCloseLibraryMenu={() => setLibraryMenu(null)}
        onRequestRemoveFromLibrary={() => {
          const s = libraryMenuSong;
          setLibraryMenu(null);
          if (s) setRemoveConfirmSong(s);
        }}
        removeConfirmSong={removeConfirmSong}
        onCancelRemove={() => setRemoveConfirmSong(null)}
        onConfirmRemove={() => {
          const id = removeConfirmSong?.id;
          setRemoveConfirmSong(null);
          if (id) void removeSongById(id);
        }}
        stemDropConfirm={stemDropConfirm}
        onCancelStemDrop={() => setStemDropConfirm(null)}
        onStemDropNewSong={() => {
          const p = stemDropConfirm;
          setStemDropConfirm(null);
          if (p?.files[0]) void addLocalSong(p.files[0]);
        }}
        onStemDropAddLayers={() => {
          const p = stemDropConfirm;
          setStemDropConfirm(null);
          if (p) void appendStemsFromFiles(p.songId, p.files);
        }}
        onStemDropSwitchToUpload={() => {
          const p = stemDropConfirm;
          setStemDropConfirm(null);
          if (p?.files[0]) void attachLocalPracticeAudio(p.songId, p.files[0]);
        }}
        onStemDropReplaceYoutube={() => {
          const p = stemDropConfirm;
          setStemDropConfirm(null);
          if (p?.files[0])
            void attachLocalPracticeAudio(p.songId, p.files[0], {
              replaceYoutube: true,
            });
        }}
      />
      {confirmRemoveAudioDialog}
      <LabsFeedbackToast
        message={droppedEditNotice}
        severity="warning"
        // Long enough to read a song title and note what to redo.
        autoHideDuration={15000}
        onClose={() => setDroppedEditNotice(null)}
      />
    </Box>
  );
}
