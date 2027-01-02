import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import DriveFileRenameOutlineIcon from '@mui/icons-material/DriveFileRenameOutline';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import UnarchiveOutlinedIcon from '@mui/icons-material/UnarchiveOutlined';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type ReactElement } from 'react';

import { LyreflyShelfCover } from '../../components/LyreflyShelfCover';
import type { ComicProject } from '../../types';

export type ShelfComicCardProps = {
  project: ComicProject;
  seriesTitle?: string;
  seriesColor?: string;
  pagesCount: number;
  coverPageNodeId?: string;
  coverRevisionId?: string;
  conceptAssetId?: string;
  archived?: boolean;
  onOpen: () => void;
  onRename: (nextTitle: string) => void;
  onDuplicate: () => void;
  onRestore?: () => void;
  onDelete: () => void;
};

export function ShelfComicCard({
  project,
  seriesTitle,
  seriesColor,
  pagesCount,
  coverPageNodeId,
  coverRevisionId,
  conceptAssetId,
  archived = false,
  onOpen,
  onRename,
  onDuplicate,
  onRestore,
  onDelete,
}: ShelfComicCardProps): ReactElement {
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState(project.title);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const submitRename = (): void => {
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== project.title) onRename(trimmed);
    setRenameOpen(false);
  };

  return (
    <div className="lyrefly-comic-card-item">
      <div className="lyrefly-comic-card__cover-wrap">
        <LyreflyShelfCover
          project={project}
          coverPageNodeId={coverPageNodeId}
          coverRevisionId={coverRevisionId}
          conceptAssetId={conceptAssetId}
        />
      </div>
      <div className="lyrefly-comic-card__footer">
        <button
          type="button"
          className="lyrefly-comic-card"
          onClick={onOpen}
          data-testid={`lyrefly-comic-card-${project.id}`}
        >
          <span className="lyrefly-comic-card__text">
            <span className="lyrefly-comic-card__title">{project.title}</span>
            <span className="lyrefly-comic-card__meta">
              {seriesTitle ? (
                <span className="lyrefly-comic-card__series">
                  {seriesColor ? (
                    <span
                      className="lyrefly-comic-card__series-dot"
                      style={{ backgroundColor: seriesColor }}
                      aria-hidden="true"
                    />
                  ) : null}
                  <span>{seriesTitle}</span>
                  <span aria-hidden="true">·</span>
                </span>
              ) : null}
              <span style={{ whiteSpace: 'nowrap' }}>{pagesCount === 1 ? '1 page' : `${pagesCount} pages`}</span>
            </span>
          </span>
        </button>
        <IconButton
          size="small"
          className="lyrefly-comic-card__menu-btn"
          sx={{ flexShrink: 0, mt: '-4px', mr: '-4px', position: 'relative', zIndex: 1 }}
          aria-label={`Comic actions for ${project.title}`}
          aria-haspopup="menu"
          aria-expanded={Boolean(menuAnchor)}
          onClick={(e) => setMenuAnchor(e.currentTarget)}
          data-testid={`lyrefly-comic-menu-${project.id}`}
        >
          <MoreHorizIcon fontSize="small" />
        </IconButton>
      </div>

      <Menu
        anchorEl={menuAnchor}
        open={Boolean(menuAnchor)}
        onClose={() => setMenuAnchor(null)}
      >
        <MenuItem
          onClick={() => {
            setMenuAnchor(null);
            setRenameDraft(project.title);
            setRenameOpen(true);
          }}
        >
          <ListItemIcon><DriveFileRenameOutlineIcon fontSize="small" /></ListItemIcon>
          <ListItemText>Rename</ListItemText>
        </MenuItem>
        <MenuItem
          onClick={() => {
            setMenuAnchor(null);
            onDuplicate();
          }}
          data-testid={`lyrefly-comic-duplicate-${project.id}`}
        >
          <ListItemIcon><ContentCopyOutlinedIcon fontSize="small" /></ListItemIcon>
          <ListItemText>Duplicate comic</ListItemText>
        </MenuItem>
        {archived && onRestore ? (
          <MenuItem
            onClick={() => {
              setMenuAnchor(null);
              onRestore();
            }}
          >
            <ListItemIcon><UnarchiveOutlinedIcon fontSize="small" /></ListItemIcon>
            <ListItemText>Restore comic</ListItemText>
          </MenuItem>
        ) : null}
        <MenuItem
          sx={{ color: 'error.main' }}
          onClick={() => {
            setMenuAnchor(null);
            setDeleteOpen(true);
          }}
          data-testid={`lyrefly-comic-delete-${project.id}`}
        >
          <ListItemIcon sx={{ color: 'error.main' }}><DeleteOutlineIcon fontSize="small" /></ListItemIcon>
          <ListItemText>Delete comic</ListItemText>
        </MenuItem>
      </Menu>

      <Dialog open={renameOpen} onClose={() => setRenameOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Rename comic</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            size="small"
            placeholder="Comic title"
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitRename();
            }}
            sx={{ mt: 0.75 }}
            slotProps={{ htmlInput: { 'aria-label': 'Comic title' } }}
          />
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setRenameOpen(false)}>
            Cancel
          </Button>
          <Button size="small" variant="contained" disabled={!renameDraft.trim()} onClick={submitRename}>
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={deleteOpen} onClose={() => setDeleteOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Delete comic?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Remove &ldquo;{project.title}&rdquo; and its pages? This deletes it here and from synced devices on your next Drive sync.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setDeleteOpen(false)}>
            Cancel
          </Button>
          <Button
            size="small"
            variant="contained"
            color="error"
            onClick={() => {
              setDeleteOpen(false);
              onDelete();
            }}
          >
            Delete comic
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
