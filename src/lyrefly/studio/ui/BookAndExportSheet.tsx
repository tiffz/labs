import AutoStoriesOutlinedIcon from '@mui/icons-material/AutoStoriesOutlined';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import DownloadIcon from '@mui/icons-material/Download';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRef, useState, type ChangeEvent, type ReactElement } from 'react';

import { useLabsStagedFileUploads } from '../../../shared/upload/useLabsStagedFileUploads';
import { LyreflyComicCreditPickers } from '../../components/LyreflyComicCreditPickers';
import { LyreflyPrintSpecPanel } from '../../components/LyreflyPrintSpecPanel';
import { LyreflyPublishLogGrid } from '../../components/LyreflyPublishLogGrid';
import {
  downloadLyreflyBookSpreadPdf,
  downloadLyreflyDistributionPdf,
  downloadLyreflyMixamZip,
  downloadLyreflyPlatformZip,
  downloadLyreflyScrollImage,
  loadLyreflyExportPages,
} from '../../exports/lyreflyComicExport';
import type { ComicArchiveBinder, ComicProject, PageNode, PageRevision } from '../../types';

export type BookAndExportSheetProps = {
  open: boolean;
  onClose: () => void;
  mode: 'comic' | 'sketch';
  project: ComicProject | null;
  allProjects: ComicProject[];
  pageNodes: PageNode[];
  revisions: PageRevision[];
  archive: ComicArchiveBinder | null;
  onProjectChange: (project: ComicProject) => void;
  onArchiveChange: (archive: ComicArchiveBinder) => void;
  showBleedGuides: boolean;
  onToggleBleedGuides: (show: boolean) => void;
  onOpenBookPreview: () => void;
  onExportPsd: () => Promise<void>;
  onImportCanvasFile: (file: File) => Promise<void>;
  onSendSketchToComic?: (targetProject: ComicProject, targetKind: 'page' | 'reference') => Promise<void>;
  onDeleteComic?: () => Promise<void>;
};

