import AddIcon from '@mui/icons-material/Add';
import AutoStoriesOutlinedIcon from '@mui/icons-material/AutoStoriesOutlined';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import ViewColumnOutlinedIcon from '@mui/icons-material/ViewColumnOutlined';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useEffect, useState, type ReactElement } from 'react';

import type { PageNode } from '../../types';
import { loadPageDisplayBlobUrl } from '../storage/lyreflyCanvasStorage';

type PageThumbCardProps = {
  node: PageNode;
  index: number;
  startPage: number;
  total: number;
  active: boolean;
  onSelect: () => void;
  onDuplicate?: () => void;
  onToggleSpread: () => void;
  onMove: (dir: -1 | 1) => void;
  onRequestDelete: () => void;
};

function PageThumbCard({
  node,
  index,
  startPage,
  total,
  active,
  onSelect,
  onDuplicate,
  onToggleSpread,
  onMove,
  onRequestDelete,
}: PageThumbCardProps): ReactElement {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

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

  const rawLabel = node.displayName?.trim() || '';
  const isDefaultPageName = !rawLabel || /^Page\s+\d+$/i.test(rawLabel);
  const pageLabel = isDefaultPageName
    ? node.isSpread
      ? `Pages ${startPage}–${startPage + 1}`
      : `Page ${startPage}`
    : rawLabel;
  const badgeText = node.isSpread ? `${startPage}–${startPage + 1}` : String(startPage);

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
          <>
            <img src={thumbUrl} alt={pageLabel} />
            <span className="lyrefly-filmstrip-card__num" aria-hidden="true">
              {badgeText}
            </span>
          </>
        ) : (
          <span className="lyrefly-filmstrip-card__blank">{badgeText}</span>
        )}
      </button>
      <div className="lyrefly-filmstrip-card__meta">
        <span className="lyrefly-filmstrip-card__label">
          {pageLabel}
          {node.isSpread ? ' · Spread' : ''}
        </span>
        <IconButton
          size="small"
          aria-label={`Page actions for ${pageLabel}`}
          aria-haspopup="menu"
          aria-expanded={Boolean(menuAnchor)}
          onClick={(e) => setMenuAnchor(e.currentTarget)}
          data-testid={`lyrefly-filmstrip-page-menu-${node.id}`}
        >
          <MoreHorizIcon fontSize="small" />
        </IconButton>
      </div>
      <Menu
        anchorEl={menuAnchor}
        open={Boolean(menuAnchor)}
        onClose={() => setMenuAnchor(null)}
        transitionDuration={0}
      >
        {onDuplicate ? (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              onDuplicate();
            }}
            data-testid={`lyrefly-filmstrip-duplicate-page-${node.id}`}
          >
            <ListItemIcon><ContentCopyIcon fontSize="small" /></ListItemIcon>
            <ListItemText>Duplicate page</ListItemText>
          </MenuItem>
        ) : null}
        <MenuItem
          disabled={!node.isSpread && /\bcover\b/i.test(node.displayName ?? '')}
          onClick={() => {
            setMenuAnchor(null);
            onToggleSpread();
          }}
        >
          <ListItemIcon><ViewColumnOutlinedIcon fontSize="small" /></ListItemIcon>
          <ListItemText>{node.isSpread ? 'Switch to single page' : 'Make double-page spread'}</ListItemText>
        </MenuItem>
        <MenuItem
          disabled={index === 0}
          onClick={() => {
            setMenuAnchor(null);
            onMove(-1);
          }}
        >
          <ListItemIcon><ChevronLeftIcon fontSize="small" /></ListItemIcon>
          <ListItemText>Move earlier</ListItemText>
        </MenuItem>
        <MenuItem
          disabled={index === total - 1}
          onClick={() => {
            setMenuAnchor(null);
            onMove(1);
          }}
        >
          <ListItemIcon><ChevronRightIcon fontSize="small" /></ListItemIcon>
          <ListItemText>Move later</ListItemText>
        </MenuItem>
        {total > 1 ? [
          <Divider key="div-del" />,
          <MenuItem
            key="del-page"
            sx={{ color: 'error.main' }}
            onClick={() => {
              setMenuAnchor(null);
              onRequestDelete();
            }}
            data-testid={`lyrefly-filmstrip-delete-page-${node.id}`}
          >
            <ListItemIcon sx={{ color: 'error.main' }}><DeleteOutlineIcon fontSize="small" /></ListItemIcon>
            <ListItemText>Delete page</ListItemText>
          </MenuItem>,
        ] : null}
      </Menu>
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
  onDuplicatePage?: (node: PageNode) => void;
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
  onDuplicatePage,
  onToggleSpread,
  onReorder,
  onDeletePage,
  onOpenBookPreview,
}: PageFilmstripBarProps): ReactElement | null {
  const isCompact = useMediaQuery('(max-width: 520px)');
  const [confirmDeleteNode, setConfirmDeleteNode] = useState<PageNode | null>(null);

  if (!open) return null;

  const movePage = (index: number, delta: -1 | 1): void => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= pages.length) return;
    const ids = pages.map((p) => p.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIdx, 0, moved!);
    onReorder(ids);
  };

  const startPages: number[] = [];
  let printedCursor = 1;
  for (const p of pages) {
    startPages.push(printedCursor);
    printedCursor += p.isSpread ? 2 : 1;
  }
  const totalPrintedPages = Math.max(1, printedCursor - 1);

  return (
    <>
      <section
        className="lyrefly-filmstrip"
        aria-label="Comic pages and spreads"
        data-testid="lyrefly-page-filmstrip"
      >
        <div className="lyrefly-filmstrip__head">
          <Typography variant="subtitle2" component="h3">
            Pages ({totalPrintedPages})
          </Typography>
          <Stack direction="row" spacing={isCompact ? 0.5 : 0.75} sx={{ alignItems: 'center', flexWrap: 'nowrap' }}>
            <Button
              size="small"
              variant="outlined"
              startIcon={isCompact ? undefined : <AddIcon fontSize="small" />}
              onClick={() => onAddPage(false)}
              sx={{ whiteSpace: 'nowrap', minWidth: 0, px: isCompact ? 1 : undefined }}
              data-testid="lyrefly-filmstrip-add-page"
            >
              {isCompact ? '+ Page' : 'Add page'}
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={isCompact ? undefined : <ViewColumnOutlinedIcon fontSize="small" />}
              onClick={() => onAddPage(true)}
              sx={{ whiteSpace: 'nowrap', minWidth: 0, px: isCompact ? 1 : undefined }}
              data-testid="lyrefly-filmstrip-add-spread"
            >
              {isCompact ? '+ Spread' : 'Add spread'}
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={isCompact ? undefined : <AutoStoriesOutlinedIcon fontSize="small" />}
              onClick={onOpenBookPreview}
              sx={{ whiteSpace: 'nowrap', minWidth: 0, px: isCompact ? 1.15 : undefined }}
              data-testid="lyrefly-filmstrip-book-preview"
            >
              {isCompact ? 'Book' : 'Book preview'}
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
              startPage={startPages[index] ?? index + 1}
              total={pages.length}
              active={node.id === activePageId}
              onSelect={() => onSelectPage(node.id)}
              onDuplicate={onDuplicatePage ? () => onDuplicatePage(node) : undefined}
              onToggleSpread={() => onToggleSpread(node)}
              onMove={(dir) => movePage(index, dir)}
              onRequestDelete={() => setConfirmDeleteNode(node)}
            />
          ))}
        </div>
      </section>

      <Dialog
        open={Boolean(confirmDeleteNode)}
        onClose={() => setConfirmDeleteNode(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="lyrefly-delete-page-title"
        data-testid="lyrefly-delete-page-confirm-dialog"
      >
        <DialogTitle id="lyrefly-delete-page-title">Delete page?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            {(() => {
              if (!confirmDeleteNode) return 'Delete this page and its artwork from this comic?';
              const idx = pages.findIndex((p) => p.id === confirmDeleteNode.id);
              const startPage = idx >= 0 ? (startPages[idx] ?? idx + 1) : 1;
              const raw = confirmDeleteNode.displayName?.trim() || '';
              const isDefault = !raw || /^Page\s+\d+$/i.test(raw);
              const label = isDefault
                ? confirmDeleteNode.isSpread
                  ? `Pages ${startPage}–${startPage + 1}`
                  : `Page ${startPage}`
                : raw;
              return `Delete “${label}” and its artwork from this comic?`;
            })()}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setConfirmDeleteNode(null)}>
            Cancel
          </Button>
          <Button
            size="small"
            variant="contained"
            color="error"
            onClick={() => {
              if (confirmDeleteNode) onDeletePage(confirmDeleteNode);
              setConfirmDeleteNode(null);
            }}
            data-testid="lyrefly-confirm-delete-page-btn"
          >
            Delete page
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
