import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useMemo, useRef, useState, Fragment, type ReactElement } from 'react';
import { driveUploadFileResumable } from '../drive/driveFetch';
import {
  describeDriveFileImportRejection,
  executeDriveFileImport,
  planDriveFileImport,
} from '../../shared/drive/importDriveFile';
import { classifyDriveCopyFailure, type DriveCopyProgress } from '../../shared/drive/copyDriveFileToMyDrive';
import { ensureDriveCopyAccessToken } from '../drive/driveReadonlyAccess';
import { PerformanceSignInNotice } from './performance/PerformanceSignInNotice';
import { upsertPerformanceVideoBySource } from '../performance/performanceVideoAttach';
import {
  applyForeignVideoCopies,
  foreignVideoCopyBatchFraction,
  foreignVideoCopyJobLabel,
  liveForeignSourceForVideo,
  pruneStaleForeignVideoSources,
  planForeignVideoCopies,
  setForeignVideoCopyRequested,
  upsertForeignVideoSource,
  type ForeignVideoSource,
} from '../performance/foreignDriveVideoCopy';
import { useEncoreDriveUploadDedup } from '../context/EncoreDriveUploadDedupContext';
import { ensureEncoreDriveLayout } from '../drive/bootstrapFolders';
import { resolveDriveUploadFolderId } from '../drive/resolveDriveUploadFolder';
import { parseDriveFileIdFromUrlOrId } from '../drive/parseDriveFileUrl';
import { buildPerformanceVideoName, splitFileNameExtension } from '../drive/performanceVideoNaming';
import { suggestPerformanceVenueFromFile } from '../import/venueCatalogMatch';
import {
  calendarDateFromIsoTimestamp,
  guessIsoDateFromFreeText,
} from '../import/guessIsoDateFromFreeText';
import {
  encoreDialogActionsSx,
  encoreDialogContentSx,
  encoreDialogTitleSx,
} from '../theme/encoreUiTokens';
import { useEncoreBlockingJobs } from '../context/EncoreBlockingJobContext';
import { useEncore } from '../context/EncoreContext';
import type { EncorePerformance } from '../types';
import { parsePerformanceVideoInput } from '../utils/parsePerformanceVideoInput';
import {
  getPrimaryPerformanceVideo,
  normalizeEncorePerformance,
  newPerformanceVideo,
  syncPerformanceLegacyVideoFields,
} from '../utils/performanceVideoModel';
import { PerformanceContextSummary } from './performance/PerformanceContextSummary';
import { PerformanceEditorSection, PERFORMANCE_EDITOR_SECTION_FIELD_SPACING } from './performance/PerformanceEditorSection';
import { PerformanceMetadataSection } from './performance/PerformanceMetadataSection';
import { PerformanceAddVideosPanel } from './performance/PerformanceAddVideosPanel';
import { filterAcceptedPerformanceVideoFiles } from './performance/filterAcceptedPerformanceVideoFiles';
import { inspectPerformanceVideoSource } from './performance/inspectPerformanceVideoSource';
import { PerformanceEditorVideoCard } from './performance/PerformanceEditorVideoCard';
import { PerformanceVideoCompactRow } from './performance/PerformanceVideoCompactRow';
import { isVideoLinkInputDirty, videoToLinkInput } from './performance/performanceVideoLinkInput';
import type { PerformanceAddVideoSourceStripProps } from './performance/PerformanceAddVideoSourceStrip';
import { PerformanceEditorVideosDropZone } from './performance/PerformanceEditorVideosDropZone';
import { setEncoreDropSurface } from './song/encoreDropSurface';
import { readyStagedUploads } from '../../shared/upload/stagedUploads';
import { useLabsStagedUploads } from '../../shared/upload/useLabsStagedUploads';

type PendingLinkVideo = {
  /**
   * The id the row will keep once saved.
   *
   * Staged links used to get their id from `newPerformanceVideo` at save time, which meant the id
   * did not exist while the link was being resolved — so a foreign-copy registration, which is
   * keyed by video id, had nothing to anchor to and the copy silently never ran. Minting it here
   * makes the staged row identifiable before it is saved.
   */
  id: string;
  externalVideoUrl?: string;
  videoTargetDriveFileId?: string;
  videoShortcutDriveFileId?: string;
  displayName?: string;
};

/** Thrown inside the staged commit to keep the files staged without reporting an error. */
const SAVE_STOPPED = Symbol('performance save stopped');

function buildVideoLinkDrafts(videos: { id: string; externalVideoUrl?: string; videoTargetDriveFileId?: string; videoShortcutDriveFileId?: string }[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const video of videos) {
    map[video.id] = videoToLinkInput(video);
  }
  return map;
}

function newPerformance(songId: string, subjectKind: 'song' | 'original'): EncorePerformance {
  // ISO timestamps for createdAt/updatedAt are stored as instants and intentionally use UTC
  // (`toISOString`). The user-visible `date` field, however, is the **local calendar day** the
  // performance happened — slicing `YYYY-MM-DD` out of `toISOString()` would tip into tomorrow
  // any time the user logs an evening performance from a timezone west of UTC.
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    songId,
    // Omitted for songs so rows stay byte-identical to everything logged before originals could
    // be performed; only originals carry the discriminant.
    ...(subjectKind === 'original' ? { subjectKind: 'original' as const } : {}),
    date: calendarDateFromIsoTimestamp(),
    venueTag: '',
    createdAt: now,
    updatedAt: now,
  };
}

function isoDateFromDriveModified(modifiedTime?: string): string | null {
  if (!modifiedTime) return null;
  const trimmed = modifiedTime.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return calendarDateFromIsoTimestamp(trimmed);
}

function isoDateFromDriveFileMeta(meta: { createdTime?: string; modifiedTime?: string }): string | null {
  return isoDateFromDriveModified(meta.createdTime) ?? isoDateFromDriveModified(meta.modifiedTime);
}

type PerfDriveLinkFeedback =
  | null
  | { kind: 'loading' }
  | { kind: 'ok'; name: string }
  | { kind: 'folder' }
  | { kind: 'error'; message: string }
  | { kind: 'needs_signin' };


function normalizeDriveFileIdForCompare(raw: string | undefined | null): string {
  const t = raw?.trim();
  if (!t) return '';
  return parseDriveFileIdFromUrlOrId(t) ?? t;
}

