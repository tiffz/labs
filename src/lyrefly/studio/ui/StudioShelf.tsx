import AddIcon from '@mui/icons-material/Add';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import BrushIcon from '@mui/icons-material/Brush';
import CollectionsBookmarkOutlinedIcon from '@mui/icons-material/CollectionsBookmarkOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import SearchIcon from '@mui/icons-material/Search';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState, type ReactElement } from 'react';

import { trimPresetById } from '../../../shared/zine/bleedConfig';
import { LyreflyEncoreSongsSection } from '../../components/LyreflyEncoreSongsSection';
import { lyreflyDb } from '../../db/lyreflyDb';
import { createPageNode, deleteLyreflyProject, saveLyreflyProject } from '../../db/lyreflyProjectMutations';
import { deleteSketchbookSeed, loadSketchbookBlob } from '../../db/sketchbookMutations';
import { useLyreflyCollections } from '../../hooks/useLyreflyCollections';
import { useLyreflyIdentities } from '../../hooks/useLyreflyIdentities';
import { useSketchbookSeeds } from '../../hooks/useLyreflyProjectData';
import { useLyreflyProjects } from '../../hooks/useLyreflyProjects';
import { useLyreflyShelfPreviews } from '../../hooks/useLyreflyShelfPreviews';
import {
  lyreflyCollectionsHref,
  lyreflyDrawHref,
  lyreflySketchHref,
  navigateLyreflyHash,
} from '../../routes/lyreflyHash';
import { createBlankComicProject, createBlankScriptDocument, type ComicProject, type SketchbookSeed } from '../../types';
import { DEFAULT_LYREFLY_PRINT_SPEC } from '../../utils/lyreflyPrintSpec';
import {
  createQuickSketch,
  loadPageDisplayBlobUrl,
  sketchCanvasPageId,
} from '../storage/lyreflyCanvasStorage';
import { ShelfComicCard } from './ShelfComicCard';
import { readLastStudioSession, type LastStudioSession } from './studioLastSession';

function SketchStripCard({
  seed,
  onOpen,
  onDelete,
}: {
  seed: SketchbookSeed;
  onOpen: () => void;
  onDelete: () => void;
}): ReactElement {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!confirmDelete) return undefined;
    const timer = window.setTimeout(() => setConfirmDelete(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmDelete]);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    void (async () => {
      let loaded = await loadPageDisplayBlobUrl(sketchCanvasPageId(seed.id), null);
      if (!loaded) {
        const blob = await loadSketchbookBlob(seed.id);
        if (blob) loaded = URL.createObjectURL(blob);
      }
      if (cancelled) {
        if (loaded) URL.revokeObjectURL(loaded);
        return;
      }
      url = loaded;
      setThumbUrl(loaded);
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [seed.id, seed.updatedAt]);

  const title = seed.title?.trim() || seed.logline?.trim() || 'Untitled sketch';

  return (
    <div className="lyrefly-sketch-card" data-testid={`lyrefly-sketch-card-${seed.id}`}>
      <button type="button" className="lyrefly-sketch-card__open" onClick={onOpen}>
        <div className="lyrefly-sketch-card__preview">
          {thumbUrl ? (
            <img src={thumbUrl} alt={title} />
          ) : (
            <span className="lyrefly-sketch-card__note">
              {seed.logline || (seed.title && seed.title !== 'Untitled sketch' ? seed.title : 'Blank sketch')}
            </span>
          )}
        </div>
        <span className="lyrefly-sketch-card__title">{title}</span>
      </button>
      {confirmDelete ? (
        <Button
          size="small"
          color="error"
          variant="contained"
          className="lyrefly-sketch-card__delete"
          sx={{ position: 'absolute', right: 4, bottom: 4, minWidth: 0, px: 0.75, py: 0.15, fontSize: '0.7rem', lineHeight: 1.4 }}
          aria-label={`Confirm delete sketch ${title}`}
          data-testid={`lyrefly-sketch-confirm-delete-${seed.id}`}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          Delete?
        </Button>
      ) : (
        <IconButton
          size="small"
          className="lyrefly-sketch-card__delete"
          sx={{ position: 'absolute', right: 2, bottom: 2 }}
          aria-label={`Delete sketch ${title}`}
          onClick={(e) => {
            e.stopPropagation();
            setConfirmDelete(true);
          }}
        >
          <DeleteOutlineIcon fontSize="inherit" />
        </IconButton>
      )}
    </div>
  );
}

