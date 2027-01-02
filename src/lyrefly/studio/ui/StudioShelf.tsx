import AddIcon from '@mui/icons-material/Add';
import BrushIcon from '@mui/icons-material/Brush';
import CollectionsBookmarkOutlinedIcon from '@mui/icons-material/CollectionsBookmarkOutlined';
import SearchIcon from '@mui/icons-material/Search';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMemo, useState, type ReactElement } from 'react';

import { trimPresetById } from '../../../shared/zine/bleedConfig';
import { LyreflyEncoreSongsSection } from '../../components/LyreflyEncoreSongsSection';
import { lyreflyDb } from '../../db/lyreflyDb';
import { duplicateLyreflyProject } from '../../db/lyreflyProjectCopy';
import {
  createPageNode,
  deleteLyreflyProject,
  renameLyreflyProject,
  saveLyreflyProject,
} from '../../db/lyreflyProjectMutations';
import { deleteSketchbookSeed, updateSketchbookSeed } from '../../db/sketchbookMutations';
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
import { startComicFromSketchSeed } from '../../utils/startComicFromSketchSeed';
import { createQuickSketch } from '../storage/lyreflyCanvasStorage';
import { seedPageCanvasPaperColor } from '../storage/lyreflyPageCanvasCopy';
import { ShelfComicCard } from './ShelfComicCard';
import { ShelfResumeCard } from './ShelfResumeCard';
import { SketchStripCard } from './SketchStripCard';
import { readLastStudioSession, type LastStudioSession } from './studioLastSession';

