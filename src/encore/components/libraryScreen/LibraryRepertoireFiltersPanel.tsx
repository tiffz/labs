import BookmarksOutlinedIcon from '@mui/icons-material/BookmarksOutlined';
import LabsDisclosureChevron from '../../../shared/components/LabsDisclosureChevron';
import { useDebouncedSearchDraft } from './useDebouncedSearchDraft';
import BookmarkAddIcon from '@mui/icons-material/BookmarkAdd';
import SearchIcon from '@mui/icons-material/Search';
import ViewListIcon from '@mui/icons-material/ViewList';
import ViewModuleIcon from '@mui/icons-material/ViewModule';
import Button from '@mui/material/Button';
import Box from '@mui/material/Box';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import InputAdornment from '@mui/material/InputAdornment';
import type { MRT_TableInstance } from 'material-react-table';
import { useCallback, useId, useState, type ReactElement, type RefObject } from 'react';
import type { EncoreRepertoireSavedSearch } from '../../types';
import { encoreAppHref, handleSpaLinkClick, navigateEncore } from '../../routes/encoreAppHash';
import {
  EncoreFilterChipBar,
  type EncoreFilterChipBarHandle,
  type EncoreFilterFieldConfig,
} from '../../ui/EncoreFilterChipBar';
import { EncoreMrtColumnsSettingsButton } from '../../ui/EncoreMrtColumnsSettingsButton';
import type { EncoreDateRangeFilterValue } from '../../utils/encoreDateRangeFilter';
import { EncoreToolbarRow } from '../../ui/EncoreToolbarRow';
import { encoreListSurfaceTopGap, encoreListToolbarGap, encoreListToolbarSubRowGap } from '../../theme/encoreM3Layout';
import type { EncoreRepertoireMrtRow } from './libraryRepertoireMrtRowTypes';
import type { RepertoireViewMode } from '../libraryScreenHelpers';

export type LibraryRepertoireFiltersPanelProps = {
  songsCount: number;
  repertoireSongsCount: number;
  searchQuery: string;
  onSearchQueryChange: (next: string) => void;
  hasActiveFilters: boolean;
  repertoireFilterBarRef: RefObject<EncoreFilterChipBarHandle | null>;
  repertoireFilterFieldDefs: EncoreFilterFieldConfig[];
  visibleRepertoireFilterIds: string[];
  repertoireFilterValues: Record<string, string[]>;
  onRepertoireFilterChange: (fieldId: string, next: string[]) => void;
  onRepertoireDateRangeChange: (fieldId: string, next: EncoreDateRangeFilterValue) => void;
  excludedRepertoireFilterIds: string[];
  onExcludedRepertoireFilterIdsChange: (next: string[]) => void;
  repertoireAddableFilterFields: EncoreFilterFieldConfig[];
  onVisibleRepertoireFilterIdsChange: (ids: string[]) => void;
  defaultPinnedFieldIds: readonly string[];
  onClearAllFilters: () => void;
  viewMode: RepertoireViewMode;
  onViewModeChange: (next: RepertoireViewMode) => void;
  table: MRT_TableInstance<EncoreRepertoireMrtRow>;
  onResetRepertoireTableLayout: () => void;
  /** Opens the save-search dialog (search + filters snapshot). */
  onSaveCurrentViewClick?: () => void;
  savedSearches: EncoreRepertoireSavedSearch[];
  onApplySavedSearch: (s: EncoreRepertoireSavedSearch) => void;
  /** Tighter toolbar when the page header is compact (table view). */
  compact?: boolean;
  /** Shown under the toolbar when the page header hides the stats line. */
  statsCaption?: string;
};

