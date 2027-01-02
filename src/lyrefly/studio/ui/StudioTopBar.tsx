import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import BrushIcon from '@mui/icons-material/Brush';
import CollectionsOutlinedIcon from '@mui/icons-material/CollectionsOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import DownloadIcon from '@mui/icons-material/Download';
import FormatColorFillIcon from '@mui/icons-material/FormatColorFill';
import GridViewIcon from '@mui/icons-material/GridView';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import TextureIcon from '@mui/icons-material/Texture';
import ViewModuleOutlinedIcon from '@mui/icons-material/ViewModuleOutlined';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Tooltip from '@mui/material/Tooltip';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useRef, useState, type MouseEvent, type ReactElement } from 'react';

import type { ToolId } from '../types';
import { ColorDropPill } from './ColorDropPill';
import type { StudioDrawerKind } from './StudioSideDrawers';

export type StudioPopoverKind = 'brush' | 'flat' | 'texture' | 'panels' | 'layers' | 'palette' | null;

function EraserSvgIcon(): ReactElement {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M16.5 4.5 20.5 8.5 11.2 17.8a2 2 0 0 1-1.4.6H6.2l-2.7-2.7a2 2 0 0 1 0-2.8L12.7 3.7a2 2 0 0 1 2.8 0z" />
      <path d="M8.8 7.6 16.4 15.2" />
      <path d="M6 19h14" />
    </svg>
  );
}

export type StudioTopBarProps = {
  mode: 'comic' | 'sketch';
  isPocket: boolean;
  titleKey: string;
  titleDefaultValue: string;
  pagePillLabel: string;
  compactPagePillLabel?: string;
  filmstripOpen: boolean;
  bookSheetOpen: boolean;
  saving: boolean;
  activeTool: ToolId;
  activeColor: string;
  openPopover: StudioPopoverKind;
  openDrawer: StudioDrawerKind;
  onBack: () => void;
  onTitleBlur: (title: string) => void;
  onToggleFilmstrip: () => void;
  onOpenPenPopover: (anchor: HTMLElement) => void;
  onSelectEraser: () => void;
  onTogglePopover: (kind: StudioPopoverKind, anchor: HTMLElement) => void;
  onToggleDrawer: (kind: Exclude<StudioDrawerKind, null>) => void;
  onOpenBookSheet: () => void;
  onColorDropMove?: (clientX: number, clientY: number, slideDeltaX: number) => void;
  onColorDropCommit?: () => void;
  onColorDropCancel?: () => void;
};

const POPUP_DIALOG = 'dialog' as const;

