import Stack from '@mui/material/Stack';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { PracticeResourcesPanel } from '../../components/song/PracticeResourcesPanel';
import type { PracticeResourceGroup } from '../../components/song/practiceResourceGroups';
import { EncoreResourceLinksPanel } from '../../components/EncoreResourceLinksPanel';
import { EncoreMediaLinkRow } from '../../ui/EncoreMediaLinkRow';
import { EncoreStaticResourceHoverCard } from '../../components/EncoreStreamingHoverCard';
import { useOriginalsTakes } from './useOriginalsTakes';
import { OriginalsTakeAddMenu } from '../components/OriginalsTakeAddMenu';
import { useEncoreAuth } from '../../context/EncoreAuthContext';
import { useEncoreDriveUploadDedup } from '../../context/EncoreDriveUploadDedupContext';
import { uploadOriginalSongFile, type OriginalsUploadTarget } from '../originalsReferenceUpload';
import { appendBrainstormResource, appendSongReference } from '../originalsResourceLinks';
import { useLabsStagedFileUploads } from '../../../shared/upload/useLabsStagedFileUploads';
import { fileMatchesAccept } from '../../../shared/utils/fileMatchesAccept';
import { describeDriveWriteFailure } from '../../../shared/drive/describeDriveWriteFailure';
import { addResourceFromUrl } from '../../repertoire/encoreResourceLinks';
import { scheduleEncoreResourceLabelEnrichment } from '../../repertoire/encoreResourceLinkMeta';
import { extractFirstUrlFromDataTransfer } from '../../components/song/songMediaUrlDrop';
import { shouldEncoreMediaHubHighlightDrag } from '../../components/song/encoreDropSurface';
import { practiceResourceChipFieldSx } from '../../theme/encoreUiTokens';
import {
  eligibleOriginalsSlotsForDragDataTransfer,
  originalsFileDragRelevant,
} from '../originalsSongFileDrag';
import {
  ORIGINALS_BRAINSTORM_FILE_ACCEPT,
  ORIGINALS_REFERENCE_FILE_ACCEPT,
  ORIGINALS_SONG_FILE_SLOT_META,
  type OriginalsSongFileSlot,
} from '../originalsSongFileSlots';
import { preferredOriginalTake, type EncoreOriginalSong } from '../types';
import { OriginalsBrainstormDocChip } from '../components/OriginalsBrainstormDocChip';

export type OriginalsSongFilesPanelProps = {
  song: EncoreOriginalSong;
  onChange: (next: EncoreOriginalSong) => void;
  readOnly?: boolean;
  /** Opens the built-in Encore brainstorm doc editor. */
  onOpenBrainstorm?: () => void;
};

function patchSongTimestamp(song: EncoreOriginalSong): EncoreOriginalSong {
  return { ...song, updatedAt: new Date().toISOString() };
}