export type StudioShelfProps = {
  onOpenBrandKits: () => void;
};

export function StudioShelf({ onOpenBrandKits }: StudioShelfProps): ReactElement {
  const { projects, projectsHydrated } = useLyreflyProjects();
  const { seeds } = useSketchbookSeeds();
  const { identities } = useLyreflyIdentities();
  const { collections } = useLyreflyCollections();

  const liveProjects = useMemo(
    () =>
      projects
        .filter((p) => !p.mergedIntoId && p.status !== 'archived')
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
    [projects],
  );
  const sortedSeeds = useMemo(
    () =>
      [...seeds].sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
    [seeds],
  );
  const { previewByProject } = useLyreflyShelfPreviews(liveProjects);

  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [newComicOpen, setNewComicOpen] = useState(false);
  const [newComicTitle, setNewComicTitle] = useState('');
  const [newComicSeriesId, setNewComicSeriesId] = useState('');
  const [previewSeed, setPreviewSeed] = useState<SketchbookSeed | null>(null);
  const [creating, setCreating] = useState(false);
  const [lastSession, setLastSession] = useState<LastStudioSession | null>(() => readLastStudioSession());

  // Validate last session still exists so the Continue button never points at a deleted item.
  const validLastSession = useMemo(() => {
    if (!lastSession) return null;
    if (lastSession.kind === 'comic') {
      const exists = liveProjects.some((p) => p.id === lastSession.projectId);
      return exists ? lastSession : null;
    }
    const exists = seeds.some((s) => s.id === lastSession.seedId && s.kind === 'image');
    return exists ? lastSession : null;
  }, [lastSession, liveProjects, seeds]);

  const activeSeries = useMemo(
    () => identities.series.filter((s) => !s.retiredAt),
    [identities.series],
  );
  const seriesTitleById = useMemo(
    () => new Map(identities.series.map((s) => [s.id, s.title] as const)),
    [identities.series],
  );

  const filteredComics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveProjects.filter((p) => {
      if (selectedSeriesId !== 'all' && p.seriesId !== selectedSeriesId) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.subtitle ?? '').toLowerCase().includes(q) ||
        (p.seriesId ? (seriesTitleById.get(p.seriesId) ?? '').toLowerCase().includes(q) : false)
      );
    });
  }, [liveProjects, searchQuery, selectedSeriesId, seriesTitleById]);

  const handleQuickSketch = async (): Promise<void> => {
    if (creating) return;
    setCreating(true);
    try {
      const { seed } = await createQuickSketch();
      setPreviewSeed(null);
      navigateLyreflyHash(lyreflySketchHref(seed.id, false));
    } finally {
      setCreating(false);
    }
  };

  const handleOpenSeed = (seed: SketchbookSeed): void => {
    // Only open image sketch seeds in the drawing canvas; keep legacy notes/links/files read-only.
    if (seed.kind === 'image') {
      navigateLyreflyHash(lyreflySketchHref(seed.id, false));
    } else {
      setPreviewSeed(seed);
    }
  };

  const handleCreateComic = async (): Promise<void> => {
    if (creating) return;
    setCreating(true);
    try {
      const blank = createBlankComicProject();
      const series = activeSeries.find((s) => s.id === newComicSeriesId) ?? null;
      const preset = series?.brandKit?.defaultPrintPresetId
        ? trimPresetById(series.brandKit.defaultPrintPresetId)
        : undefined;
      const project: ComicProject = {
        ...blank,
        title: newComicTitle.trim() || 'Untitled comic',
        seriesId: series ? series.id : undefined,
        personaIds: series?.brandKit?.defaultPersonaId ? [series.brandKit.defaultPersonaId] : undefined,
        printSpec: preset
          ? {
              ...DEFAULT_LYREFLY_PRINT_SPEC,
              presetId: preset.id,
              trimWidth: preset.width,
              trimHeight: preset.height,
            }
          : undefined,
      };
      const script = createBlankScriptDocument(project.id);
      project.scriptDocumentId = script.id;
      await lyreflyDb.scriptDocuments.put(script);
      await saveLyreflyProject(project, { notifySync: false });
      const firstPage = await createPageNode(project, 'Page 1');
      setNewComicOpen(false);
      setNewComicTitle('');
      navigateLyreflyHash(lyreflyDrawHref(project.id, firstPage.id));
    } finally {
      setCreating(false);
    }
  };

  const openLastSession = (): void => {
    if (!validLastSession) return;
    if (validLastSession.kind === 'comic') {
      navigateLyreflyHash(lyreflyDrawHref(validLastSession.projectId, validLastSession.pageNodeId));
    } else {
      navigateLyreflyHash(lyreflySketchHref(validLastSession.seedId, false));
    }
  };

  const isEmptyShelf = !validLastSession && liveProjects.length === 0;

  return (
    <div className="lyrefly-shelf-page" data-testid="lyrefly-showcase">
      <div className="lyrefly-content-rail lyrefly-shelf-page__inner">
        <h1 className="lyrefly-sr-only">Lyrefly Studio Shelf</h1>
        {isEmptyShelf ? (
          <p className="lyrefly-shelf-intro" data-testid="lyrefly-shelf-intro">
            Comic and sketch studio. Draw, ink, color, and export right in your browser.
          </p>
        ) : null}
        {validLastSession ? (
          <section className="lyrefly-resume-banner" aria-label="Continue drawing">
            <div className="lyrefly-resume-banner__copy">
              <span className="lyrefly-resume-banner__eyebrow">Continue drawing</span>
              <strong>
                {validLastSession.title}
                {validLastSession.kind === 'comic' ? ` · ${validLastSession.pageLabel}` : ''}
              </strong>
            </div>
            <Button
              size="small"
              variant="contained"
              endIcon={<ArrowForwardIcon fontSize="small" />}
              onClick={openLastSession}
              sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              data-testid="lyrefly-continue-drawing-btn"
            >
              Resume canvas
            </Button>
          </section>
        ) : null}

        <section className="lyrefly-shelf-section" aria-labelledby="lyrefly-sketches-heading">
          <div className="lyrefly-shelf-section__head">
            <h2 id="lyrefly-sketches-heading" className="lyrefly-shelf-section__title">
              Loose sketches
            </h2>
            {collections.length > 0 ? (
              <Button
                size="small"
                variant="text"
                startIcon={<CollectionsBookmarkOutlinedIcon fontSize="small" />}
                onClick={() => navigateLyreflyHash(lyreflyCollectionsHref(collections[0]?.id))}
              >
                Collections ({collections.length})
              </Button>
            ) : null}
          </div>

          <div className="lyrefly-sketch-strip" data-testid="lyrefly-loose-sketches-strip">
            <button
              type="button"
              className="lyrefly-sketch-new-btn"
              disabled={creating}
              onClick={() => void handleQuickSketch()}
              data-testid="lyrefly-quick-sketch-btn"
            >
              <BrushIcon fontSize="medium" />
              <span>Quick sketch</span>
              <span className="lyrefly-sketch-new-btn__hint">Blank canvas</span>
            </button>

            {sortedSeeds.map((seed) => (
              <SketchStripCard
                key={seed.id}
                seed={seed}
                onOpen={() => handleOpenSeed(seed)}
                onDelete={() => {
                  void deleteSketchbookSeed(seed).then(() => setLastSession(readLastStudioSession()));
                }}
              />
            ))}
          </div>
        </section>

        <section className="lyrefly-shelf-section" aria-labelledby="lyrefly-comics-heading">
          <div className="lyrefly-shelf-section__head lyrefly-shelf-section__head--wrap">
            <h2 id="lyrefly-comics-heading" className="lyrefly-shelf-section__title">
              Your comics
            </h2>
            {liveProjects.length >= 4 || searchQuery.trim().length > 0 ? (
              <TextField
                size="small"
                placeholder="Search comics…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                slotProps={{
                  htmlInput: { 'aria-label': 'Search comics' },
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" />
                      </InputAdornment>
                    ),
                  },
                }}
                sx={{ width: { xs: '100%', sm: 220 } }}
                data-testid="lyrefly-shelf-search"
              />
            ) : null}
          </div>

          {activeSeries.length > 0 ? (
            <div className="lyrefly-series-filter-row" role="group" aria-label="Filter comics by series">
              <button
                type="button"
                aria-pressed={selectedSeriesId === 'all'}
                className={`lyrefly-studio-chip ${selectedSeriesId === 'all' ? 'lyrefly-studio-chip--active' : ''}`}
                onClick={() => setSelectedSeriesId('all')}
              >
                All ({liveProjects.length})
              </button>
              {activeSeries.map((series) => {
                const count = liveProjects.filter((p) => p.seriesId === series.id).length;
                return (
                  <button
                    key={series.id}
                    type="button"
                    aria-pressed={selectedSeriesId === series.id}
                    className={`lyrefly-studio-chip ${selectedSeriesId === series.id ? 'lyrefly-studio-chip--active' : ''}`}
                    onClick={() => setSelectedSeriesId(series.id)}
                  >
                    {series.title} ({count})
                  </button>
                );
              })}
              <button
                type="button"
                className="lyrefly-studio-chip lyrefly-studio-chip--ghost"
                onClick={onOpenBrandKits}
              >
                Edit series
              </button>
            </div>
          ) : null}

          {!projectsHydrated ? (
            <Typography variant="body2" color="text.secondary" sx={{ py: 4 }}>
              Loading your comics…
            </Typography>
          ) : (
            <ul className="lyrefly-comics-grid" data-testid="lyrefly-comics-grid">
              <li>
                <button
                  type="button"
                  className="lyrefly-comic-card lyrefly-comic-card--new"
                  onClick={() => setNewComicOpen(true)}
                  data-testid="lyrefly-new-comic-btn"
                >
                  <span className="lyrefly-comic-card__new-plus">
                    <AddIcon fontSize="large" />
                  </span>
                  <span className="lyrefly-comic-card__title">New comic</span>
                </button>
              </li>

              {filteredComics.map((project) => {
                const preview = previewByProject.get(project.id);
                const seriesTitle = project.seriesId ? seriesTitleById.get(project.seriesId) : undefined;
                const pagesCount = preview?.pageCount ?? project.pageCount ?? project.layoutOrder.length;
                return (
                  <li key={project.id}>
                    <ShelfComicCard
                      project={project}
                      seriesTitle={seriesTitle}
                      pagesCount={pagesCount}
                      coverPageNodeId={preview?.coverPageNodeId}
                      coverRevisionId={preview?.coverRevisionId}
                      conceptAssetId={preview?.conceptAssetId}
                      onOpen={() => navigateLyreflyHash(lyreflyDrawHref(project.id))}
                      onRename={(nextTitle) => void saveLyreflyProject({ ...project, title: nextTitle })}
                      onDelete={() => void deleteLyreflyProject(project)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <LyreflyEncoreSongsSection projects={liveProjects} />
      </div>

      <Dialog
        open={Boolean(previewSeed)}
        onClose={() => setPreviewSeed(null)}
        fullWidth
        maxWidth="xs"
        aria-labelledby="lyrefly-seed-preview-title"
        data-testid="lyrefly-seed-preview-dialog"
      >
        <DialogTitle id="lyrefly-seed-preview-title">
          {previewSeed?.title?.trim() || 'Saved sketchbook note'}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.25}>
            {previewSeed?.logline ? (
              <Typography variant="body2">{previewSeed.logline}</Typography>
            ) : null}
            {previewSeed?.bodyHtml ? (
              <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>
                {previewSeed.bodyHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}
              </Typography>
            ) : null}
            {previewSeed?.url ? (
              <a
                href={previewSeed.url}
                target="_blank"
                rel="noopener noreferrer"
                className="lyrefly-brand-account-link"
              >
                {previewSeed.url}
              </a>
            ) : null}
            {previewSeed?.fileName && !previewSeed.logline && !previewSeed.bodyHtml && !previewSeed.url ? (
              <Typography variant="body2" color="text.secondary">
                Attached file: {previewSeed.fileName}
              </Typography>
            ) : null}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPreviewSeed(null)}>Close</Button>
          <Button
            variant="contained"
            disabled={creating}
            onClick={() => void handleQuickSketch()}
          >
            Start visual sketch
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={newComicOpen}
        onClose={() => setNewComicOpen(false)}
        fullWidth
        maxWidth="xs"
        aria-labelledby="lyrefly-new-comic-dialog-title"
        data-testid="lyrefly-new-comic-dialog"
      >
        <DialogTitle id="lyrefly-new-comic-dialog-title">New comic</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ pt: 0.5 }}>
            <div className="lyrefly-field-col">
              <label htmlFor="lyrefly-new-comic-title-field" className="lyrefly-field-col__label">
                Comic title
              </label>
              <TextField
                id="lyrefly-new-comic-title-field"
                size="small"
                placeholder="Untitled comic"
                value={newComicTitle}
                onChange={(e) => setNewComicTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleCreateComic();
                }}
                fullWidth
                slotProps={{ htmlInput: { 'aria-label': 'Comic title' } }}
                data-testid="lyrefly-new-comic-title-input"
              />
            </div>
            {activeSeries.length > 0 ? (
              <div className="lyrefly-field-col">
                <label htmlFor="lyrefly-new-comic-series-field" className="lyrefly-field-col__label">
                  Series style (optional)
                </label>
                <TextField
                  id="lyrefly-new-comic-series-field"
                  select
                  size="small"
                  value={newComicSeriesId}
                  onChange={(e) => setNewComicSeriesId(e.target.value)}
                  fullWidth
                  slotProps={{
                    select: {
                      'aria-label': 'Series style (optional)',
                      displayEmpty: true,
                      renderValue: (val: unknown) => {
                        const id = typeof val === 'string' ? val : '';
                        if (!id) return 'None';
                        return activeSeries.find((s) => s.id === id)?.title ?? 'None';
                      },
                    },
                  }}
                >
                  <MenuItem value="">None</MenuItem>
                  {activeSeries.map((s) => (
                    <MenuItem key={s.id} value={s.id}>
                      {s.title}
                    </MenuItem>
                  ))}
                </TextField>
              </div>
            ) : null}
            <Typography variant="caption" color="text.secondary">
              {(() => {
                const chosenSeries = activeSeries.find((s) => s.id === newComicSeriesId);
                const chosenPreset = chosenSeries?.brandKit?.defaultPrintPresetId
                  ? trimPresetById(chosenSeries.brandKit.defaultPrintPresetId)
                  : undefined;
                if (chosenPreset) {
                  return `Starts at ${chosenPreset.name} (${chosenPreset.width}″ × ${chosenPreset.height}″) · 300 DPI. Change anytime in Book & print.`;
                }
                return 'Starts at Digest 5.5″ × 8.5″ · 300 DPI. Change anytime in Book & print.';
              })()}
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewComicOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            disabled={creating}
            onClick={() => void handleCreateComic()}
            data-testid="lyrefly-create-comic-submit"
          >
            Start drawing
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
