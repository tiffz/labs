import AddPhotoAlternateIcon from '@mui/icons-material/AddPhotoAlternate';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent, type ReactElement } from 'react';

import { useLabsStagedFileUploads } from '../../../shared/upload/useLabsStagedFileUploads';
import {
  createVisualDevAsset,
  deleteVisualDevAsset,
  loadVisualDevBlobUrl,
} from '../../db/lyreflyProjectMutations';
import { ScriptEditorShell } from '../../script/ScriptEditorShell';
import { isScriptHtmlContent, parseScriptHtml } from '../../script/scriptHtmlParser';
import { parseScriptMarkdown } from '../../script/scriptLineParser';
import type {
  ComicProject,
  ScriptBlock,
  ScriptDocument,
  VisualDevAsset,
} from '../../types';
import type { ComicBubbleKind } from '../types';
import { extractDominantPaletteFromRgba } from '../engine/paletteImporters';

export type StudioDrawerKind = 'script' | 'reference' | null;

export type StudioSideDrawersProps = {
  openDrawer: StudioDrawerKind;
  onClose: () => void;
  project: ComicProject | null;
  scriptDoc: ScriptDocument | null;
  onScriptSaved: (doc: ScriptDocument) => void;
  visualAssets: VisualDevAsset[];
  droppedScriptBlockIds?: ReadonlySet<string>;
  onDropScriptBubble: (input: {
    kind: ComicBubbleKind;
    text: string;
    speaker?: string;
    scriptBlockId: string;
  }) => void;
  onSampleReferenceColor: (hex: string) => void;
  onExtractReferencePalette?: (hexes: string[]) => void;
};

type ReferenceImageCardProps = {
  asset: VisualDevAsset;
  onSampleColor: (hex: string) => void;
  onExtractPalette?: (hexes: string[]) => void;
  onDelete: () => void;
};

function ReferenceImageCard({
  asset,
  onSampleColor,
  onExtractPalette,
  onDelete,
}: ReferenceImageCardProps): ReactElement {
  const [url, setUrl] = useState<string | null>(null);
  const [pickedHex, setPickedHex] = useState<string | null>(null);
  const [extractedCount, setExtractedCount] = useState<number | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    void loadVisualDevBlobUrl(asset.id).then((loaded) => {
      if (cancelled) {
        if (loaded) URL.revokeObjectURL(loaded);
        return;
      }
      objectUrl = loaded;
      setUrl(loaded);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asset.id, asset.updatedAt]);

  const handleExtractColors = (): void => {
    const img = imgRef.current;
    if (!img || !onExtractPalette || img.naturalWidth === 0 || img.naturalHeight === 0) return;
    const scale = Math.min(1, 160 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    tmp.width = 0;
    tmp.height = 0;
    const swatches = extractDominantPaletteFromRgba(rgba, w, h, 6);
    if (swatches.length > 0) {
      onExtractPalette(swatches.map((s) => s.hex));
      setExtractedCount(swatches.length);
    }
  };

  const handleImageClick = (event: MouseEvent<HTMLButtonElement>): void => {
    const img = imgRef.current;
    if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) return;
    const rect = img.getBoundingClientRect();
    const isKeyboard = event.detail === 0;
    const x = isKeyboard
      ? Math.floor(img.naturalWidth / 2)
      : Math.max(0, Math.min(img.naturalWidth - 1, Math.floor(((event.clientX - rect.left) / Math.max(1, rect.width)) * img.naturalWidth)));
    const y = isKeyboard
      ? Math.floor(img.naturalHeight / 2)
      : Math.max(0, Math.min(img.naturalHeight - 1, Math.floor(((event.clientY - rect.top) / Math.max(1, rect.height)) * img.naturalHeight)));
    const tmp = document.createElement('canvas');
    tmp.width = 1;
    tmp.height = 1;
    const ctx = tmp.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, x, y, 1, 1, 0, 0, 1, 1);
    const px = ctx.getImageData(0, 0, 1, 1).data;
    tmp.width = 0;
    tmp.height = 0;
    const hex = `#${[px[0] ?? 0, px[1] ?? 0, px[2] ?? 0]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')}`;
    setPickedHex(hex);
    onSampleColor(hex);
  };

  return (
    <div className="lyrefly-ref-card" data-testid={`lyrefly-ref-card-${asset.id}`}>
      {url ? (
        <button
          type="button"
          className="lyrefly-ref-card__img-btn"
          onClick={handleImageClick}
          aria-label={`Sample color from ${asset.title}`}
          title="Click anywhere on this sheet to sample a color"
        >
          <img
            ref={imgRef}
            src={url}
            alt={asset.title}
            className="lyrefly-ref-card__img"
          />
        </button>
      ) : (
        <div className="lyrefly-ref-card__placeholder">{asset.title}</div>
      )}
      <div className="lyrefly-ref-card__foot">
        <span className="lyrefly-ref-card__title">{asset.title}</span>
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          {pickedHex ? (
            <span className="lyrefly-ref-picked-chip">
              <span className="lyrefly-char-swatch-dot" style={{ backgroundColor: pickedHex }} />
              {pickedHex}
            </span>
          ) : null}
          {url && onExtractPalette ? (
            <Button
              size="small"
              variant="text"
              onClick={handleExtractColors}
              data-testid={`lyrefly-extract-ref-palette-${asset.id}`}
            >
              {extractedCount ? `+${extractedCount} colors` : 'Extract colors'}
            </Button>
          ) : null}
          <IconButton size="small" aria-label={`Delete ${asset.title}`} onClick={onDelete}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Stack>
      </div>
    </div>
  );
}

