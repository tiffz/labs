import AutoStoriesOutlinedIcon from '@mui/icons-material/AutoStoriesOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import DriveFileRenameOutlineIcon from '@mui/icons-material/DriveFileRenameOutline';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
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
import { useEffect, useState, type ReactElement } from 'react';

import { loadSketchbookBlob } from '../../db/sketchbookMutations';
import type { SketchbookSeed } from '../../types';
import { loadPageDisplayBlobUrl, sketchCanvasPageId } from '../storage/lyreflyCanvasStorage';

export type SketchStripCardProps = {
  seed: SketchbookSeed;
  onOpen: () => void;
  onStartComic: () => void;
  onRename: (nextTitle: string) => void;
  onDelete: () => void;
};

export function SketchStripCard({
  seed,
  onOpen,
  onStartComic,
  onRename,
  onDelete,
}: SketchStripCardProps): ReactElement {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState(seed.title ?? '');
  const [deleteOpen, setDeleteOpen] = useState(false);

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

  const submitRename = (): void => {
    const trimmed = renameDraft.trim();
    if (trimmed !== (seed.title ?? '').trim()) onRename(trimmed);
    setRenameOpen(false);
  };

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

      <IconButton
        size="small"
        className="lyrefly-sketch-card__menu-btn"
        sx={{ position: 'absolute', right: 2, bottom: 2 }}
        aria-label={`Sketch actions for ${title}`}
        aria-haspopup="menu"
        aria-expanded={Boolean(menuAnchor)}
        onClick={(e) => {
          e.stopPropagation();
          setMenuAnchor(e.currentTarget);
        }}
        data-testid={`lyrefly-sketch-menu-${seed.id}`}
      >
        <MoreHorizIcon fontSize="small" />
      </IconButton>

      <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
        <MenuItem
          onClick={() => {
            setMenuAnchor(null);
            onStartComic();
          }}
          data-testid={`lyrefly-sketch-promote-${seed.id}`}
        >
          <ListItemIcon>
            <AutoStoriesOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Start comic from sketch</ListItemText>
        </MenuItem>
        <MenuItem
          onClick={() => {
            setMenuAnchor(null);
            setRenameDraft(seed.title ?? '');
            setRenameOpen(true);
          }}
        >
          <ListItemIcon>
            <DriveFileRenameOutlineIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Rename</ListItemText>
        </MenuItem>
        <MenuItem
          sx={{ color: 'error.main' }}
          onClick={() => {
            setMenuAnchor(null);
            setDeleteOpen(true);
          }}
          data-testid={`lyrefly-sketch-delete-${seed.id}`}
        >
          <ListItemIcon sx={{ color: 'error.main' }}>
            <DeleteOutlineIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Delete sketch</ListItemText>
        </MenuItem>
      </Menu>

      <Dialog open={renameOpen} onClose={() => setRenameOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Rename sketch</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            size="small"
            placeholder="Sketch title"
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitRename();
            }}
            sx={{ mt: 0.75 }}
            slotProps={{ htmlInput: { 'aria-label': 'Sketch title' } }}
          />
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setRenameOpen(false)}>
            Cancel
          </Button>
          <Button size="small" variant="contained" onClick={submitRename}>
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={deleteOpen} onClose={() => setDeleteOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Delete sketch?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Remove &ldquo;{title}&rdquo;? This deletes it here and from synced devices on your next Drive sync.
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
            data-testid={`lyrefly-sketch-confirm-delete-${seed.id}`}
            onClick={() => {
              setDeleteOpen(false);
              onDelete();
            }}
          >
            Delete sketch
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