const QUICK_COMIC_FORMATS: Array<{ id: string; label: string }> = [
  { id: 'digest', label: 'Digest 5.5×8.5' },
  { id: 'square-8', label: '8″ square' },
  { id: 'us-standard', label: 'US Comic' },
  { id: 'us-trade', label: 'US Trade 6×9' },
];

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
  const archivedProjects = useMemo(
    () =>
      projects
        .filter((p) => !p.mergedIntoId && p.status === 'archived')
        .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
    [projects],
  );
  const sortedSeeds = useMemo(
    () =>
      [...seeds].sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt)),
    [seeds],
  );
  const [showArchived, setShowArchived] = useState(false);
  const previewSourceProjects = useMemo(
    () => (showArchived ? [...liveProjects, ...archivedProjects] : liveProjects),
    [archivedProjects, liveProjects, showArchived],
  );
  const { previewByProject } = useLyreflyShelfPreviews(previewSourceProjects);

  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [newComicOpen, setNewComicOpen] = useState(false);
  const [newComicTitle, setNewComicTitle] = useState('');
  const [newComicSeriesId, setNewComicSeriesId] = useState('');
  const [newComicFormatId, setNewComicFormatId] = useState<string>('digest');
  const [previewSeed, setPreviewSeed] = useState<SketchbookSeed | null>(null);
  const [creating, setCreating] = useState(false);
  const [shelfNotice, setShelfNotice] = useState<string | null>(null);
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
  const seriesById = useMemo(
    () => new Map(identities.series.map((s) => [s.id, s] as const)),
    [identities.series],
  );

  const activeList = showArchived ? archivedProjects : liveProjects;
  const filteredComics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeList.filter((p) => {
      if (!showArchived && selectedSeriesId !== 'all' && p.seriesId !== selectedSeriesId) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.subtitle ?? '').toLowerCase().includes(q) ||
        (p.seriesId ? (seriesById.get(p.seriesId)?.title ?? '').toLowerCase().includes(q) : false)
      );
    });
  }, [activeList, searchQuery, selectedSeriesId, seriesById, showArchived]);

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

  const handlePromoteSketch = async (seed: SketchbookSeed): Promise<void> => {
    if (creating) return;
    setCreating(true);
    setShelfNotice(null);
    try {
      const { project, firstPage } = await startComicFromSketchSeed(seed);
      setPreviewSeed(null);
      navigateLyreflyHash(lyreflyDrawHref(project.id, firstPage.id));
    } catch (err) {
      setShelfNotice(err instanceof Error ? err.message : 'Could not start comic from sketch.');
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
      const preset = trimPresetById(newComicFormatId) ?? (
        series?.brandKit?.defaultPrintPresetId ? trimPresetById(series.brandKit.defaultPrintPresetId) : undefined
      );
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
      if (series?.brandKit?.defaultPaperColor) {
        await seedPageCanvasPaperColor(project, firstPage, series.brandKit.defaultPaperColor);
      }
      setNewComicOpen(false);
      setNewComicTitle('');
      setNewComicFormatId('digest');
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
  const resumePreview =
    validLastSession?.kind === 'comic' ? previewByProject.get(validLastSession.projectId) : undefined;

  return (
    <div className="lyrefly-shelf-page" data-testid="lyrefly-showcase">
      <div className="lyrefly-content-rail lyrefly-shelf-page__inner">
        <h1 className="lyrefly-sr-only">Lyrefly Studio Shelf</h1>
        {isEmptyShelf ? (
          <p className="lyrefly-shelf-intro" data-testid="lyrefly-shelf-intro">
            Comic and sketch studio. Draw, ink, color, and export right in your browser.
          </p>
        ) : null}
        {shelfNotice ? (
          <Typography variant="body2" color="error" role="status">
            {shelfNotice}
          </Typography>
        ) : null}
        {validLastSession ? (
          <ShelfResumeCard
            session={validLastSession}
            coverPageNodeId={resumePreview?.coverPageNodeId}
            coverRevisionId={resumePreview?.coverRevisionId}
            onResume={openLastSession}
          />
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
                onStartComic={() => void handlePromoteSketch(seed)}
                onRename={(nextTitle) => void updateSketchbookSeed({ ...seed, title: nextTitle })}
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
              {showArchived ? 'Archived comics' : 'Your comics'}
            </h2>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              {archivedProjects.length > 0 ? (
                <button
                  type="button"
                  aria-pressed={showArchived}
                  className={`lyrefly-studio-chip ${showArchived ? 'lyrefly-studio-chip--active' : 'lyrefly-studio-chip--ghost'}`}
                  onClick={() => setShowArchived((v) => !v)}
                  data-testid="lyrefly-archived-toggle"
                >
                  {showArchived ? `Back to active (${liveProjects.length})` : `Archived (${archivedProjects.length})`}
                </button>
              ) : null}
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
            </Stack>
          </div>

          {!showArchived && activeSeries.length > 0 ? (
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
              {!showArchived ? (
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
              ) : null}

              {filteredComics.map((project) => {
                const preview = previewByProject.get(project.id);
                const series = project.seriesId ? seriesById.get(project.seriesId) : undefined;
                const pagesCount = preview?.pageCount ?? project.pageCount ?? project.layoutOrder.length;
                return (
                  <li key={project.id}>
                    <ShelfComicCard
                      project={project}
                      seriesTitle={series?.title}
                      seriesColor={series?.brandKit?.paletteColors?.[0]}
                      pagesCount={pagesCount}
                      coverPageNodeId={preview?.coverPageNodeId}
                      coverRevisionId={preview?.coverRevisionId}
                      conceptAssetId={preview?.conceptAssetId}
                      archived={showArchived}
                      onOpen={() => navigateLyreflyHash(lyreflyDrawHref(project.id))}
                      onRename={(nextTitle) => void renameLyreflyProject(project.id, nextTitle)}
                      onDuplicate={() => void duplicateLyreflyProject(project)}
                      onRestore={
                        showArchived
                          ? () => void saveLyreflyProject({ ...project, status: 'wip' })
                          : undefined
                      }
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
          {previewSeed ? (
            <Button
              variant="outlined"
              disabled={creating}
              onClick={() => void handlePromoteSketch(previewSeed)}
            >
              Start comic
            </Button>
          ) : null}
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
                  onChange={(e) => {
                    const id = e.target.value;
                    setNewComicSeriesId(id);
                    const s = activeSeries.find((item) => item.id === id);
                    if (s?.brandKit?.defaultPrintPresetId) {
                      setNewComicFormatId(s.brandKit.defaultPrintPresetId);
                    }
                  }}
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
            <div className="lyrefly-field-col">
              <span className="lyrefly-field-col__label">Page size</span>
              <div className="lyrefly-chip-wrap" role="group" aria-label="Page format">
                {QUICK_COMIC_FORMATS.map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    aria-pressed={newComicFormatId === fmt.id}
                    className={`lyrefly-studio-chip ${newComicFormatId === fmt.id ? 'lyrefly-studio-chip--active' : ''}`}
                    onClick={() => setNewComicFormatId(fmt.id)}
                    data-testid={`lyrefly-new-comic-format-${fmt.id}`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
            </div>
            <Typography variant="caption" color="text.secondary" sx={{ textWrap: 'pretty' }}>
              {(() => {
                const chosenPreset = trimPresetById(newComicFormatId);
                return chosenPreset
                  ? `${chosenPreset.name} (${chosenPreset.width}″ × ${chosenPreset.height}″) · 300 DPI. Change anytime in Book & print.`
                  : 'Digest (5.5″ × 8.5″) · 300 DPI. Change anytime in Book & print.';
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