export function BookAndExportSheet({
  open,
  onClose,
  mode,
  project,
  allProjects,
  pageNodes,
  revisions,
  archive,
  onProjectChange,
  onArchiveChange,
  showBleedGuides,
  onToggleBleedGuides,
  onOpenBookPreview,
  onExportPsd,
  onImportCanvasFile,
  onSendSketchToComic,
  onDeleteComic,
}: BookAndExportSheetProps): ReactElement {
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [targetProjectId, setTargetProjectId] = useState(allProjects[0]?.id ?? '');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const canvasImport = useLabsStagedFileUploads({
    accepts: (file) => /\.(psd|png|jpe?g|webp)$/i.test(file.name) || file.type.startsWith('image/'),
    rejectMessage: 'Choose a Procreate .psd file or PNG/JPG image.',
    outcome: 'Imports into this page canvas',
    onCommit: onImportCanvasFile,
    describeError: (e) => (e instanceof Error ? e.message : 'Could not import that file.'),
    confirmLabel: (count) => (count === 1 ? 'Import into page' : `Import ${count} files`),
  });

  const handleImportPick = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) canvasImport.stageFiles(files);
  };

  const handleClose = (): void => {
    setConfirmDelete(false);
    setStatusMsg(null);
    onClose();
  };

  const runExport = async (
    label: string,
    fn: () => Promise<void>,
    doneMsg?: string,
  ): Promise<void> => {
    setBusyLabel(label);
    setStatusMsg(null);
    try {
      await fn();
      setStatusMsg(doneMsg ?? `${label} ready.`);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : `${label} failed.`);
    } finally {
      setBusyLabel(null);
    }
  };

  const runComicExport = async (
    label: string,
    exporter: (pages: Awaited<ReturnType<typeof loadLyreflyExportPages>>) => Promise<void>,
  ): Promise<void> => {
    if (!project) return;
    await runExport(label, async () => {
      const pages = await loadLyreflyExportPages(project, pageNodes, revisions);
      if (pages.length === 0) throw new Error('Draw or import at least one page before exporting.');
      await exporter(pages);
    });
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby="lyrefly-book-sheet-title"
      data-testid="lyrefly-book-export-sheet"
    >
      <DialogTitle id="lyrefly-book-sheet-title" component="div">
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="h6" component="h2">
            {mode === 'comic' ? 'Book, Print & Export' : 'Sketch Export & Move'}
          </Typography>
          <IconButton aria-label="Close" onClick={handleClose} edge="end">
            <CloseIcon />
          </IconButton>
        </Stack>
      </DialogTitle>

      <DialogContent dividers>
        <Stack spacing={2}>
          {statusMsg ? (
            <Typography variant="body2" color="primary" role="status">
              {statusMsg}
            </Typography>
          ) : null}

          <section>
            <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
              Procreate &amp; Canvas Interop
            </Typography>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <Button
                size="small"
                variant="contained"
                startIcon={<DownloadIcon fontSize="small" />}
                disabled={Boolean(busyLabel)}
                onClick={() => void runExport('Layered PSD export', onExportPsd)}
                data-testid="lyrefly-export-psd-btn"
              >
                Export .psd (Procreate)
              </Button>
              {!canvasImport.hasStaged ? (
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<FileUploadOutlinedIcon fontSize="small" />}
                  disabled={Boolean(busyLabel)}
                  onClick={() => importInputRef.current?.click()}
                  data-testid="lyrefly-import-psd-btn"
                >
                  Import .psd / image
                </Button>
              ) : null}
            </Stack>
            <input
              ref={importInputRef}
              type="file"
              accept=".psd,image/png,image/jpeg,image/webp"
              hidden
              onChange={handleImportPick}
            />
            {canvasImport.panel}
          </section>

          {mode === 'sketch' && onSendSketchToComic ? (
            <>
              <Divider />
              <section>
                <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
                  Send Sketch to a Comic
                </Typography>
                {allProjects.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    Create a comic on the Shelf first to move sketches into it.
                  </Typography>
                ) : (
                  <Stack spacing={1}>
                    <TextField
                      select
                      size="small"
                      label="Destination comic"
                      value={targetProjectId || allProjects[0]?.id || ''}
                      onChange={(e) => setTargetProjectId(e.target.value)}
                      fullWidth
                    >
                      {allProjects.map((p) => (
                        <MenuItem key={p.id} value={p.id}>
                          {p.title}
                        </MenuItem>
                      ))}
                    </TextField>
                    <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                      <Button
                        size="small"
                        variant="contained"
                        startIcon={<SendOutlinedIcon fontSize="small" />}
                        onClick={() => {
                          const target = allProjects.find((p) => p.id === (targetProjectId || allProjects[0]?.id));
                          if (target) {
                            void runExport(
                              'Copy as comic page',
                              () => onSendSketchToComic(target, 'page'),
                              'Copied as a new comic page.',
                            );
                          }
                        }}
                      >
                        Copy as comic page
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => {
                          const target = allProjects.find((p) => p.id === (targetProjectId || allProjects[0]?.id));
                          if (target) {
                            void runExport(
                              'Copy as character sheet',
                              () => onSendSketchToComic(target, 'reference'),
                              'Saved to the comic’s reference shelf.',
                            );
                          }
                        }}
                      >
                        Copy as character sheet
                      </Button>
                    </Stack>
                  </Stack>
                )}
              </section>
            </>
          ) : null}

          {mode === 'comic' && project ? (
            <>
              <Divider />
              <section>
                <Typography variant="subtitle2" component="h3" sx={{ mb: 0.75 }}>
                  Trim, Bleed &amp; Guides
                </Typography>
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={showBleedGuides}
                      onChange={(_, checked) => onToggleBleedGuides(checked)}
                    />
                  }
                  label={<Typography variant="body2">Show trim, bleed, and safe guides on canvas</Typography>}
                />
                <LyreflyPrintSpecPanel project={project} onProjectChange={onProjectChange} />
              </section>

              <Divider />
              <section>
                <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
                  Book Preview &amp; Print / Web Exports
                </Typography>
                <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
                  <Button
                    size="small"
                    variant="contained"
                    startIcon={<AutoStoriesOutlinedIcon fontSize="small" />}
                    onClick={() => {
                      onClose();
                      onOpenBookPreview();
                    }}
                    data-testid="lyrefly-sheet-book-preview-btn"
                  >
                    Book preview
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={Boolean(busyLabel)}
                    onClick={() => void runComicExport('Mixam ZIP', (pages) => downloadLyreflyMixamZip(project, pages))}
                  >
                    Mixam ZIP
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={Boolean(busyLabel)}
                    onClick={() =>
                      void runComicExport('Print Book PDF', (pages) => downloadLyreflyBookSpreadPdf(project, pages, 'print'))
                    }
                  >
                    Book PDF (Print)
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={Boolean(busyLabel)}
                    onClick={() =>
                      void runComicExport('Distribution PDF', (pages) => downloadLyreflyDistributionPdf(project, pages))
                    }
                  >
                    Reader PDF
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={Boolean(busyLabel)}
                    onClick={() =>
                      void runComicExport('Scroll JPG', (pages) => downloadLyreflyScrollImage(project, pages))
                    }
                  >
                    Vertical Scroll
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={Boolean(busyLabel)}
                    onClick={() =>
                      void runComicExport('Tapas ZIP', (pages) => downloadLyreflyPlatformZip(project, pages, 'tapas'))
                    }
                  >
                    Tapas ZIP
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={Boolean(busyLabel)}
                    onClick={() =>
                      void runComicExport('WEBTOON ZIP', (pages) => downloadLyreflyPlatformZip(project, pages, 'webtoon'))
                    }
                  >
                    WEBTOON ZIP
                  </Button>
                </Stack>
              </section>

              <Divider />
              <section>
                <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
                  Brand Kit &amp; Credits
                </Typography>
                <LyreflyComicCreditPickers project={project} />
              </section>

              <Divider />
              <section>
                <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
                  Publish Log
                </Typography>
                <LyreflyPublishLogGrid
                  project={project}
                  archive={archive}
                  onArchiveChange={onArchiveChange}
                />
              </section>

              {onDeleteComic ? (
                <>
                  <Divider />
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                    {confirmDelete ? (
                      <>
                        <Typography variant="body2" color="error">
                          Delete “{project.title}” and all its pages?
                        </Typography>
                        <Stack direction="row" spacing={1}>
                          <Button size="small" onClick={() => setConfirmDelete(false)}>
                            Cancel
                          </Button>
                          <Button
                            size="small"
                            color="error"
                            variant="contained"
                            onClick={() => void onDeleteComic()}
                          >
                            Delete comic
                          </Button>
                        </Stack>
                      </>
                    ) : (
                      <Button
                        size="small"
                        color="error"
                        startIcon={<DeleteOutlineIcon fontSize="small" />}
                        onClick={() => setConfirmDelete(true)}
                      >
                        Delete comic
                      </Button>
                    )}
                  </Stack>
                </>
              ) : null}
            </>
          ) : null}
        </Stack>
      </DialogContent>
    </Dialog>
  );
}