function droppableBlocksFromScript(blocks: ScriptBlock[]): Array<{
  id: string;
  kind: ComicBubbleKind;
  speaker?: string;
  text: string;
  pageNumber: number;
}> {
  const out: Array<{
    id: string;
    kind: ComicBubbleKind;
    speaker?: string;
    text: string;
    pageNumber: number;
  }> = [];
  for (const b of blocks) {
    if (b.type === 'dialogue') {
      out.push({
        id: b.id,
        kind: 'speech',
        speaker: b.character,
        text: b.lines.join(' '),
        pageNumber: Math.max(1, b.pageNumber),
      });
    } else if (b.type === 'narration') {
      if (/^(?:#\s+|page\s+\d+\s*$)/i.test(b.text.trim())) continue;
      out.push({ id: b.id, kind: 'caption', text: b.text, pageNumber: Math.max(1, b.pageNumber) });
    } else if (b.type === 'sfx') {
      out.push({ id: b.id, kind: 'sfx', text: b.text, pageNumber: Math.max(1, b.pageNumber) });
    }
  }
  return out;
}

export function StudioSideDrawers({
  openDrawer,
  onClose,
  project,
  scriptDoc,
  onScriptSaved,
  visualAssets,
  droppedScriptBlockIds,
  onDropScriptBubble,
  onSampleReferenceColor,
  onExtractReferencePalette,
}: StudioSideDrawersProps): ReactElement | null {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tabOverride, setTabOverride] = useState<{
    drawer: StudioDrawerKind;
    projectId: string | null;
    tab: 'bubbles' | 'edit';
  } | null>(null);

  const refUpload = useLabsStagedFileUploads({
    accepts: (file) => file.type.startsWith('image/'),
    rejectMessage: 'Choose PNG, JPG, or WebP reference images.',
    outcome: 'Saves to this comic’s reference shelf',
    unavailable: !project ? 'Save sketch to a comic first.' : undefined,
    onCommit: async (file) => {
      if (!project) return;
      await createVisualDevAsset(project.id, {
        kind: 'reference',
        title: file.name.replace(/\.[^.]+$/, '') || 'Reference',
        file,
      });
    },
    describeError: (e) => (e instanceof Error ? e.message : 'Could not save that reference image.'),
    confirmLabel: (count) => (count === 1 ? 'Save reference' : `Save ${count} references`),
  });

  const droppableLines = useMemo(() => {
    if (!scriptDoc) return [];
    const blocks =
      scriptDoc.blocks.length > 0
        ? scriptDoc.blocks
        : scriptDoc.markdown.trim()
          ? isScriptHtmlContent(scriptDoc.markdown)
            ? parseScriptHtml(scriptDoc.markdown)
            : parseScriptMarkdown(scriptDoc.markdown)
          : [];
    return droppableBlocksFromScript(blocks);
  }, [scriptDoc]);

  const hasBubbles = droppableLines.length > 0;
  const projectKey = project?.id ?? null;
  const scriptTab: 'bubbles' | 'edit' =
    tabOverride && tabOverride.drawer === openDrawer && tabOverride.projectId === projectKey
      ? tabOverride.tab
      : hasBubbles
        ? 'bubbles'
        : 'edit';
  const setScriptTab = (tab: 'bubbles' | 'edit'): void => {
    setTabOverride({ drawer: openDrawer, projectId: projectKey, tab });
  };

  if (!openDrawer) return null;

  const handlePickFiles = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) refUpload.stageFiles(files);
  };

  const imageAssets = visualAssets.filter((a) => a.kind === 'image' || a.kind === 'sketch' || a.kind === 'reference' || a.kind === 'moodboard');

  return (
    <aside
      className="lyrefly-studio-drawer"
      aria-label={openDrawer === 'script' ? 'Comic script drawer' : 'Reference and character sheets'}
      data-testid={`lyrefly-studio-drawer-${openDrawer}`}
    >
      <div className="lyrefly-studio-drawer__head">
        <Typography variant="subtitle2" component="h2">
          {openDrawer === 'script' ? 'Script & bubbles' : 'Reference sheets'}
        </Typography>
        <IconButton size="small" aria-label="Close drawer" onClick={onClose}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </div>

      {openDrawer === 'script' ? (
        <div className="lyrefly-studio-drawer__body">
          <div className="lyrefly-chip-wrap" role="group" aria-label="Script drawer view" style={{ marginBottom: 10 }}>
            <button
              type="button"
              aria-pressed={scriptTab === 'bubbles'}
              className={`lyrefly-studio-chip ${scriptTab === 'bubbles' ? 'lyrefly-studio-chip--active' : ''}`}
              onClick={() => setScriptTab('bubbles')}
            >
              Drop bubbles ({droppableLines.length})
            </button>
            <button
              type="button"
              aria-pressed={scriptTab === 'edit'}
              className={`lyrefly-studio-chip ${scriptTab === 'edit' ? 'lyrefly-studio-chip--active' : ''}`}
              onClick={() => setScriptTab('edit')}
              data-testid="lyrefly-script-drawer-edit-tab"
            >
              Edit script
            </button>
          </div>

          {scriptTab === 'bubbles' ? (
            <Stack spacing={0.75}>
              {droppableLines.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  Switch to Edit script to write dialogue, then drop live speech bubbles straight onto this page.
                </Typography>
              ) : (
                droppableLines.map((item) => {
                  const isDropped = Boolean(droppedScriptBlockIds?.has(item.id));
                  return (
                    <div key={item.id} className="lyrefly-script-bubble-row">
                      <div className="lyrefly-script-bubble-row__text">
                        <span className="lyrefly-script-bubble-row__meta">
                          Page {item.pageNumber} · {item.speaker || (item.kind === 'sfx' ? 'SFX' : `${item.kind.charAt(0).toUpperCase()}${item.kind.slice(1)}`)}
                        </span>
                        <p>{item.text}</p>
                      </div>
                      <Button
                        size="small"
                        variant={isDropped ? 'outlined' : 'text'}
                        startIcon={isDropped ? <CheckIcon fontSize="small" /> : <ChatBubbleOutlineIcon fontSize="small" />}
                        onClick={() =>
                          onDropScriptBubble({
                            kind: item.kind,
                            text: item.text,
                            speaker: item.speaker,
                            scriptBlockId: item.id,
                          })
                        }
                        data-testid={`lyrefly-drop-bubble-${item.id}`}
                      >
                        {isDropped ? 'Added' : 'Drop'}
                      </Button>
                    </div>
                  );
                })
              )}
            </Stack>
          ) : project && scriptDoc ? (
            <div className="lyrefly-drawer-script-editor">
              <ScriptEditorShell
                project={project}
                document={scriptDoc}
                onDocumentSaved={(saved) => {
                  setTabOverride((prev) =>
                    prev && prev.drawer === openDrawer && prev.projectId === projectKey
                      ? prev
                      : { drawer: openDrawer, projectId: projectKey, tab: 'edit' },
                  );
                  onScriptSaved(saved);
                }}
                variant="embedded"
              />
            </div>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Save this sketch into a comic to attach a full script.
            </Typography>
          )}
        </div>
      ) : (
        <Box
          className="lyrefly-studio-drawer__body"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const files = Array.from(e.dataTransfer.files ?? []);
            if (files.length > 0) refUpload.saveFiles(files);
          }}
        >
          {project && !refUpload.hasStaged ? (
            <Button
              size="small"
              variant="outlined"
              startIcon={<AddPhotoAlternateIcon fontSize="small" />}
              onClick={() => fileInputRef.current?.click()}
              fullWidth
              sx={{ mb: 1 }}
              data-testid="lyrefly-add-reference-btn"
            >
              Add reference sheet
            </Button>
          ) : null}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={handlePickFiles}
            data-testid="lyrefly-reference-file-input"
          />

          {refUpload.panel}

          <Divider sx={{ my: 1 }} />

          {imageAssets.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              Add character sheets or turnarounds here to view and sample colors.
            </Typography>
          ) : (
            <Stack spacing={1.25}>
              <Typography variant="caption" color="text.secondary">
                Tap any sheet to sample colors into your brush.
              </Typography>
              {imageAssets.map((asset) => (
                <ReferenceImageCard
                  key={asset.id}
                  asset={asset}
                  onSampleColor={onSampleReferenceColor}
                  onExtractPalette={onExtractReferencePalette}
                  onDelete={() => void deleteVisualDevAsset(asset)}
                />
              ))}
            </Stack>
          )}
        </Box>
      )}
    </aside>
  );
}
