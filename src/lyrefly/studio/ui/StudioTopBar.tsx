import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AutoFixOffIcon from '@mui/icons-material/AutoFixOff';
import BrushIcon from '@mui/icons-material/Brush';
import CollectionsOutlinedIcon from '@mui/icons-material/CollectionsOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import FormatColorFillIcon from '@mui/icons-material/FormatColorFill';
import GridViewIcon from '@mui/icons-material/GridView';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import TextureIcon from '@mui/icons-material/Texture';
import ViewModuleOutlinedIcon from '@mui/icons-material/ViewModuleOutlined';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import type { MouseEvent, ReactElement } from 'react';

import type { ToolId } from '../types';
import { ColorDropPill } from './ColorDropPill';
import type { StudioDrawerKind } from './StudioSideDrawers';

export type StudioPopoverKind = 'brush' | 'flat' | 'texture' | 'panels' | 'layers' | 'palette' | null;

export type StudioTopBarProps = {
  mode: 'comic' | 'sketch';
  isPocket: boolean;
  titleKey: string;
  titleDefaultValue: string;
  pagePillLabel: string;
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
  const penActive = activeTool === 'pen' || openPopover === 'brush';
  const eraserActive = activeTool === 'eraser';
  const flatActive =
    activeTool === 'lasso-fill' ||
    activeTool === 'bucket' ||
    activeTool === 'close-fill' ||
    activeTool === 'scribble-flat' ||
    activeTool === 'unfill-sweep' ||
    activeTool === 'gradient' ||
    openPopover === 'flat';
  const textureActive = openPopover === 'texture';
  const panelsActive =
    activeTool === 'panel-cut' || activeTool === 'letter' || openPopover === 'panels';
  const layersActive = openPopover === 'layers';
  const scriptActive = openDrawer === 'script';
  const refActive = openDrawer === 'reference';
  const brushOpen = openPopover === 'brush';
  const flatOpen = openPopover === 'flat';
  const textureOpen = openPopover === 'texture';
  const panelsOpen = openPopover === 'panels';
  const layersOpen = openPopover === 'layers';
  const paletteOpen = openPopover === 'palette';

  const handleFlatClick = (e: MouseEvent<HTMLElement>): void => onTogglePopover('flat', e.currentTarget);
  const handleTextureClick = (e: MouseEvent<HTMLElement>): void => onTogglePopover('texture', e.currentTarget);
  const handlePanelsClick = (e: MouseEvent<HTMLElement>): void => onTogglePopover('panels', e.currentTarget);
  const handleLayersClick = (e: MouseEvent<HTMLElement>): void => onTogglePopover('layers', e.currentTarget);
  const handleScriptClick = (): void => onToggleDrawer('script');
  const handleRefClick = (): void => onToggleDrawer('reference');

  return (
    <header
      className={`lyrefly-studio-topbar ${isPocket ? 'lyrefly-studio-topbar--pocket' : ''}`}
      aria-label="Drawing studio toolbar"
    >
      <div className="lyrefly-studio-topbar__left">
        <Tooltip title="Back to Shelf">
          <IconButton
            size="small"
            aria-label="Back to Shelf"
            onClick={onBack}
            data-testid="lyrefly-studio-back-shelf"
          >
            <ArrowBackIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <input
          type="text"
          className="lyrefly-studio-title-input"
          aria-label={mode === 'comic' ? 'Comic title' : 'Sketch title'}
          defaultValue={titleDefaultValue}
          key={titleKey}
          placeholder={mode === 'sketch' ? 'Quick sketch' : 'Untitled comic'}
          onBlur={(e) => onTitleBlur(e.target.value)}
        />
        {mode === 'comic' && !isPocket ? (
          <button
            type="button"
            aria-expanded={filmstripOpen}
            className={`lyrefly-studio-page-pill ${filmstripOpen ? 'lyrefly-studio-page-pill--active' : ''}`}
            onClick={onToggleFilmstrip}
            data-testid="lyrefly-studio-page-pill"
          >
            <ViewModuleOutlinedIcon fontSize="inherit" aria-hidden />
            <span>{pagePillLabel}</span>
          </button>
        ) : null}
        {saving ? (
          <span className="lyrefly-studio-save-dot" aria-live="polite">
            Saving…
          </span>
        ) : null}
      </div>

      {!isPocket ? (
        <div className="lyrefly-studio-topbar__tools" role="toolbar" aria-label="Drawing tools">
          <Tooltip title="Pen & Feel Lab (B)">
            <IconButton
              size="small"
              className={penActive ? 'lyrefly-studio-tool--active' : ''}
              aria-label="Inking pens"
              aria-haspopup={POPUP_DIALOG}
              aria-expanded={brushOpen}
              onClick={(e) => onOpenPenPopover(e.currentTarget)}
              data-testid="lyrefly-studio-tool-pen"
            >
              <BrushIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Eraser (E)">
            <IconButton
              size="small"
              className={eraserActive ? 'lyrefly-studio-tool--active' : ''}
              aria-label="Ink eraser"
              aria-pressed={eraserActive}
              onClick={onSelectEraser}
              data-testid="lyrefly-studio-tool-eraser"
            >
              <AutoFixOffIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Comic Flatting & Gradients (L / G)">
            <IconButton
              size="small"
              className={flatActive ? 'lyrefly-studio-tool--active' : ''}
              aria-label="Comic flatting"
              aria-haspopup={POPUP_DIALOG}
              aria-expanded={flatOpen}
              onClick={handleFlatClick}
              data-testid="lyrefly-studio-tool-flat"
            >
              <FormatColorFillIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Texture Library">
            <IconButton
              size="small"
              className={textureActive ? 'lyrefly-studio-tool--active' : ''}
              aria-label="Textures"
              aria-haspopup={POPUP_DIALOG}
              aria-expanded={textureOpen}
              onClick={handleTextureClick}
              data-testid="lyrefly-studio-tool-texture"
            >
              <TextureIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Panels & Speech Bubbles">
            <IconButton
              size="small"
              className={panelsActive ? 'lyrefly-studio-tool--active' : ''}
              aria-label="Panels and lettering"
              aria-haspopup={POPUP_DIALOG}
              aria-expanded={panelsOpen}
              onClick={handlePanelsClick}
              data-testid="lyrefly-studio-tool-panels"
            >
              <GridViewIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Layers">
            <IconButton
              size="small"
              className={layersActive ? 'lyrefly-studio-tool--active' : ''}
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

      <div className="lyrefly-studio-topbar__right">
        {!isPocket && mode === 'comic' ? (
          <>
            <Tooltip title="Script & Drop Bubbles">
              <IconButton
                size="small"
                className={scriptActive ? 'lyrefly-studio-tool--active' : ''}
                aria-label="Script drawer"
                aria-expanded={scriptActive}
                onClick={handleScriptClick}
                data-testid="lyrefly-studio-drawer-script-btn"
              >
                <DescriptionOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title="Character Sheets & Reference">
              <IconButton
                size="small"
                className={refActive ? 'lyrefly-studio-tool--active' : ''}
                aria-label="Reference sheets"
                aria-expanded={refActive}
                onClick={handleRefClick}
                data-testid="lyrefly-studio-drawer-ref-btn"
              >
                <CollectionsOutlinedIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </>
        ) : null}
        <Tooltip title="Book, Print & Export">
          <IconButton
            size="small"
            aria-label="Book and export menu"
            aria-haspopup={POPUP_DIALOG}
            aria-expanded={bookSheetOpen}
            onClick={onOpenBookSheet}
            data-testid="lyrefly-studio-book-menu-btn"
          >
            <MoreHorizIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </div>
    </header>
  );
}