export function PerformanceEditorDialog(props: {
  open: boolean;
  performance: EncorePerformance | null;
  songId: string;
  /** Which table `songId` points at. Defaults to a repertoire song. */
  subjectKind?: 'song' | 'original';
  /** Title to show when the subject is an original (originals are not in `songs`). */
  subjectTitle?: string;
  googleAccessToken: string | null;
  /** Distinct venue tags for autocomplete chips. */
  venueOptions: string[];
  /**
   * File handed in by the parent on open — typically a video the user dragged onto the song
   * page's performances section. The dialog stages it the same way `DragDropFileUpload`
   * would; identity comparison guards against re-staging on unrelated re-renders, so callers
   * can keep the prop set across renders without worry.
   */
  initialLocalVideoFile?: File | null;
  /** When true (edit mode), metadata fields stay read-only and saves append videos only. */
  addVideoMode?: boolean;
  /**
   * Shared metadata to start a NEW performance from — used by "add another song" on an event, so
   * a multi-song event is logged once rather than retyped per song. Ignored when editing an
   * existing performance. Carries date, venue and accompaniment; deliberately not the role.
   */
  initialSeed?: Pick<EncorePerformance, 'date' | 'venueTag' | 'accompanimentTags'> | null;
  onClose: () => void;
  onSave: (p: EncorePerformance) => Promise<void>;
  /** When set (edit mode only), shows a de-emphasized control to remove this row from the log (Drive files stay). */
  onDelete?: (id: string) => Promise<void>;
}): ReactElement {
  const {
    open,
    performance,
    songId,
    subjectKind = 'song',
    subjectTitle,
    googleAccessToken,
    venueOptions,
    initialLocalVideoFile,
    addVideoMode = false,
    initialSeed = null,
    onClose,
    onSave,
    onDelete,
  } = props;
  const { songs, repertoireExtras } = useEncore();
  const { withBlockingJob, startBlockingJob } = useEncoreBlockingJobs();
  const { uploadWithDuplicateCheck, registerUploadedDriveFile } = useEncoreDriveUploadDedup();
  const songForPerformance = useMemo(
    () => (subjectKind === 'original' ? null : (songs.find((s) => s.id === songId) ?? null)),
    [songs, songId, subjectKind],
  );
  const [draft, setDraft] = useState<EncorePerformance>(newPerformance(songId, subjectKind));

  /*
   * `syncVideoLinkInput` needs the current video count, but must NOT depend on `draft`.
   *
   * It used to close over `draft` directly. `applyLinkedVideo` calls `setDraft` and every branch
   * returns a freshly spread object, so the identity changed on every call even when the value did
   * not. That fed a cycle: setDraft -> new draft -> new syncVideoLinkInput -> new syncVideoFromInput
   * -> the debounce effect below re-runs -> another 200ms timer -> syncVideoLinkInput again. The
   * only thing that broke the cycle was `clearAddPanelLink()`, which lives on the SUCCESS path
   * only, so a Drive link the user cannot read span forever, re-hitting Drive every 200ms and
   * appending another video row to the draft each pass.
   *
   * Reading through a ref keeps the callback identity stable across draft edits. The 200ms debounce
   * means the effect below has long since committed this ref before any read.
   */
  /**
   * Videos pointing at a Drive file the user does not own, keyed by video id.
   *
   * Each renders a checked-by-default "Save a copy to my Drive" box on its own card, and the copy
   * runs inside the ordinary save alongside device uploads. See
   * {@link file://./../performance/foreignDriveVideoCopy.ts} for why this replaced a separate
   * copy button, and what broke when it was one.
   */
  const [foreignVideoSources, setForeignVideoSources] = useState<ForeignVideoSource[]>([]);
  /*
   * Read through a ref, not a dependency. The seed only matters when the dialog opens, and callers
   * naturally pass a fresh object literal each render — as a dependency that would re-run the reset
   * effect mid-edit and wipe whatever the user had typed.
   */
  const initialSeedRef = useRef(initialSeed);
  useEffect(() => {
    initialSeedRef.current = initialSeed;
  }, [initialSeed]);
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  const [videoInput, setVideoInput] = useState('');
  const [shortcutMsg, setShortcutMsg] = useState<string | null>(null);
  /**
   * Why the last action needs Google, shown with a sign-in button. Kept apart from `shortcutMsg` so
   * the button can never attach to an unrelated message, and only rendered while signed out, so it
   * clears itself the moment the sign-in popup returns a token.
   */
  const [signInPrompt, setSignInPrompt] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  /**
   * Device clips staged for upload on save (log + add-video), through the shared staging (ADR 0030):
   * each is checked when added, a file that can't be used stays listed with the reason, and Save is
   * the confirm. A failed save keeps them staged.
   */
  const stagedVideos = useLabsStagedUploads<File>({ inspect: inspectPerformanceVideoSource });
  const { stageFiles: stageVideoFiles, clear: clearStagedVideos, remove: removeStagedVideo } = stagedVideos;
  const pendingLocalVideoFiles = useMemo(
    () => readyStagedUploads(stagedVideos.items).map((item) => item.plan),
    [stagedVideos.items],
  );
  /** Staged link (YouTube / Drive) for add-video mode — appended on save only. */
  const [pendingLinkVideo, setPendingLinkVideo] = useState<PendingLinkVideo | null>(null);
  const pendingLinkVideoRef = useRef<PendingLinkVideo | null>(null);
  useEffect(() => {
    pendingLinkVideoRef.current = pendingLinkVideo;
  }, [pendingLinkVideo]);
  /** Per saved-video link field values while editing a performance. */
  const [videoLinkDrafts, setVideoLinkDrafts] = useState<Record<string, string>>({});
  /** When set, drive link feedback is shown on that saved video row only. */
  const [inlineLinkFeedbackVideoId, setInlineLinkFeedbackVideoId] = useState<string | null>(null);
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const [removeSubmitting, setRemoveSubmitting] = useState(false);
  /** Drive file id (normalized) tied to this row when the dialog opened — avoid overwriting the log date from Drive metadata on edit. */
  const initialDriveFileIdRef = useRef<string>('');
  const driveLookupGen = useRef(0);
  const [driveLinkFeedback, setDriveLinkFeedback] = useState<PerfDriveLinkFeedback>(null);
  const metadataLocked = Boolean(performance && addVideoMode);

  const venueList = useMemo(() => [...new Set(venueOptions.map((v) => v.trim()).filter(Boolean))].sort(), [venueOptions]);

  const browseDriveVideoFileId = useMemo(() => {
    const fromInput = parseDriveFileIdFromUrlOrId(videoInput.trim());
    if (fromInput) return fromInput;
    const fromDraft = draft.videoTargetDriveFileId?.trim();
    return fromDraft ? parseDriveFileIdFromUrlOrId(fromDraft) : null;
  }, [videoInput, draft.videoTargetDriveFileId]);

  useEffect(() => {
    if (open) {
      const base = normalizeEncorePerformance(
        performance
          ? { ...performance }
          : // Seed shared event metadata over the blank draft, never over a row being edited.
            { ...newPerformance(songId, subjectKind), ...(initialSeedRef.current ?? {}) },
      );
      setDraft(base);
      const primary = base.videos?.find((v) => v.id === base.primaryVideoId) ?? base.videos?.[0];
      initialDriveFileIdRef.current = normalizeDriveFileIdForCompare(primary?.videoTargetDriveFileId);
      if (addVideoMode) {
        setVideoLinkDrafts({});
      } else {
        setVideoLinkDrafts(buildVideoLinkDrafts(base.videos ?? []));
      }
      setVideoInput('');
      setShortcutMsg(null);
      setSignInPrompt(null);
      clearStagedVideos();
      setPendingLinkVideo(null);
      // Per-session staging state, like the two above: a source resolved in a previous editing
      // session describes a draft that no longer exists.
      setForeignVideoSources([]);
      setInlineLinkFeedbackVideoId(null);
      setRemoveConfirmOpen(false);
      setDriveLinkFeedback(null);
    }
  }, [open, performance, songId, subjectKind, initialLocalVideoFile, addVideoMode, clearStagedVideos]);

  useEffect(() => {
    if (open) {
      setEncoreDropSurface('performance-modal');
      return () => setEncoreDropSurface(null);
    }
    setEncoreDropSurface(null);
  }, [open]);

  const applyLinkedVideo = useCallback(
    (
      fields: {
        externalVideoUrl?: string;
        videoTargetDriveFileId?: string;
        videoShortcutDriveFileId?: string;
      },
      opts?: { targetVideoId?: string; appendNew?: boolean },
    ) => {
      setDraft((d) => {
        const normalized = normalizeEncorePerformance(d);
        const existing = [...(normalized.videos ?? [])];
        if (metadataLocked || opts?.appendNew) {
          // Idempotent on the source: this handler is debounced and re-fires whenever its identity
          // changes, so an unconditional append produced a second row per pass for one pasted link.
          const { videos: nextVideos, videoId } = upsertPerformanceVideoBySource(
            existing,
            fields,
            () => newPerformanceVideo(),
          );
          return syncPerformanceLegacyVideoFields({
            ...d,
            videos: nextVideos,
            primaryVideoId: normalized.primaryVideoId ?? nextVideos[0]?.id ?? videoId,
          });
        }
        if (opts?.targetVideoId) {
          const idx = existing.findIndex((v) => v.id === opts.targetVideoId);
          if (idx >= 0) {
            const nextVideos = [...existing];
            nextVideos[idx] = {
              ...nextVideos[idx]!,
              externalVideoUrl: fields.externalVideoUrl,
              videoTargetDriveFileId: fields.videoTargetDriveFileId,
              videoShortcutDriveFileId: fields.videoShortcutDriveFileId,
            };
            return syncPerformanceLegacyVideoFields({
              ...d,
              videos: nextVideos,
              primaryVideoId: normalized.primaryVideoId ?? nextVideos[0]?.id,
            });
          }
        }
        const primaryId = normalized.primaryVideoId ?? existing[0]?.id;
        if (primaryId) {
          const idx = existing.findIndex((v) => v.id === primaryId);
          const updated = {
            ...(idx >= 0 ? existing[idx]! : existing[0]!),
            externalVideoUrl: fields.externalVideoUrl,
            videoTargetDriveFileId: fields.videoTargetDriveFileId,
            videoShortcutDriveFileId: fields.videoShortcutDriveFileId,
          };
          const nextVideos = [...existing];
          if (idx >= 0) nextVideos[idx] = updated;
          else if (nextVideos[0]) nextVideos[0] = updated;
          return syncPerformanceLegacyVideoFields({ ...d, videos: nextVideos, primaryVideoId: primaryId });
        }
        const created = newPerformanceVideo(fields);
        return syncPerformanceLegacyVideoFields({
          ...d,
          videos: [created],
          primaryVideoId: created.id,
        });
      });
    },
    [metadataLocked],
  );

  type SyncVideoLinkOpts = {
    targetVideoId?: string;
    appendNew?: boolean;
    feedbackVideoId?: string | null;
    finishEditor?: boolean;
  };

  const syncVideoLinkInput = useCallback(
    async (input: string, opts?: SyncVideoLinkOpts) => {
      const existingVideoCount = normalizeEncorePerformance(draftRef.current).videos?.length ?? 0;
      const linkApplyOpts = metadataLocked
        ? ({ appendNew: true } as const)
        : opts?.targetVideoId
          ? ({ targetVideoId: opts.targetVideoId } as const)
          : opts?.appendNew || existingVideoCount > 0
            ? ({ appendNew: true } as const)
            : undefined;

      const applyFeedback = (feedback: PerfDriveLinkFeedback) => {
        if (opts?.feedbackVideoId) {
          setInlineLinkFeedbackVideoId(opts.feedbackVideoId);
        } else if (opts?.feedbackVideoId === null) {
          setInlineLinkFeedbackVideoId(null);
        }
        setDriveLinkFeedback(feedback);
      };

      const clearAddPanelLink = () => {
        setVideoInput('');
        setDriveLinkFeedback(null);
        setInlineLinkFeedbackVideoId(null);
      };

      const parsed = parsePerformanceVideoInput(input);
      if (parsed.kind === 'youtube') {
        applyFeedback(null);
        clearStagedVideos();
        if (metadataLocked) {
          setPendingLinkVideo({
            id: crypto.randomUUID(),
            externalVideoUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(parsed.videoId)}`,
            displayName: 'YouTube video',
          });
          setVideoInput('');
          setDriveLinkFeedback(null);
          return;
        }
        applyLinkedVideo(
          {
            externalVideoUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(parsed.videoId)}`,
            videoTargetDriveFileId: undefined,
            videoShortcutDriveFileId: undefined,
          },
          linkApplyOpts,
        );
        if (linkApplyOpts?.appendNew && opts?.finishEditor !== false) clearAddPanelLink();
        return;
      }
      if (parsed.kind === 'external') {
        applyFeedback(null);
        clearStagedVideos();
        if (metadataLocked) {
          setPendingLinkVideo({ id: crypto.randomUUID(), externalVideoUrl: parsed.url, displayName: 'External video' });
          setVideoInput('');
          setDriveLinkFeedback(null);
          return;
        }
        applyLinkedVideo(
          { externalVideoUrl: parsed.url, videoTargetDriveFileId: undefined, videoShortcutDriveFileId: undefined },
          linkApplyOpts,
        );
        if (linkApplyOpts?.appendNew && opts?.finishEditor !== false) clearAddPanelLink();
        return;
      }
      if (parsed.kind === 'drive-folder') {
        clearStagedVideos();
        applyFeedback({ kind: 'folder' });
        return;
      }
      if (parsed.kind === 'drive') {
        clearStagedVideos();
        const fileIdForMeta = parsed.fileId;
        const gen = ++driveLookupGen.current;
        const isNewDriveLink = fileIdForMeta !== initialDriveFileIdRef.current;
        const shouldSetDateFromDriveMeta = !metadataLocked && (performance == null || isNewDriveLink);
        if (!metadataLocked) {
          applyLinkedVideo(
            { videoTargetDriveFileId: fileIdForMeta, externalVideoUrl: undefined, videoShortcutDriveFileId: undefined },
            linkApplyOpts,
          );
        }

        if (!googleAccessToken) {
          if (metadataLocked) {
            setPendingLinkVideo({ id: crypto.randomUUID(), videoTargetDriveFileId: fileIdForMeta, displayName: 'Drive video' });
          }
          applyFeedback({ kind: 'needs_signin' });
          return;
        }

        applyFeedback({ kind: 'loading' });
        try {
          const resolvedDriveFileId = fileIdForMeta;
          // Ownership comes from the shortcut's target: a shortcut the user made to a friend's
          // file reports itself as theirs, and trusting it stored a pointer at the friend's file.
          const planned = await planDriveFileImport(googleAccessToken, fileIdForMeta);
          if (gen !== driveLookupGen.current) return;
          if (!planned.ok) {
            if (planned.reason === 'folder') {
              applyFeedback({ kind: 'folder' });
              return;
            }
            applyFeedback({
              kind: 'error',
              message:
                planned.reason === 'google-native'
                  ? describeDriveFileImportRejection('google-native', 'a video file')
                  : 'Could not open this in Drive. Check the link and try again.',
            });
            return;
          }
          const { plan } = planned;
          const displayName = plan.name;
          /*
           * Readable, but someone else's. Linking to their file id looks like it works and then
           * rots: it depends on their sharing settings, their retention, and their account still
           * existing, and it never enters her own Drive backup.
           *
           * The video is already attached at this point, so it stays attached and gains a
           * checked-by-default "save a copy" box on its own card. The copy itself waits for save —
           * this runs on a 200ms debounce as the field changes, and pulling a multi-gigabyte video
           * into someone's Drive on a keystroke is not on. Staging it is also what device uploads
           * already do, so both video sources now behave the same way.
           */
          /*
           * Which row will hold this source. The copy registry is keyed by video id, so this has
           * to resolve in BOTH modes or the copy never runs.
           *
           * In add-video mode the link is staged rather than applied, so it is not in the draft and
           * the old lookup found nothing — it registered no source, planned no copy, and saved a
           * pointer at a stranger's file. That is the "it never uploaded" report: the copy step was
           * skipped entirely, silently, for exactly the flow that needed it.
           */
          const stagedPending = pendingLinkVideoRef.current;
          const sourceVideoId = metadataLocked
            ? stagedPending?.videoTargetDriveFileId === resolvedDriveFileId && stagedPending.id
              ? stagedPending.id
              : crypto.randomUUID()
            : (normalizeEncorePerformance(draftRef.current).videos ?? []).find(
                (v) => v.videoTargetDriveFileId === resolvedDriveFileId,
              )?.id;

          if (plan.kind === 'copy' && sourceVideoId) {
            setForeignVideoSources((sources) =>
              upsertForeignVideoSource(sources, {
                videoId: sourceVideoId,
                fileId: resolvedDriveFileId,
                name: displayName,
                copyRequested: true,
              }),
            );
          }
          applyFeedback({ kind: 'ok', name: displayName });
          if (metadataLocked) {
            setPendingLinkVideo({
              id: sourceVideoId ?? crypto.randomUUID(),
              videoTargetDriveFileId: fileIdForMeta,
              displayName,
            });
            setVideoInput('');
            return;
          }
          if (linkApplyOpts?.appendNew && opts?.finishEditor !== false) clearAddPanelLink();
          const day = isoDateFromDriveFileMeta(plan);
          if (day && shouldSetDateFromDriveMeta) {
            setDraft((d) => ({ ...d, date: day }));
          }
          const guessedVenue = suggestPerformanceVenueFromFile(venueList, plan.name).trim();
          if (guessedVenue && shouldSetDateFromDriveMeta) {
            setDraft((d) => ({
              ...d,
              venueTag: d.venueTag.trim() ? d.venueTag : guessedVenue,
            }));
          }
        } catch {
          if (gen !== driveLookupGen.current) return;
          applyFeedback({
            kind: 'error',
            message: 'Could not open this in Drive. Check the link and try again.',
          });
        }
        return;
      }
      if (parsed.kind === 'empty') {
        applyFeedback(null);
        if (metadataLocked) {
          setPendingLinkVideo(null);
          return;
        }
        if (opts?.targetVideoId) {
          applyLinkedVideo(
            { externalVideoUrl: undefined, videoTargetDriveFileId: undefined, videoShortcutDriveFileId: undefined },
            { targetVideoId: opts.targetVideoId },
          );
          return;
        }
        if (existingVideoCount > 0 || performance) return;
        setDraft((d) =>
          syncPerformanceLegacyVideoFields({
            ...d,
            externalVideoUrl: undefined,
            videoTargetDriveFileId: undefined,
            videoShortcutDriveFileId: undefined,
            videos: undefined,
            primaryVideoId: undefined,
          }),
        );
      }
    },
    [googleAccessToken, performance, venueList, applyLinkedVideo, metadataLocked, clearStagedVideos],
  );

  const syncVideoFromInput = useCallback(
    () => syncVideoLinkInput(videoInput, { feedbackVideoId: null }),
    [syncVideoLinkInput, videoInput],
  );

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!open) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void syncVideoFromInput();
    }, 200);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [open, syncVideoFromInput]);

  const handleSave = async () => {
    const now = new Date().toISOString();
    let videos = [...(normalizeEncorePerformance(draft).videos ?? [])];
    let primaryVideoId = draft.primaryVideoId ?? videos[0]?.id;

    if (metadataLocked && pendingLocalVideoFiles.length === 0 && !pendingLinkVideo) {
      setShortcutMsg('Choose a video before saving.');
      return;
    }

    /** Upload staged device clips and append them as videos. Throws {@link SAVE_STOPPED} to keep them staged. */
    const uploadDeviceFiles = async (files: File[]) => {
      if (!googleAccessToken) throw SAVE_STOPPED;
      setUploading(true);
      setShortcutMsg(null);
      try {
        await withBlockingJob('Uploading performance video…', async (setProgress) => {
          setProgress(null);
          const layout = await ensureEncoreDriveLayout(googleAccessToken);
          const parent =
            resolveDriveUploadFolderId('performances', layout, repertoireExtras.driveUploadFolderOverrides) ??
            layout.performancesFolderId;
          if (!parent?.trim()) {
            throw new Error('Performances folder is not ready yet.');
          }
          const venueForNaming = draft.venueTag.trim() || 'Venue';
          const perfLabel = `${draft.venueTag.trim() || 'Venue'} · Video`;
          const fileCount = files.length;

          for (let fileIndex = 0; fileIndex < fileCount; fileIndex += 1) {
            const file = files[fileIndex]!;
            const { extension } = splitFileNameExtension(file.name);
            const desiredName = buildPerformanceVideoName(
              { date: draft.date, venueTag: venueForNaming },
              songForPerformance ?? (subjectTitle ? { title: subjectTitle, artist: '' } : null),
              extension,
              { omitArtist: subjectKind === 'original' },
            );
            const uploadedId = await uploadWithDuplicateCheck({
              file,
              uploadNew: async () => {
                const created = await driveUploadFileResumable(
                  googleAccessToken,
                  file,
                  [parent.trim()],
                  desiredName,
                  {
                    onProgress: ({ bytesSent, bytesTotal, phase }) => {
                      const fileFrac = bytesTotal > 0 ? bytesSent / bytesTotal : 0;
                      setProgress((fileIndex + fileFrac) / fileCount);
                      if (phase === 'waiting') {
                        setShortcutMsg('Waiting on Google Drive to resume upload…');
                      } else if (phase === 'uploading') {
                        setShortcutMsg(null);
                      }
                    },
                  },
                );
                await registerUploadedDriveFile(created.id, perfLabel);
                return created.id;
              },
              reuseExisting: async (driveFileId) => {
                await registerUploadedDriveFile(driveFileId, perfLabel);
                return driveFileId;
              },
            });
            if (!uploadedId) throw SAVE_STOPPED;
            setProgress((fileIndex + 1) / fileCount);
            const uploadedVideo = newPerformanceVideo({ videoTargetDriveFileId: uploadedId });
            if (videos.length === 0) {
              videos = [uploadedVideo];
              primaryVideoId = uploadedVideo.id;
            } else {
              videos = [...videos, uploadedVideo];
              primaryVideoId = primaryVideoId ?? videos[0]?.id;
            }
          }
          setProgress(1);
        });
      } catch (e) {
        if (e !== SAVE_STOPPED) setShortcutMsg(`Upload failed: ${e instanceof Error ? e.message : String(e)}`);
        setUploading(false);
        throw SAVE_STOPPED;
      }
      setUploading(false);
    };

    /**
     * Copies, then the write. Throws {@link SAVE_STOPPED} when it stops early, so staged device
     * clips stay for another Save.
     */
    const finishSave = async () => {
      /*
       * Take copies of any videos still pointing at someone else's Drive, in the same save the user
       * just started — not a second workflow they have to notice and run themselves.
       *
       * Runs after the device-upload stage so both kinds of pending video resolve before the row is
       * written, and rewrites in place, so one pasted link stays one video.
       */
      const copyTasks = planForeignVideoCopies(videos, foreignVideoSources);
      if (copyTasks.length > 0) {
        if (!googleAccessToken) {
          setSignInPrompt('Sign in to save a copy of this video to your Drive.');
          throw SAVE_STOPPED;
        }
        setUploading(true);
        setShortcutMsg(null);
        /*
         * `startBlockingJob`, not `withBlockingJob`: the label has to change as the copy moves between
         * stages. The first version showed one static label over a bar pinned at 0% for the whole
         * download, about a minute on a real video, and it read as broken.
         */
        const copyPosition = { index: 0, count: copyTasks.length };
        const copyJob = startBlockingJob(
          foreignVideoCopyJobLabel({ stage: 'preparing', fraction: null }, copyPosition),
        );
        let lastCopyReportAt = 0;
        let lastCopyStage: DriveCopyProgress['stage'] | null = null;
        const reportCopyProgress = (progress: DriveCopyProgress) => {
          // A download streams thousands of chunks; re-rendering the snackbar on each one is waste.
          // Stage changes always go through so the words never lag the work.
          const now = Date.now();
          if (progress.stage === lastCopyStage && now - lastCopyReportAt < 100) return;
          lastCopyReportAt = now;
          lastCopyStage = progress.stage;
          copyJob.updateLabel(foreignVideoCopyJobLabel(progress, copyPosition));
          copyJob.updateProgress(foreignVideoCopyBatchFraction(progress, copyPosition));
        };
        try {
          const layout = await ensureEncoreDriveLayout(googleAccessToken);
          const parent =
            resolveDriveUploadFolderId('performances', layout, repertoireExtras.driveUploadFolderOverrides) ??
            layout.performancesFolderId;
          if (!parent?.trim()) throw new Error('Performances folder is not ready yet.');

          const copied: { videoId: string; copiedFileId: string }[] = [];
          /*
           * A copy needs the source's bytes. The session BFF signs in with `drive.readonly`, so the
           * session token usually reads them. Builds without the BFF hold only `drive.file`, which
           * reads the NAME of a friend's file (so the link resolves) but not its bytes; Drive answers
           * 403/404. `executeDriveFileImport` then asks for `drive.readonly` once and retries.
           */
          let copyToken = googleAccessToken;
          let broadened: Promise<string> | null = null;
          // One consent prompt, then reuse the broadened token for the rest of the batch.
          const requestReadAccess = () => {
            if (!broadened) {
              copyJob.updateLabel('Waiting for Google permission to read the shared video…');
              copyJob.updateProgress(null);
              broadened = ensureDriveCopyAccessToken().then((token) => (copyToken = token));
            }
            return broadened;
          };
          for (let index = 0; index < copyTasks.length; index += 1) {
            const task = copyTasks[index]!;
            copyPosition.index = index;
            const result = await executeDriveFileImport(
              { kind: 'copy', sourceFileId: task.sourceFileId, name: task.name, mimeType: null },
              {
                accessToken: copyToken,
                parentFolderId: parent.trim(),
                requestReadAccess,
                onProgress: reportCopyProgress,
              },
            );
            copied.push({ videoId: task.videoId, copiedFileId: result.fileId });
          }
          videos = applyForeignVideoCopies(videos, copied);
          // The copy repointed these videos at the user's own files, so the sources that drove
          // it no longer describe anything. Keeping them is what left "Save a copy to my Drive"
          // on a video that had already been copied.
          const copiedVideos = videos;
          setForeignVideoSources((sources) => pruneStaleForeignVideoSources(sources, copiedVideos));
          copyJob.updateProgress(1);
        } catch (error) {
          const reason = classifyDriveCopyFailure(error);
          setShortcutMsg(
            reason === 'no-access' || reason === 'not-found'
              ? 'Could not read that video from Drive. If a permission prompt appeared, accept it and save again; otherwise check that this Google account can open the link.'
              : reason === 'not-a-file'
                ? 'That link is a Google Doc, not a video file.'
                : 'Could not save a copy to your Drive. Check your connection and Drive storage, then try again.',
          );
          setUploading(false);
          throw SAVE_STOPPED;
        } finally {
          copyJob.end();
        }
        setUploading(false);
      }

      const withVideos: EncorePerformance = syncPerformanceLegacyVideoFields({
        ...draft,
        venueTag: draft.venueTag.trim() || 'Venue',
        date: draft.date,
        accompanimentTags:
          draft.accompanimentTags && draft.accompanimentTags.length > 0 ? draft.accompanimentTags : undefined,
        notes: draft.notes?.trim() || undefined,
        videos: videos.length > 0 ? videos : undefined,
        primaryVideoId: primaryVideoId || undefined,
        updatedAt: now,
        createdAt: draft.createdAt || now,
      });
      await onSave(withVideos);
      onClose();
    };

    if (pendingLocalVideoFiles.length > 0) {
      if (!googleAccessToken) {
        setSignInPrompt('Sign in to upload this video to your Drive.');
        return;
      }
      try {
        // Save is this surface's confirm: the clips leave the staged list only once the row is written.
        await stagedVideos.confirm(async (ready) => {
          await uploadDeviceFiles(ready.map((item) => item.plan));
          await finishSave();
        });
      } catch (e) {
        if (e !== SAVE_STOPPED) throw e;
      }
      return;
    }
    if (pendingLinkVideo) {
      // Keep the staged id — the foreign-copy registration is anchored to it — and drop
      // `displayName`, which is a caption for the staging UI and not part of the stored video.
      const stagedFields = {
        id: pendingLinkVideo.id,
        externalVideoUrl: pendingLinkVideo.externalVideoUrl,
        videoTargetDriveFileId: pendingLinkVideo.videoTargetDriveFileId,
        videoShortcutDriveFileId: pendingLinkVideo.videoShortcutDriveFileId,
      };
      const upserted = upsertPerformanceVideoBySource(videos, stagedFields, () =>
        newPerformanceVideo({ id: stagedFields.id }),
      );
      videos = upserted.videos;
      primaryVideoId = primaryVideoId ?? videos[0]?.id;
    }
    try {
      await finishSave();
    } catch (e) {
      if (e !== SAVE_STOPPED) throw e;
    }
  };

  const handleConfirmRemoveFromLog = async () => {
    if (!performance?.id || !onDelete) return;
    setRemoveSubmitting(true);
    try {
      await onDelete(performance.id);
      setRemoveConfirmOpen(false);
      onClose();
    } finally {
      setRemoveSubmitting(false);
    }
  };

  const appendLocalVideoFiles = useCallback(
    (files: File[]) => {
      if (!googleAccessToken || files.length === 0) return;
      // The first usable clip names the performance: its venue and date fill the empty fields.
      const first = filterAcceptedPerformanceVideoFiles(files).find((file) => file.size > 0);
      // A usable clip replaces a staged link. Files that can't be used leave the link alone.
      if (first) {
        setDriveLinkFeedback(null);
        setPendingLinkVideo(null);
        setVideoInput('');
      }
      if (!metadataLocked && pendingLocalVideoFiles.length === 0 && first) {
        setDraft((d) => {
          const guessedVenue = suggestPerformanceVenueFromFile(venueList, first.name);
          const dateFromFileName = performance == null ? guessIsoDateFromFreeText(first.name) : null;
          return {
            ...d,
            date: dateFromFileName ?? d.date,
            venueTag: d.venueTag.trim() ? d.venueTag : guessedVenue || d.venueTag,
          };
        });
      }
      // Every file is staged; one that can't be used stays listed with the reason (ADR 0030).
      stageVideoFiles(files);
      setShortcutMsg(null);
    },
    [googleAccessToken, performance, venueList, metadataLocked, pendingLocalVideoFiles.length, stageVideoFiles],
  );

  /**
   * Pick up a file the parent staged on our behalf — typically a video dragged onto the song
   * page's performances section. We track the last-consumed File identity so unrelated parent
   * re-renders that keep the same prop value don't re-stage and clobber the user's edits.
   * Cleared on close so the next open with a fresh file always re-stages.
   */
  const consumedInitialFileRef = useRef<File | null>(null);
  useEffect(() => {
    if (!open) {
      consumedInitialFileRef.current = null;
      return;
    }
    if (!initialLocalVideoFile) return;
    if (consumedInitialFileRef.current === initialLocalVideoFile) return;
    consumedInitialFileRef.current = initialLocalVideoFile;
    appendLocalVideoFiles([initialLocalVideoFile]);
  }, [open, initialLocalVideoFile, appendLocalVideoFiles]);

  const draftVideos = useMemo(() => normalizeEncorePerformance(draft).videos ?? [], [draft]);
  const primaryVideo = useMemo(() => getPrimaryPerformanceVideo(draft), [draft]);

  const stagedDeviceFiles = useMemo(
    () =>
      stagedVideos.items.flatMap((item) =>
        item.source.kind === 'file'
          ? [{ id: item.id, file: item.source.file, refusal: item.status === 'rejected' ? item.message : undefined }]
          : [],
      ),
    [stagedVideos.items],
  );

  const handleRemovePendingLinkVideo = useCallback(() => {
    setPendingLinkVideo(null);
    setVideoInput('');
    setDriveLinkFeedback(null);
  }, []);

  const handleKeepExistingVideo = useCallback(() => {
    clearStagedVideos();
    setPendingLinkVideo(null);
    setDriveLinkFeedback(null);
    const primary = getPrimaryPerformanceVideo(draft);
    setVideoInput(primary ? videoToLinkInput(primary) : '');
  }, [draft, clearStagedVideos]);

  const handleInlineVideoLinkBlur = useCallback(
    (videoId: string) => {
      void syncVideoLinkInput(videoLinkDrafts[videoId] ?? '', {
        targetVideoId: videoId,
        feedbackVideoId: videoId,
      });
    },
    [syncVideoLinkInput, videoLinkDrafts],
  );

  const handleRevertInlineVideoLink = useCallback(
    (video: { id: string; externalVideoUrl?: string; videoTargetDriveFileId?: string; videoShortcutDriveFileId?: string }) => {
      setVideoLinkDrafts((prev) => ({ ...prev, [video.id]: videoToLinkInput(video) }));
      setInlineLinkFeedbackVideoId((current) => {
        if (current === video.id) setDriveLinkFeedback(null);
        return current === video.id ? null : current;
      });
    },
    [],
  );

  const routeDroppedVideoFiles = useCallback(
    (files: File[]) => {
      if (!googleAccessToken) {
        setSignInPrompt('Sign in to upload this video to your Drive.');
        return;
      }
      appendLocalVideoFiles(files);
    },
    [googleAccessToken, appendLocalVideoFiles],
  );

  const videoDropEnabled = Boolean(open && googleAccessToken && !uploading);

  const stagedLinkLabel =
    pendingLinkVideo?.displayName ??
    (driveLinkFeedback?.kind === 'ok' ? driveLinkFeedback.name : null) ??
    (videoInput.trim() || null);

  const isEditingSavedPerformance = Boolean(performance && !metadataLocked);
  const primaryVideoIdInDraft = draft.primaryVideoId ?? draftVideos[0]?.id;

  const addVideoSourceStrip: PerformanceAddVideoSourceStripProps = useMemo(
    () => ({
      videoInput,
      onVideoInputChange: setVideoInput,
      onVideoInputBlur: () => void syncVideoFromInput(),
      driveLinkFeedback,
      browseDriveVideoFileId,
      onPickFiles: routeDroppedVideoFiles,
      pickerDisabled: !googleAccessToken || uploading,
      uploading,
      hasQueuedVideos:
        draftVideos.length > 0 || pendingLocalVideoFiles.length > 0 || Boolean(pendingLinkVideo),
    }),
    [
      videoInput,
      syncVideoFromInput,
      driveLinkFeedback,
      browseDriveVideoFileId,
      routeDroppedVideoFiles,
      googleAccessToken,
      uploading,
      draftVideos.length,
      pendingLocalVideoFiles.length,
      pendingLinkVideo,
    ],
  );

  const pendingLinkRows = useMemo(
    () =>
      metadataLocked && pendingLinkVideo
        ? [
            {
              id: 'pending-link',
              label: stagedLinkLabel ?? 'Linked video',
              onRemove: handleRemovePendingLinkVideo,
            },
          ]
        : [],
    [metadataLocked, pendingLinkVideo, stagedLinkLabel, handleRemovePendingLinkVideo],
  );

  const buildInlineLinkProps = useCallback(
    (video: (typeof draftVideos)[number]) => ({
      value: videoLinkDrafts[video.id] ?? videoToLinkInput(video),
      onChange: (value: string) => setVideoLinkDrafts((prev) => ({ ...prev, [video.id]: value })),
      onBlur: () => handleInlineVideoLinkBlur(video.id),
      onRevert: () => handleRevertInlineVideoLink(video),
      showRevert: isVideoLinkInputDirty(video, videoLinkDrafts[video.id] ?? videoToLinkInput(video)),
      driveLinkFeedback: inlineLinkFeedbackVideoId === video.id ? driveLinkFeedback : null,
      browseDriveVideoFileId:
        parseDriveFileIdFromUrlOrId((videoLinkDrafts[video.id] ?? '').trim()) ??
        parseDriveFileIdFromUrlOrId(video.videoTargetDriveFileId ?? '') ??
        parseDriveFileIdFromUrlOrId(video.videoShortcutDriveFileId ?? ''),
      disabled: uploading,
    }),
    [
      videoLinkDrafts,
      handleInlineVideoLinkBlur,
      handleRevertInlineVideoLink,
      inlineLinkFeedbackVideoId,
      driveLinkFeedback,
      uploading,
    ],
  );

  const handleRemoveSavedVideo = useCallback(
    (videoId: string) => {
      setVideoLinkDrafts((prev) => {
        const next = { ...prev };
        delete next[videoId];
        return next;
      });
      if (inlineLinkFeedbackVideoId === videoId) {
        setInlineLinkFeedbackVideoId(null);
        setDriveLinkFeedback(null);
      }
      setDraft((d) => {
        const normalized = normalizeEncorePerformance(d);
        const nextVideos = (normalized.videos ?? []).filter((v) => v.id !== videoId);
        const nextPrimary =
          d.primaryVideoId === videoId ? nextVideos[0]?.id : d.primaryVideoId ?? nextVideos[0]?.id;
        return syncPerformanceLegacyVideoFields({
          ...d,
          videos: nextVideos.length > 0 ? nextVideos : undefined,
          primaryVideoId: nextPrimary,
          externalVideoUrl: undefined,
          videoTargetDriveFileId: undefined,
          videoShortcutDriveFileId: undefined,
        });
      });
    },
    [inlineLinkFeedbackVideoId],
  );

  const renderVideoStack = (opts: { hideSavedVideos?: boolean }) => (
    <Stack spacing={PERFORMANCE_EDITOR_SECTION_FIELD_SPACING}>
      {!opts.hideSavedVideos
        ? draftVideos.map((video) =>
            isEditingSavedPerformance ? (
              <PerformanceEditorVideoCard
                key={video.id}
                video={video}
                performanceShell={draft}
                isPrimary={video.id === primaryVideoIdInDraft}
                googleAccessToken={googleAccessToken}
                inlineLink={buildInlineLinkProps(video)}
                uploading={uploading}
                playbackActive={open}
                foreignCopy={(() => {
                  const source = liveForeignSourceForVideo(foreignVideoSources, video);
                  if (!source) return undefined;
                  return {
                    copyRequested: source.copyRequested,
                    onCopyRequestedChange: (next: boolean) =>
                      setForeignVideoSources((sources) =>
                        setForeignVideoCopyRequested(sources, video.id, next),
                      ),
                  };
                })()}
                onSetPrimary={
                  draftVideos.length > 1
                    ? () => setDraft((d) => syncPerformanceLegacyVideoFields({ ...d, primaryVideoId: video.id }))
                    : undefined
                }
                onRemove={() => handleRemoveSavedVideo(video.id)}
              />
            ) : (
              <PerformanceVideoCompactRow
                key={video.id}
                video={video}
                performanceShell={draft}
                isPrimary={video.id === primaryVideoIdInDraft}
                googleAccessToken={googleAccessToken}
                onSetPrimary={
                  draftVideos.length > 1
                    ? () => setDraft((d) => syncPerformanceLegacyVideoFields({ ...d, primaryVideoId: video.id }))
                    : undefined
                }
                onRemove={() => handleRemoveSavedVideo(video.id)}
              />
            ),
          )
        : null}
      <PerformanceAddVideosPanel
        deviceFiles={stagedDeviceFiles}
        linkRows={pendingLinkRows}
        uploading={uploading}
        onRemoveDeviceFile={removeStagedVideo}
        sourceStrip={addVideoSourceStrip}
        playbackActive={open}
        onKeepExistingVideo={
          primaryVideo && !metadataLocked && pendingLocalVideoFiles.length === 1
            ? handleKeepExistingVideo
            : undefined
        }
      />
    </Stack>
  );

  const shortcutSeverity = shortcutMsg?.startsWith('Upload failed:') ? 'error' : 'info';

  return (
    <Fragment>
      <Dialog
        open={open}
        onClose={onClose}
        fullWidth
        maxWidth="md"
        aria-labelledby="perf-editor-title"
      >
        <DialogTitle id="perf-editor-title" sx={encoreDialogTitleSx}>
          {metadataLocked ? 'Add video to performance' : performance ? 'Edit performance' : 'Log performance'}
          {(songForPerformance || subjectTitle) && !metadataLocked ? (
            <Typography
              component="div"
              variant="body2"
              sx={{
                color: "text.secondary",
                mt: 0.5,
                fontWeight: 600,
                lineHeight: 1.4
              }}>
              {songForPerformance?.title ?? subjectTitle}
              {songForPerformance?.artist ? (
                <>
                  {' '}
                  <Box component="span" sx={{ fontWeight: 500 }}>
                    · {songForPerformance.artist}
                  </Box>
                </>
              ) : subjectKind === 'original' ? (
                <>
                  {' '}
                  <Box component="span" sx={{ fontWeight: 500 }}>
                    · Original
                  </Box>
                </>
              ) : null}
            </Typography>
          ) : null}
        </DialogTitle>
      <DialogContent sx={encoreDialogContentSx}>
        <Stack spacing={2.5}>
          {metadataLocked && performance ? (
            <>
              <PerformanceContextSummary
                performance={performance}
                googleAccessToken={googleAccessToken}
                song={
                  songForPerformance
                    ? {
                        title: songForPerformance.title,
                        artist: songForPerformance.artist,
                        albumArtUrl: songForPerformance.albumArtUrl,
                      }
                    : subjectTitle
                      ? // Artist stays blank for an original — it means "who wrote/recorded this",
                        // and filling it with the word "Original" makes the alt text read
                        // "<Title> by Original". The dialog title already carries the kind.
                        { title: subjectTitle, artist: '' }
                      : null
                }
              />
              <PerformanceEditorSection title="Video" caption="Drop a file anywhere below, or add from the panel.">
                <PerformanceEditorVideosDropZone
                  enabled={videoDropEnabled}
                  onDropVideos={routeDroppedVideoFiles}
                  dropHint="Drop to add video"
                >
                  {renderVideoStack({ hideSavedVideos: true })}
                </PerformanceEditorVideosDropZone>
              </PerformanceEditorSection>
            </>
          ) : (
            <>
              <PerformanceEditorSection
                title="Performance details"
                caption="When and where you played, and what you played."
              >
                <PerformanceMetadataSection
                  draft={draft}
                  venueList={venueList}
                  onChange={(next) => setDraft(next)}
                />
              </PerformanceEditorSection>
              <PerformanceEditorSection
                title="Videos"
                caption={
                  isEditingSavedPerformance
                    ? 'Saved clips upload on save. Drop a file anywhere below to add more.'
                    : 'Drop a file anywhere below, or add from the panel.'
                }
              >
                <PerformanceEditorVideosDropZone
                  enabled={videoDropEnabled}
                  onDropVideos={routeDroppedVideoFiles}
                  dropHint="Drop to add video"
                >
                  {renderVideoStack({})}
                </PerformanceEditorVideosDropZone>
              </PerformanceEditorSection>
            </>
          )}
          {signInPrompt && !googleAccessToken ? <PerformanceSignInNotice message={signInPrompt} /> : null}
          {shortcutMsg ? (
            <Alert
              severity={shortcutSeverity}
              variant="outlined"
              sx={{ whiteSpace: 'pre-line', py: 0.25, '& .MuiAlert-message': { py: 0.5 } }}
            >
              {shortcutSeverity === 'error' ? shortcutMsg.replace(/^Upload failed:\s*/i, '') : shortcutMsg}
            </Alert>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions
        sx={{
          ...encoreDialogActionsSx,
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'nowrap',
          gap: 2,
        }}
      >
        <Box sx={{ minWidth: 0, flexShrink: 0 }}>
          {performance && onDelete && !metadataLocked ? (
            <Button
              type="button"
              variant="text"
              color="error"
              size="small"
              startIcon={<DeleteOutlineIcon sx={{ fontSize: 18 }} />}
              onClick={() => setRemoveConfirmOpen(true)}
              sx={{
                textTransform: 'none',
                fontWeight: 600,
                px: 0.5,
                '&:hover': {
                  bgcolor: (t) => `${t.palette.error.main}14`,
                },
              }}
            >
              Remove from log
            </Button>
          ) : null}
        </Box>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexShrink: 0, ml: 'auto' }}>
          <Button onClick={onClose} color="inherit">
            Cancel
          </Button>
          <Button onClick={() => void handleSave()} variant="contained" disabled={uploading}>
            {metadataLocked ? 'Add video' : 'Save'}
          </Button>
        </Stack>
      </DialogActions>
      </Dialog>
      <Dialog
        open={removeConfirmOpen}
        onClose={(_e, reason) => {
          if (removeSubmitting) return;
          if (reason === 'backdropClick' || reason === 'escapeKeyDown') setRemoveConfirmOpen(false);
        }}
        maxWidth="xs"
        fullWidth
        aria-labelledby="perf-remove-title"
      >
        <DialogTitle id="perf-remove-title" sx={encoreDialogTitleSx}>
          Remove this performance?
        </DialogTitle>
        <DialogContent sx={encoreDialogContentSx}>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary",
              lineHeight: 1.55
            }}>
            {
              "This removes it from your log and clears Encore's links to the video or URL. Files in Google Drive are not deleted."
            }
          </Typography>
        </DialogContent>
        <DialogActions sx={encoreDialogActionsSx}>
          <Button onClick={() => setRemoveConfirmOpen(false)} disabled={removeSubmitting} color="inherit">
            Cancel
          </Button>
          <Button
            onClick={() => void handleConfirmRemoveFromLog()}
            disabled={removeSubmitting}
            color="error"
            variant="contained"
          >
            Remove from log
          </Button>
        </DialogActions>
      </Dialog>
    </Fragment>
  );
}