export function useOriginalsSongFilesPanel({
  song,
  onChange,
  readOnly = false,
  onOpenBrainstorm,
}: Pick<
  OriginalsSongFilesPanelProps,
  'song' | 'onChange' | 'readOnly' | 'onOpenBrainstorm'
>): {
  panel: ReactElement;
  resourceGroups: PracticeResourceGroup[];
} {
  const { googleAccessToken } = useEncoreAuth();
  const { uploadWithDuplicateCheck, registerUploadedDriveFile } = useEncoreDriveUploadDedup();
  // Takes go through the same controller as the Record-takes workspace, so both surfaces share
  // one add / replace / backup path instead of two copies that drift.
  const takes = useOriginalsTakes({ song, onChange, readOnly });
  const { saveFiles: saveTakeFiles } = takes;

  const [fileDragActive, setFileDragActive] = useState(false);
  const [hoveredSlot, setHoveredSlot] = useState<OriginalsSongFileSlot | null>(null);
  const [eligibleSlots, setEligibleSlots] = useState<Set<OriginalsSongFileSlot> | null>(null);
  const fileDragDepthRef = useRef(0);

  const songRef = useRef(song);
  songRef.current = song;

  const applySong = useCallback(
    (next: EncoreOriginalSong) => {
      songRef.current = next;
      onChange(next);
    },
    [onChange],
  );

  useEffect(() => {
    if (readOnly) {
      fileDragDepthRef.current = 0;
      setFileDragActive(false);
      setHoveredSlot(null);
      setEligibleSlots(null);
      return;
    }
    const onEnter = (e: DragEvent) => {
      if (!shouldEncoreMediaHubHighlightDrag()) return;
      if (!originalsFileDragRelevant(e.dataTransfer)) return;
      e.preventDefault();
      fileDragDepthRef.current += 1;
      setFileDragActive(true);
      setEligibleSlots(eligibleOriginalsSlotsForDragDataTransfer(e.dataTransfer));
    };
    const onLeave = () => {
      fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1);
      if (fileDragDepthRef.current === 0) {
        setFileDragActive(false);
        setHoveredSlot(null);
        setEligibleSlots(null);
      }
    };
    const onEnd = () => {
      fileDragDepthRef.current = 0;
      setFileDragActive(false);
      setHoveredSlot(null);
      setEligibleSlots(null);
    };
    const onDrop = (e: DragEvent) => {
      if (!originalsFileDragRelevant(e.dataTransfer)) return;
      onEnd();
    };
    const onDragOver = (e: DragEvent) => {
      if (!shouldEncoreMediaHubHighlightDrag()) return;
      if (originalsFileDragRelevant(e.dataTransfer)) {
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
  }, [readOnly]);

  // References and brainstorm files stage for review, then upload to Drive (ADR 0030). Both need
  // Drive: the signed-out fallback used to keep a blob: link that was gone on reload.
  const uploadOriginalFile = useCallback(
    async (file: File, target: OriginalsUploadTarget) => {
      const resource = await uploadOriginalSongFile(
        songRef.current,
        file,
        { googleAccessToken, uploadWithDuplicateCheck, registerUploadedDriveFile },
        target,
      );
      if (!resource) return;
      // Append to the song as it is now: a large upload takes a while.
      const cur = songRef.current;
      applySong(
        target === 'songReferences' ? appendSongReference(cur, resource) : appendBrainstormResource(cur, resource),
      );
    },
    [applySong, googleAccessToken, registerUploadedDriveFile, uploadWithDuplicateCheck],
  );

  const signedOutMessage = googleAccessToken ? null : 'Sign in with Google to save files here.';
  const describeUploadError = (error: unknown) => describeDriveWriteFailure(error).message;

  const referenceUploads = useLabsStagedFileUploads({
    accepts: (file) => fileMatchesAccept(file, ORIGINALS_REFERENCE_FILE_ACCEPT),
    outcome: 'Uploads to your Drive',
    unavailable: signedOutMessage,
    onCommit: (file) => uploadOriginalFile(file, 'songReferences'),
    describeError: describeUploadError,
    confirmLabel: (n) => (n === 1 ? 'Add reference' : `Add ${n} references`),
    title: 'References ready to add',
  });

  const brainstormUploads = useLabsStagedFileUploads({
    accepts: (file) => fileMatchesAccept(file, ORIGINALS_BRAINSTORM_FILE_ACCEPT),
    outcome: 'Uploads to your Drive',
    unavailable: signedOutMessage,
    onCommit: (file) => uploadOriginalFile(file, 'brainstormResources'),
    describeError: describeUploadError,
    confirmLabel: (n) => (n === 1 ? 'Add file' : `Add ${n} files`),
    title: 'Brainstorm files ready to add',
  });
  const { stageFiles: stageReferenceFiles, saveFiles: saveReferenceFiles } = referenceUploads;
  const { stageFiles: stageBrainstormFiles, saveFiles: saveBrainstormFiles } = brainstormUploads;

  /** A drop onto a slot saves at once (ADR 0030); the slot's own picker stages. */
  const saveDroppedFilesToSlot = useCallback(
    async (slot: OriginalsSongFileSlot, files: File[]) => {
      const list = files.filter(Boolean);
      if (list.length === 0 || readOnly) return;
      switch (slot) {
        case 'demoTakes':
          saveTakeFiles(list);
          break;
        case 'references':
          saveReferenceFiles(list);
          break;
        case 'brainstormRefs':
          saveBrainstormFiles(list);
          break;
      }
    },
    [saveTakeFiles, readOnly, saveBrainstormFiles, saveReferenceFiles],
  );

  const addReferenceLink = useCallback(
    (url: string, label: string) => {
      if (readOnly) return;
      const cur = songRef.current.songReferences ?? [];
      const added = addResourceFromUrl(cur, url, label || undefined);
      if (!added) return;
      applySong(patchSongTimestamp({ ...songRef.current, songReferences: added.next }));
      if (!label.trim()) {
        scheduleEncoreResourceLabelEnrichment(url, added.added.id, () => songRef.current.songReferences ?? [], (next) =>
          applySong(patchSongTimestamp({ ...songRef.current, songReferences: next })),
        );
      }
    },
    [applySong, readOnly],
  );

  const addBrainstormLink = useCallback(
    (url: string, label: string) => {
      if (readOnly) return;
      const cur = songRef.current.brainstormResources ?? [];
      const added = addResourceFromUrl(cur, url, label || undefined);
      if (!added) return;
      applySong(patchSongTimestamp({ ...songRef.current, brainstormResources: added.next }));
      if (!label.trim()) {
        scheduleEncoreResourceLabelEnrichment(
          url,
          added.added.id,
          () => songRef.current.brainstormResources ?? [],
          (next) => applySong(patchSongTimestamp({ ...songRef.current, brainstormResources: next })),
        );
      }
    },
    [applySong, readOnly],
  );

  const applyUrlToSlot = useCallback(
    (slot: OriginalsSongFileSlot, url: string) => {
      if (slot === 'demoTakes') return;
      if (slot === 'references') addReferenceLink(url, '');
      else addBrainstormLink(url, '');
    },
    [addBrainstormLink, addReferenceLink],
  );

  const onMediaSlotDragOver = useCallback(
    (slot: OriginalsSongFileSlot, e: ReactDragEvent<HTMLElement>) => {
      if (!originalsFileDragRelevant(e.dataTransfer)) return;
      if (eligibleSlots && !eligibleSlots.has(slot)) return;
      e.preventDefault();
      e.stopPropagation();
      setHoveredSlot(slot);
    },
    [eligibleSlots],
  );

  const onMediaSlotDragEnter = useCallback(
    (slot: OriginalsSongFileSlot, e: ReactDragEvent<HTMLElement>) => {
      if (!originalsFileDragRelevant(e.dataTransfer)) return;
      if (eligibleSlots && !eligibleSlots.has(slot)) return;
      e.preventDefault();
      setHoveredSlot(slot);
    },
    [eligibleSlots],
  );

  const onMediaSlotDragLeave = useCallback((slot: OriginalsSongFileSlot, e: ReactDragEvent<HTMLElement>) => {
    if (!originalsFileDragRelevant(e.dataTransfer)) return;
    const related = e.relatedTarget as Node | null;
    if (related && (e.currentTarget as HTMLElement).contains(related)) return;
    setHoveredSlot((h) => (h === slot ? null : h));
  }, []);

  const onMediaSlotDrop = useCallback(
    (slot: OriginalsSongFileSlot, e: ReactDragEvent<HTMLElement>) => {
      if (eligibleSlots && !eligibleSlots.has(slot)) return;
      if (e.dataTransfer.types.includes('Files')) {
        const files = Array.from(e.dataTransfer.files ?? []);
        if (files.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        void saveDroppedFilesToSlot(slot, files);
        return;
      }
      const url = extractFirstUrlFromDataTransfer(e.dataTransfer);
      if (!url) return;
      e.preventDefault();
      e.stopPropagation();
      applyUrlToSlot(slot, url);
    },
    [applyUrlToSlot, eligibleSlots, saveDroppedFilesToSlot],
  );

  const fileDrop = useMemo(
    () =>
      readOnly
        ? undefined
        : {
            globalFileDragActive: fileDragActive,
            hoveredSlot,
            eligibleSlots,
            onMediaSlotDragEnter,
            onMediaSlotDragLeave,
            onMediaSlotDragOver,
            onMediaSlotDrop,
          },
    [
      readOnly,
      fileDragActive,
      hoveredSlot,
      eligibleSlots,
      onMediaSlotDragEnter,
      onMediaSlotDragLeave,
      onMediaSlotDragOver,
      onMediaSlotDrop,
    ],
  );

  const demoTakesBody: ReactNode = (
    <>
      <Stack
        direction="row"
        useFlexGap
        sx={[{
          flexWrap: "wrap",
          alignItems: "center"
        }, (t) => practiceResourceChipFieldSx(t)]}>
        {takes.takes.map((t) => {
          const playable = takes.isPlayable(t);
          const openUrl = takes.driveOpenUrl(t);
          const download = takes.downloadProps(t);
          const row = (
            <EncoreMediaLinkRow
              slot="reference"
              isPrimary={takes.preferredTakeId === t.id}
              caption={t.label}
              openUrl={openUrl}
              openAriaLabel={`Open ${t.label}`}
              onMakePrimary={readOnly ? undefined : () => takes.setPreferred(t.id)}
              onRemove={readOnly ? undefined : () => takes.remove(t.id)}
            />
          );
          return (
            <EncoreStaticResourceHoverCard
              key={t.id}
              title={t.label}
              subtitle="Take"
              driveOpenUrl={openUrl}
              editNickname={readOnly ? undefined : t.label}
              onEditNicknameChange={readOnly ? undefined : (value) => takes.rename(t.id, value)}
              resourceNotes={t.notes ?? ''}
              onResourceNotesChange={readOnly ? undefined : (value) => takes.setNotes(t.id, value)}
              onPlay={() => takes.play(t)}
              isPlaying={takes.isPlaying(t.id)}
              playDisabled={false}
              playDisabledReason={
                playable ? undefined : 'Choose the audio file again to enable playback on this device'
              }
              download={download ?? undefined}
            >
              {row}
            </EncoreStaticResourceHoverCard>
          );
        })}
        {!readOnly && !takes.hasStaged ? <OriginalsTakeAddMenu takes={takes} variant="chip" /> : null}
      </Stack>
    </>
  );

  const referencesBody: ReactNode = (
    <EncoreResourceLinksPanel
      layout="practice-list"
      className="encore-originals-song-references"
      resources={song.songReferences ?? []}
      onChange={(next) => applySong(patchSongTimestamp({ ...songRef.current, songReferences: next }))}
      onAddLink={addReferenceLink}
      onUploadFiles={stageReferenceFiles}
      onDropFiles={saveReferenceFiles}
      emptyHint="Charts, PDFs, and other files you reference while writing or recording."
      addButtonLabel="Add reference"
      fileAccept={ORIGINALS_REFERENCE_FILE_ACCEPT}
      canUploadToDrive={Boolean(googleAccessToken)}
      readOnly={readOnly}
      hideAddButton={referenceUploads.hasStaged}
    />
  );

  const brainstormDocChip = (
    <OriginalsBrainstormDocChip song={song} onOpen={onOpenBrainstorm ?? (() => {})} />
  );

  const brainstormBody: ReactNode = (
    <EncoreResourceLinksPanel
      layout="practice-list"
      className="encore-originals-brainstorm-resources"
      resources={song.brainstormResources ?? []}
      onChange={(next) => applySong(patchSongTimestamp({ ...songRef.current, brainstormResources: next }))}
      onAddLink={addBrainstormLink}
      onUploadFiles={stageBrainstormFiles}
      onDropFiles={saveBrainstormFiles}
      emptyHint="Links and files you use while writing."
      addButtonLabel="Add to brainstorm"
      fileAccept={ORIGINALS_BRAINSTORM_FILE_ACCEPT}
      canUploadToDrive={Boolean(googleAccessToken)}
      readOnly={readOnly}
      hideAddButton={brainstormUploads.hasStaged}
      prepend={brainstormDocChip}
    />
  );

  const preferred = preferredOriginalTake(song);

  const resourceGroups: PracticeResourceGroup[] = [
    {
      id: 'demoTakes',
      anchorId: ORIGINALS_SONG_FILE_SLOT_META.demoTakes.anchorId,
      title: ORIGINALS_SONG_FILE_SLOT_META.demoTakes.title,
      subheader: ORIGINALS_SONG_FILE_SLOT_META.demoTakes.subheader,
      itemCount: song.takes.length,
      primarySummary: preferred?.label ?? null,
      body: demoTakesBody,
    },
    {
      id: 'references',
      anchorId: ORIGINALS_SONG_FILE_SLOT_META.references.anchorId,
      title: ORIGINALS_SONG_FILE_SLOT_META.references.title,
      subheader: ORIGINALS_SONG_FILE_SLOT_META.references.subheader,
      itemCount: song.songReferences?.length ?? 0,
      body: referencesBody,
    },
    {
      id: 'brainstormRefs',
      anchorId: ORIGINALS_SONG_FILE_SLOT_META.brainstormRefs.anchorId,
      title: ORIGINALS_SONG_FILE_SLOT_META.brainstormRefs.title,
      subheader: ORIGINALS_SONG_FILE_SLOT_META.brainstormRefs.subheader,
      itemCount: (song.brainstormResources?.length ?? 0) + 1,
      body: brainstormBody,
    },
  ];

  const panel = (
    <>
      {takes.hiddenInputs}
      <PracticeResourcesPanel<OriginalsSongFileSlot>
        groups={resourceGroups}
        fileDrop={fileDrop}
        ariaLabel="Song files"
      />
      {/*
        Reviews span the whole panel: inside a group they squeeze into the narrow body column. Each
        panel renders nothing when idle; it also lists dropped files while they save or when refused,
        which `hasStaged` (waiting for confirm) does not cover.
      */}
      <Stack spacing={1} sx={{ mt: 1, '&:empty': { display: 'none' } }}>
        {takes.stagedPanel}
        {referenceUploads.panel}
        {brainstormUploads.panel}
      </Stack>
    </>
  );

  return { panel, resourceGroups };
}
