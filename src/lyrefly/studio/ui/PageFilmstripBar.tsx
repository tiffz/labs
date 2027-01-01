import AddIcon from '@mui/icons-material/Add';
import AutoStoriesOutlinedIcon from '@mui/icons-material/AutoStoriesOutlined';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import ViewColumnOutlinedIcon from '@mui/icons-material/ViewColumnOutlined';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useEffect, useState, type ReactElement } from 'react';

import type { PageNode } from '../../types';
import { loadPageDisplayBlobUrl } from '../storage/lyreflyCanvasStorage';

type PageThumbCardProps = {
  node: PageNode;
  index: number;
  total: number;
  active: boolean;
  onSelect: () => void;
  onToggleSpread: () => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
};

function PageThumbCard({
  node,
  index,
  total,
  active,
  onSelect,
  onToggleSpread,
  onMove,
  onDelete,
}: PageThumbCardProps): ReactElement {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    void loadPageDisplayBlobUrl(node.id, node.activeRevisionId).then((loaded) => {
      if (cancelled) {
        if (loaded) URL.revokeObjectURL(loaded);
        return;
      }
      url = loaded;
      setThumbUrl(loaded);
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [node.id, node.activeRevisionId, node.updatedAt]);

  return (
    <div
      className={`lyrefly-filmstrip-card ${active ? 'lyrefly-filmstrip-card--active' : ''} ${node.isSpread ? 'lyrefly-filmstrip-card--spread' : ''}`}
      data-testid={`lyrefly-filmstrip-page-${node.id}`}
    >
      <button
        type="button"
        className="lyrefly-filmstrip-card__thumb"
        aria-current={active ? 'page' : undefined}
        onClick={onSelect}
      >
        {thumbUrl ? (
          <img src={thumbUrl} alt={node.displayName || `Page ${index + 1}`} />
        ) : (
          <span className="lyrefly-filmstrip-card__blank">{index + 1}</span>
        )}
      </button>
      <div className="lyrefly-filmstrip-card__meta">
        <span className="lyrefly-filmstrip-card__label">
          {node.displayName || `Page ${index + 1}`}
          {node.isSpread ? ' · Spread' : ''}
        </span>
        <div className="lyrefly-filmstrip-card__actions">
          <IconButton
            size="small"
            aria-label={node.isSpread ? 'Switch to single page' : 'Make double-page spread'}
            onClick={onToggleSpread}
          >
            <ViewColumnOutlinedIcon fontSize="inherit" />
          </IconButton>
          <IconButton
            size="small"
            aria-label="Move page earlier"
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            <ChevronLeftIcon fontSize="inherit" />
          </IconButton>
          <IconButton
            size="small"
            aria-label="Move page later"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
          >
            <ChevronRightIcon fontSize="inherit" />
          </IconButton>
          {total > 1 ? (
            <IconButton size="small" aria-label="Delete page" onClick={onDelete}>
              <DeleteOutlineIcon fontSize="inherit" />
            </IconButton>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export type PageFilmstripBarProps = {
  open: boolean;
  onClose: () => void;
  pages: PageNode[];
  activePageId: string | null;
  onSelectPage: (pageNodeId: string) => void;
  onAddPage: (isSpread?: boolean) => void;
  onToggleSpread: (node: PageNode) => void;
  onReorder: (orderedIds: string[]) => void;
  onDeletePage: (node: PageNode) => void;
  onOpenBookPreview: () => void;
};

export function PageFilmstripBar({
  open,
  onClose,
  pages,
  activePageId,
  onSelectPage,
  onAddPage,
  onToggleSpread,
  onReorder,
  onDeletePage,
  onOpenBookPreview,
}: PageFilmstripBarProps): ReactElement | null {
  if (!open) return null;

  const movePage = (index: number, delta: -1 | 1): void => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= pages.length) return;
    const ids = pages.map((p) => p.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIdx, 0, moved!);
    onReorder(ids);
  };

  return (
    <section
      className="lyrefly-filmstrip"
      aria-label="Comic pages and spreads"
      data-testid="lyrefly-page-filmstrip"
    >
      <div className="lyrefly-filmstrip__head">
        <Typography variant="subtitle2" component="h3">
          Pages ({pages.length})
        </Typography>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <Button
            size="small"
            variant="outlined"
            startIcon={<AddIcon fontSize="small" />}
            onClick={() => onAddPage(false)}
            data-testid="lyrefly-filmstrip-add-page"
          >
            Add page
          </Button>
          <Button
            size="small"
            variant="outlined"
            startIcon={<ViewColumnOutlinedIcon fontSize="small" />}
            onClick={() => onAddPage(true)}
            data-testid="lyrefly-filmstrip-add-spread"
          >
            Add spread
          </Button>
          <Button
            size="small"
            variant="contained"
            startIcon={<AutoStoriesOutlinedIcon fontSize="small" />}
            onClick={onOpenBookPreview}
            data-testid="lyrefly-filmstrip-book-preview"
          >
            Book preview
          </Button>
          <IconButton size="small" aria-label="Close pages strip" onClick={onClose}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
      </div>

      <div className="lyrefly-filmstrip__strip">
        {pages.map((node, index) => (
          <PageThumbCard
            key={node.id}
            node={node}
            index={index}
            total={pages.length}
            active={node.id === activePageId}
            onSelect={() => onSelectPage(node.id)}
            onToggleSpread={() => onToggleSpread(node)}
            onMove={(dir) => movePage(index, dir)}
            onDelete={() => onDeletePage(node)}
          />
        ))}
      </div>
    </section>
  );
}