export function StudioTopBar({
  mode,
  isPocket,
  titleKey,
  titleDefaultValue,
  pagePillLabel,
  compactPagePillLabel,
  filmstripOpen,
  bookSheetOpen,
  saving,
  activeTool,
  activeColor,
  openPopover,
  openDrawer,
  onBack,
  onTitleBlur,
  onToggleFilmstrip,
  onOpenPenPopover,
  onSelectEraser,
  onTogglePopover,
  onToggleDrawer,
  onOpenBookSheet,
  onColorDropMove,
  onColorDropCommit,
  onColorDropCancel,
}: StudioTopBarProps): ReactElement {
  const isCompactPhone = useMediaQuery('(max-width: 720px)');
  const isCompactPillWidth = useMediaQuery('(max-width: 900px)');
  const [phoneMenuAnchor, setPhoneMenuAnchor] = useState<HTMLElement | null>(null);
  const phoneMoreRef = useRef<HTMLButtonElement | null>(null);

  const penToolActive = activeTool === 'pen';
  const eraserToolActive = activeTool === 'eraser';
  const flatToolActive =
    activeTool === 'lasso-fill' ||
    activeTool === 'bucket' ||
    activeTool === 'close-fill' ||
    activeTool === 'scribble-flat' ||
    activeTool === 'unfill-sweep' ||
    activeTool === 'gradient';
  const panelsToolActive = activeTool === 'panel-cut' || activeTool === 'letter';

  const brushOpen = openPopover === 'brush';
  const flatOpen = openPopover === 'flat';
  const textureOpen = openPopover === 'texture';
  const panelsOpen = openPopover === 'panels';
  const layersOpen = openPopover === 'layers';
  const paletteOpen = openPopover === 'palette';
  const scriptOpen = openDrawer === 'script';
  const refOpen = openDrawer === 'reference';

  const toolBtnClass = (isToolActive: boolean, isPanelOpen: boolean): string => {
    const classes = ['lyrefly-studio-icon-btn'];
    if (isToolActive) classes.push('lyrefly-studio-tool--active');
    if (isPanelOpen) classes.push('lyrefly-studio-tool--open');
    return classes.join(' ');
  };

  const handleFlatClick = (e: MouseEvent<HTMLElement>): void => onTogglePopover('flat', e.currentTarget);
  const handleTextureClick = (e: MouseEvent<HTMLElement>): void => onTogglePopover('texture', e.currentTarget);
  const handlePanelsClick = (e: MouseEvent<HTMLElement>): void => onTogglePopover('panels', e.currentTarget);
  const handleLayersClick = (e: MouseEvent<HTMLElement>): void => onTogglePopover('layers', e.currentTarget);

  const closePhoneMenu = (): void => setPhoneMenuAnchor(null);
  const openPopoverFromPhoneMenu = (kind: Exclude<StudioPopoverKind, null>): void => {
    closePhoneMenu();
    if (phoneMoreRef.current) onTogglePopover(kind, phoneMoreRef.current);
  };

  const hideTitleInput = isCompactPhone && !isPocket && mode !== 'sketch';

  return (
    <header
      className={`lyrefly-studio-topbar ${isPocket ? 'lyrefly-studio-topbar--pocket' : ''}`}
      aria-label="Drawing studio toolbar"
    >
      <div className="lyrefly-studio-topbar__left">
        <Tooltip title="Back to gallery" enterDelay={450} disableFocusListener disableTouchListener>
          <IconButton
            className="lyrefly-studio-icon-btn"
            aria-label="Back to gallery"
            onClick={onBack}
            data-testid="lyrefly-studio-back-shelf"
          >
            <ArrowBackIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <input
          type="text"
          hidden={hideTitleInput}
          className="lyrefly-studio-title-input"
          aria-label={mode === 'comic' ? 'Comic title' : 'Sketch title'}
          defaultValue={titleDefaultValue}
          key={titleKey}
          placeholder={mode === 'sketch' ? 'Untitled sketch' : 'Untitled comic'}
          onBlur={(e) => onTitleBlur(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              onTitleBlur(e.currentTarget.value);
              e.currentTarget.blur();
            }
          }}
        />
        {mode === 'comic' && !isPocket ? (
          <button
            type="button"
            aria-label={
              isCompactPillWidth && compactPagePillLabel && compactPagePillLabel !== pagePillLabel
                ? `${compactPagePillLabel} ${pagePillLabel}`
                : undefined
            }
            aria-expanded={filmstripOpen}
            className={`lyrefly-studio-page-pill ${filmstripOpen ? 'lyrefly-studio-page-pill--active' : ''}`}
            onClick={onToggleFilmstrip}
            data-testid="lyrefly-studio-page-pill"
          >
            <ViewModuleOutlinedIcon fontSize="inherit" aria-hidden />
            <span>{isCompactPillWidth ? (compactPagePillLabel ?? pagePillLabel) : pagePillLabel}</span>
          </button>
        ) : null}

        {!isPocket && !isCompactPhone ? (
          <>
            {mode === 'comic' ? (
              <>
                <span className="lyrefly-studio-topbar__sep" aria-hidden="true" />
                <Tooltip title="Script & drop bubbles" enterDelay={450} disableFocusListener disableTouchListener>
                  <IconButton
                    className={toolBtnClass(false, scriptOpen)}
                    aria-label="Script drawer"
                    aria-expanded={scriptOpen}
                    onClick={() => onToggleDrawer('script')}
                    data-testid="lyrefly-studio-drawer-script-btn"
                  >
                    <DescriptionOutlinedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Tooltip title="Reference sheets" enterDelay={450} disableFocusListener disableTouchListener>
                  <IconButton
                    className={toolBtnClass(false, refOpen)}
                    aria-label="Reference sheets"
                    aria-expanded={refOpen}
                    onClick={() => onToggleDrawer('reference')}
                    data-testid="lyrefly-studio-drawer-ref-btn"
                  >
                    <CollectionsOutlinedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </>
            ) : null}
            <Tooltip title={mode === 'comic' ? 'Book, print & export' : 'Export & copy sketch'} enterDelay={450} disableFocusListener disableTouchListener>
              <IconButton
                className={toolBtnClass(false, bookSheetOpen)}
                aria-label={mode === 'comic' ? 'Book and export menu' : 'Export and copy sketch'}
                aria-haspopup={POPUP_DIALOG}
                aria-expanded={bookSheetOpen}
                onClick={onOpenBookSheet}
                data-testid="lyrefly-studio-book-menu-btn"
              >
                {mode === 'comic' ? <MenuBookOutlinedIcon fontSize="small" /> : <DownloadIcon fontSize="small" />}
              </IconButton>
            </Tooltip>
          </>
        ) : null}

        {saving ? (
          <span className="lyrefly-studio-save-dot" aria-live="polite">
            Saving…
          </span>
        ) : null}
      </div>

      {!isPocket && !isCompactPhone ? (
        <div className="lyrefly-studio-topbar__tools" role="toolbar" aria-label="Drawing tools">
          <Tooltip title="Inking pens (B)" enterDelay={450} disableFocusListener disableTouchListener>
            <IconButton
              className={toolBtnClass(penToolActive, brushOpen)}
              aria-label="Inking pens"
              aria-haspopup={POPUP_DIALOG}
              aria-expanded={brushOpen}
              onClick={(e) => onOpenPenPopover(e.currentTarget)}
              data-testid="lyrefly-studio-tool-pen"
            >
              <BrushIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Eraser (E)" enterDelay={450} disableFocusListener disableTouchListener>
            <IconButton
              className={toolBtnClass(eraserToolActive, false)}
              aria-label="Eraser"
              aria-pressed={eraserToolActive}
              onClick={onSelectEraser}
              data-testid="lyrefly-studio-tool-eraser"
            >
              <EraserSvgIcon />
            </IconButton>
          </Tooltip>
          <Tooltip title="Flatting & gradients (L / G)" enterDelay={450} disableFocusListener disableTouchListener>
            <IconButton
              className={toolBtnClass(flatToolActive, flatOpen)}
              aria-label="Comic flatting"
              aria-haspopup={POPUP_DIALOG}
              aria-expanded={flatOpen}
              onClick={handleFlatClick}
              data-testid="lyrefly-studio-tool-flat"
            >
              <FormatColorFillIcon fontSize="small" />
            </IconButton>
          </Tooltip>

          <span className="lyrefly-studio-topbar__sep" aria-hidden="true" />

          <Tooltip title="Textures" enterDelay={450} disableFocusListener disableTouchListener>
            <IconButton
              className={toolBtnClass(false, textureOpen)}
              aria-label="Textures"
              aria-haspopup={POPUP_DIALOG}
              aria-expanded={textureOpen}
              onClick={handleTextureClick}
              data-testid="lyrefly-studio-tool-texture"
            >
              <TextureIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Panels & lettering" enterDelay={450} disableFocusListener disableTouchListener>
            <IconButton
              className={toolBtnClass(panelsToolActive, panelsOpen)}
              aria-label="Panels and lettering"
              aria-haspopup={POPUP_DIALOG}
              aria-expanded={panelsOpen}
              onClick={handlePanelsClick}
              data-testid="lyrefly-studio-tool-panels"
            >
              <GridViewIcon fontSize="small" />
            </IconButton>
          </Tooltip>

          <span className="lyrefly-studio-topbar__sep" aria-hidden="true" />

          <Tooltip title="Layers" enterDelay={450} disableFocusListener disableTouchListener>
            <IconButton
              className={toolBtnClass(false, layersOpen)}
              aria-label="Layers"
              aria-haspopup={POPUP_DIALOG}
              aria-expanded={layersOpen}
              onClick={handleLayersClick}
              data-testid="lyrefly-studio-tool-layers"
            >
              <LayersOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <ColorDropPill
            activeColor={activeColor}
            paletteOpen={paletteOpen}
            onOpenPalette={(anchor) => onTogglePopover('palette', anchor)}
            onColorDropMove={onColorDropMove}
            onColorDropCommit={onColorDropCommit}
            onColorDropCancel={onColorDropCancel}
          />
        </div>
      ) : null}

      {!isPocket && isCompactPhone ? (
        <div className="lyrefly-studio-topbar__tools" role="toolbar" aria-label="Drawing tools">
          <IconButton
            className={toolBtnClass(penToolActive, brushOpen)}
            aria-label="Inking pens"
            aria-haspopup={POPUP_DIALOG}
            aria-expanded={brushOpen}
            onClick={(e) => onOpenPenPopover(e.currentTarget)}
            data-testid="lyrefly-studio-tool-pen"
          >
            <BrushIcon fontSize="small" />
          </IconButton>
          <IconButton
            className={toolBtnClass(eraserToolActive, false)}
            aria-label="Eraser"
            aria-pressed={eraserToolActive}
            onClick={onSelectEraser}
            data-testid="lyrefly-studio-tool-eraser"
          >
            <EraserSvgIcon />
          </IconButton>
          <IconButton
            className={toolBtnClass(flatToolActive, flatOpen)}
            aria-label="Fill and flatting"
            aria-haspopup={POPUP_DIALOG}
            aria-expanded={flatOpen}
            onClick={handleFlatClick}
            data-testid="lyrefly-studio-tool-flat"
          >
            <FormatColorFillIcon fontSize="small" />
          </IconButton>
          <IconButton
            className={toolBtnClass(false, layersOpen)}
            aria-label="Layers"
            aria-haspopup={POPUP_DIALOG}
            aria-expanded={layersOpen}
            onClick={handleLayersClick}
            data-testid="lyrefly-studio-tool-layers"
          >
            <LayersOutlinedIcon fontSize="small" />
          </IconButton>
          <ColorDropPill
            activeColor={activeColor}
            paletteOpen={paletteOpen}
            onOpenPalette={(anchor) => onTogglePopover('palette', anchor)}
            onColorDropMove={onColorDropMove}
            onColorDropCommit={onColorDropCommit}
            onColorDropCancel={onColorDropCancel}
          />
          <IconButton
            ref={phoneMoreRef}
            className={toolBtnClass(panelsToolActive, Boolean(phoneMenuAnchor))}
            aria-label="More studio tools"
            aria-haspopup="menu"
            aria-expanded={Boolean(phoneMenuAnchor)}
            onClick={(e) => setPhoneMenuAnchor(e.currentTarget)}
            data-testid="lyrefly-studio-phone-more-btn"
          >
            <MoreHorizIcon fontSize="small" />
          </IconButton>
          <Menu
            anchorEl={phoneMenuAnchor}
            open={Boolean(phoneMenuAnchor)}
            onClose={closePhoneMenu}
            transitionDuration={0}
          >
            <MenuItem
              selected={panelsToolActive}
              onClick={() => openPopoverFromPhoneMenu('panels')}
            >
              <ListItemIcon><GridViewIcon fontSize="small" /></ListItemIcon>
              <ListItemText>Panels &amp; speech bubbles</ListItemText>
            </MenuItem>
            <MenuItem onClick={() => openPopoverFromPhoneMenu('texture')}>
              <ListItemIcon><TextureIcon fontSize="small" /></ListItemIcon>
              <ListItemText>Textures</ListItemText>
            </MenuItem>
            {mode === 'comic' ? [
              <Divider key="div-comic" />,
              <MenuItem
                key="script"
                selected={scriptOpen}
                onClick={() => {
                  closePhoneMenu();
                  onToggleDrawer('script');
                }}
              >
                <ListItemIcon><DescriptionOutlinedIcon fontSize="small" /></ListItemIcon>
                <ListItemText>Comic script</ListItemText>
              </MenuItem>,
              <MenuItem
                key="ref"
                selected={refOpen}
                onClick={() => {
                  closePhoneMenu();
                  onToggleDrawer('reference');
                }}
              >
                <ListItemIcon><CollectionsOutlinedIcon fontSize="small" /></ListItemIcon>
                <ListItemText>Reference sheets</ListItemText>
              </MenuItem>,
            ] : null}
            <Divider />
            <MenuItem
              onClick={() => {
                closePhoneMenu();
                onOpenBookSheet();
              }}
            >
              <ListItemIcon>
                {mode === 'comic' ? <MenuBookOutlinedIcon fontSize="small" /> : <DownloadIcon fontSize="small" />}
              </ListItemIcon>
              <ListItemText>{mode === 'comic' ? 'Book, print & export' : 'Export & copy'}</ListItemText>
            </MenuItem>
          </Menu>
        </div>
      ) : null}

      {isPocket ? (
        <div className="lyrefly-studio-topbar__right">
          <Tooltip title="Export & copy sketch" enterDelay={450} disableFocusListener disableTouchListener>
            <IconButton
              className="lyrefly-studio-icon-btn"
              aria-label="Export and copy sketch"
              aria-haspopup={POPUP_DIALOG}
              aria-expanded={bookSheetOpen}
              onClick={onOpenBookSheet}
              data-testid="lyrefly-studio-book-menu-btn"
            >
              <DownloadIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </div>
      ) : null}
    </header>
  );
}