export function LibraryRepertoireFiltersPanel(props: LibraryRepertoireFiltersPanelProps): ReactElement | null {
  const {
    songsCount,
    repertoireSongsCount,
    searchQuery,
    onSearchQueryChange,
    hasActiveFilters,
    repertoireFilterBarRef,
    repertoireFilterFieldDefs,
    visibleRepertoireFilterIds,
    repertoireFilterValues,
    onRepertoireFilterChange,
    onRepertoireDateRangeChange,
    excludedRepertoireFilterIds,
    onExcludedRepertoireFilterIdsChange,
    repertoireAddableFilterFields,
    onVisibleRepertoireFilterIdsChange,
    defaultPinnedFieldIds,
    onClearAllFilters,
    viewMode,
    onViewModeChange,
    table,
    onResetRepertoireTableLayout,
    onSaveCurrentViewClick,
    savedSearches,
    onApplySavedSearch,
    compact = false,
    statsCaption,
  } = props;

  /*
   * The search box owns its raw text; the parent only hears the debounced value. `searchQuery`
   * used to live in LibraryScreen (2,652 lines), so every keystroke re-rendered that whole tree —
   * 27 long tasks for 26 characters at a realistic library size. See `useDebouncedSearchDraft`.
   */
  const {
    draft: searchDraft,
    setDraft: setSearchDraft,
    discardPending: discardPendingSearch,
  } = useDebouncedSearchDraft(searchQuery, onSearchQueryChange);
  const clearAllFilters = useCallback(() => {
    discardPendingSearch();
    onClearAllFilters();
  }, [discardPendingSearch, onClearAllFilters]);

  const [savedSearchMenuAnchor, setSavedSearchMenuAnchor] = useState<null | HTMLElement>(null);
  const savedSearchMenuOpen = Boolean(savedSearchMenuAnchor);
  const savedSearchMenuId = useId();

  const closeSavedSearchMenu = useCallback(() => setSavedSearchMenuAnchor(null), []);

  const savedSearchButtons = (
    <>
      {onSaveCurrentViewClick ? (
        <Button
          variant="outlined"
          size="small"
          startIcon={<BookmarkAddIcon sx={{ fontSize: 18 }} />}
          onClick={onSaveCurrentViewClick}
          sx={{
            flexShrink: 0,
            textTransform: 'none',
            fontWeight: 600,
            whiteSpace: 'nowrap',
            alignSelf: { xs: 'stretch', sm: 'auto' },
          }}
        >
          Save search
        </Button>
      ) : null}
      <Button
        variant="outlined"
        size="small"
        startIcon={<BookmarksOutlinedIcon sx={{ fontSize: 20 }} />}
        endIcon={<LabsDisclosureChevron open={savedSearchMenuOpen} />}
        id={`${savedSearchMenuId}-trigger`}
        aria-controls={savedSearchMenuOpen ? `${savedSearchMenuId}-menu` : undefined}
        aria-haspopup="true"
        aria-expanded={savedSearchMenuOpen ? 'true' : undefined}
        onClick={(e) => setSavedSearchMenuAnchor(e.currentTarget)}
        sx={{
          flexShrink: 0,
          textTransform: 'none',
          fontWeight: 600,
          whiteSpace: 'nowrap',
          alignSelf: { xs: 'stretch', sm: 'auto' },
        }}
      >
        Saved searches
        {savedSearches.length > 0 ? (
          <Typography
            component="span"
            variant="caption"
            sx={{ ml: 0.5, color: 'text.secondary', fontWeight: 500 }}
          >
            ({savedSearches.length})
          </Typography>
        ) : null}
      </Button>
      <Menu
        id={`${savedSearchMenuId}-menu`}
        anchorEl={savedSearchMenuAnchor}
        open={savedSearchMenuOpen}
        onClose={closeSavedSearchMenu}
        slotProps={{ list: { 'aria-labelledby': `${savedSearchMenuId}-trigger`, dense: true } }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        {savedSearches.length === 0 ? (
          <MenuItem disabled>No saved searches yet</MenuItem>
        ) : (
          savedSearches.map((s) => (
            <MenuItem
              key={s.id}
              onClick={() => {
                discardPendingSearch();
                onApplySavedSearch(s);
                closeSavedSearchMenu();
              }}
              sx={{ py: 1 }}
            >
              {s.name}
            </MenuItem>
          ))
        )}
        <Divider />
        <MenuItem
          component="a"
          href={encoreAppHref({ kind: 'savedSearches' })}
          onClick={(e) => {
            handleSpaLinkClick(e, () => {
              closeSavedSearchMenu();
              navigateEncore({ kind: 'savedSearches' });
            });
          }}
          sx={{ fontWeight: 600 }}
        >
          Manage saved searches…
        </MenuItem>
      </Menu>
    </>
  );

  const trailingControls = (
    <Stack
      direction="row"
      sx={{
        alignItems: "center",
        gap: compact ? 1.25 : 2.5,
        flexShrink: 0
      }}>
      <EncoreMrtColumnsSettingsButton
        show={viewMode === 'table'}
        table={table}
        onResetLayout={onResetRepertoireTableLayout}
      />
      <ToggleButtonGroup
        exclusive
        size="small"
        value={viewMode}
        onChange={(_e, next: RepertoireViewMode | null) => {
          if (next) onViewModeChange(next);
        }}
        aria-label="Repertoire layout"
      >
        <Tooltip title="Table view">
          <ToggleButton value="table" aria-label="Table view">
            <ViewListIcon fontSize="small" />
          </ToggleButton>
        </Tooltip>
        <Tooltip title="Grid view">
          <ToggleButton value="grid" aria-label="Grid view">
            <ViewModuleIcon fontSize="small" />
          </ToggleButton>
        </Tooltip>
      </ToggleButtonGroup>
    </Stack>
  );

  if (songsCount === 0) return null;

  if (compact) {
    const statsLine = (
      <>
        {statsCaption ? `${statsCaption} · ` : ''}
        Showing {repertoireSongsCount} of {songsCount} {songsCount === 1 ? 'song' : 'songs'}
        {hasActiveFilters || searchQuery.trim() ? ' · search or filters applied' : ''}
      </>
    );

    return (
      <Box sx={{ flexShrink: 0, mt: encoreListToolbarGap, mb: encoreListSurfaceTopGap }}>
        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: { xs: 0.75, sm: 1 },
          }}
        >
          <TextField
            size="small"
            placeholder="Search title, artist, venue, key…"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            sx={{ flex: '1 1 12rem', minWidth: 0, maxWidth: { md: 320 }, '& input': { textOverflow: 'ellipsis' } }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" color="action" aria-hidden />
                  </InputAdornment>
                ),
              },

              htmlInput: { 'aria-label': 'Search repertoire' }
            }} />
          {savedSearchButtons}
          <Box
            sx={{
              flex: '1 1 auto',
              minWidth: 0,
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 0.75,
            }}
          >
            <EncoreFilterChipBar
              ref={repertoireFilterBarRef}
              fields={repertoireFilterFieldDefs}
              visibleFieldIds={visibleRepertoireFilterIds}
              values={repertoireFilterValues}
              onChange={onRepertoireFilterChange}
              onDateRangeChange={onRepertoireDateRangeChange}
              excludedFieldIds={excludedRepertoireFilterIds}
              onExcludedFieldIdsChange={onExcludedRepertoireFilterIdsChange}
              addableFields={repertoireAddableFilterFields}
              onVisibleFieldIdsChange={onVisibleRepertoireFilterIdsChange}
              defaultPinnedFieldIds={[...defaultPinnedFieldIds]}
              hasActiveFilters={hasActiveFilters}
              onClearAll={clearAllFilters}
            />
          </Box>
        </Box>
        <Stack
          direction="row"
          useFlexGap
          sx={{
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
            mt: encoreListToolbarSubRowGap
          }}>
          <Typography
            variant="caption"
            sx={{
              color: "text.secondary",
              fontWeight: 500,
              minWidth: 0
            }}>
            {statsLine}
          </Typography>
          {trailingControls}
        </Stack>
      </Box>
    );
  }

  if (songsCount === 0) return null;

  return (
    <Box sx={{ mb: { xs: 4, sm: 5 } }}>
      <Stack spacing={2.5}>
        <EncoreToolbarRow sx={{ mb: 0 }}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            sx={{
              alignItems: { sm: 'stretch' },
              width: 1,
              maxWidth: { sm: 860 }
            }}>
            <TextField
              size="small"
              fullWidth
              placeholder="Search title, artist, venue, key…"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              sx={{ flex: 1, minWidth: 0, '& input': { textOverflow: 'ellipsis' } }}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" color="action" aria-hidden />
                    </InputAdornment>
                  ),
                },

                htmlInput: { 'aria-label': 'Search repertoire' }
              }} />
            {savedSearchButtons}
          </Stack>
        </EncoreToolbarRow>

        <Stack
          direction="row"
          useFlexGap
          sx={{
            flexWrap: "wrap",
            alignItems: "center",
            gap: 1
          }}>
          <EncoreFilterChipBar
            ref={repertoireFilterBarRef}
            fields={repertoireFilterFieldDefs}
            visibleFieldIds={visibleRepertoireFilterIds}
            values={repertoireFilterValues}
            onChange={onRepertoireFilterChange}
            onDateRangeChange={onRepertoireDateRangeChange}
            excludedFieldIds={excludedRepertoireFilterIds}
            onExcludedFieldIdsChange={onExcludedRepertoireFilterIdsChange}
            addableFields={repertoireAddableFilterFields}
            onVisibleFieldIdsChange={onVisibleRepertoireFilterIdsChange}
            defaultPinnedFieldIds={[...defaultPinnedFieldIds]}
            hasActiveFilters={hasActiveFilters}
            onClearAll={clearAllFilters}
          />
        </Stack>
        <Stack
          direction="row"
          useFlexGap
          sx={{
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1
          }}>
          <Typography
            variant="caption"
            sx={{
              color: "text.secondary",
              fontWeight: 500,
              minWidth: 0
            }}>
            Showing {repertoireSongsCount} of {songsCount} {songsCount === 1 ? 'song' : 'songs'}
            {hasActiveFilters || searchQuery.trim() ? ' · search or filters applied' : ''}
          </Typography>
          {trailingControls}
        </Stack>
      </Stack>
    </Box>
  );
}
