import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type ReactElement } from 'react';

import type { ComicProject, PageNode, PageRevision } from '../types';
import { loadLyreflyExportPages } from '../exports/lyreflyComicExport';
import { buildComicSpreadViews, type ComicPreviewPage } from '../utils/comicSpreadViews';
import {
  bleedConfigForPrintSpec,
  resolveLyreflyPrintSpec,
  trimSizeFromPrintSpec,
} from '../utils/lyreflyPrintSpec';
import { BleedGuideOverlay } from '../../shared/zine/BleedGuideOverlay';
import { ComicScrollReader } from '../../shared/zine/ComicScrollReader';
import { bleedOverlayPercents as computeBleedOverlayPercents, type BleedGuidePageSide } from '../../shared/zine/bleedConfig';

import '../../shared/zine/bleedGuideOverlay.css';
import '../../shared/zine/comicScrollReader.css';

export type LyreflyComicBookPreviewProps = {
  project: ComicProject;
  pageNodes: PageNode[];
  revisions: PageRevision[];
  /** Override which revision is used per page (saved art version). */
  revisionByPageId?: Record<string, string>;
  /** When true, ←/→ flip pages while this preview is mounted (dialog or active studio tab). */
  captureArrowKeys?: boolean;
  /** Overlay Mixam trim / bleed / safe-zone guides on page art. */
  showBleedGuides?: boolean;
  /** Facing-page spreads (default) or vertical webtoon/reader scroll. */
  viewMode?: 'book' | 'scroll';
};

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

type ArrowKeyEvent = Pick<KeyboardEvent, 'key' | 'preventDefault'> & { target: EventTarget | null };

function handleBookPreviewArrowKey(
  event: ArrowKeyEvent,
  spreadCount: number,
  spreadIndex: number,
  goPrev: () => void,
  goNext: () => void,
): void {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  if (isEditableKeyboardTarget(event.target)) return;

  if (event.key === 'ArrowLeft') {
    if (spreadIndex <= 0) return;
    event.preventDefault();
    goPrev();
    return;
  }

  if (spreadIndex >= spreadCount - 1) return;
  event.preventDefault();
  goNext();
}

const BLANK_SCROLL_PAGE_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900"><rect width="600" height="900" fill="#ffffff" stroke="#e5e5e5" stroke-width="2"/><text x="300" y="455" text-anchor="middle" fill="#737373" font-family="system-ui,sans-serif" font-size="22">Blank page</text></svg>',
  );

export function LyreflyComicBookPreview({
  project,
  pageNodes,
  revisions,
  revisionByPageId,
  captureArrowKeys = false,
  showBleedGuides = false,
  viewMode = 'book',
}: LyreflyComicBookPreviewProps): ReactElement {
  const [loading, setLoading] = useState(true);
  const [spreadIndex, setSpreadIndex] = useState(0);
  const [pages, setPages] = useState<ComicPreviewPage[]>([]);
  const [scrollPages, setScrollPages] = useState<ComicPreviewPage[]>([]);
  const revisionMapKey = useMemo(() => JSON.stringify(revisionByPageId ?? null), [revisionByPageId]);

  const isShortStrip = pages.length > 0 && pages.length < 4;
  const spreadViews = useMemo(() => {
    if (!isShortStrip) return buildComicSpreadViews(pages);
    const out: ReturnType<typeof buildComicSpreadViews> = [];
    for (let i = 0; i < pages.length; i += 1) {
      const p = pages[i]!;
      if (p.isSpread) {
        out.push({ id: `spread-${p.id}`, left: p, isSpread: true });
      } else {
        const next = pages[i + 1];
        if (next && !next.isSpread) {
          out.push({ id: `pair-${p.id}-${next.id}`, left: p, right: next, isSpread: false });
          i += 1;
        } else {
          out.push({ id: `single-${p.id}`, left: p, isSpread: false });
        }
      }
    }
    return out;
  }, [isShortStrip, pages]);
  const { guidePercents, pageAspectRatio } = useMemo(() => {
    const spec = resolveLyreflyPrintSpec(project);
    const trim = trimSizeFromPrintSpec(spec);
    return {
      guidePercents: computeBleedOverlayPercents(trim, bleedConfigForPrintSpec(spec)),
      pageAspectRatio: trim.height > 0 ? trim.width / trim.height : 0.66,
    };
  }, [project]);

  const renderGuidedImage = (
    page: ComicPreviewPage,
    pageSide: BleedGuidePageSide,
    className: string,
  ): ReactElement => {
    const slotAspect = String(pageSide === 'spread' ? pageAspectRatio * 2 : pageAspectRatio);
    if (page.isBlank || !page.imageUrl) {
      return (
        <div
          className="lyrefly-book-preview__blank-page"
          style={{ aspectRatio: slotAspect }}
          aria-label={page.label || 'Blank page'}
        >
          <span>{page.label || 'Blank'}</span>
        </div>
      );
    }
    return (
      <div className="lyrefly-book-preview__page-frame" style={{ aspectRatio: slotAspect }}>
        <img src={page.imageUrl} alt={page.label} className={className} />
        <BleedGuideOverlay
          percents={guidePercents}
          show={showBleedGuides}
          pageSide={pageSide}
        />
      </div>
    );
  };

  const goPrev = useCallback(() => {
    setSpreadIndex((index) => Math.max(0, index - 1));
  }, []);

  const goNext = useCallback(() => {
    setSpreadIndex((index) => Math.min(spreadViews.length - 1, index + 1));
  }, [spreadViews.length]);

  useEffect(() => {
    if (!captureArrowKeys || viewMode !== 'book' || spreadViews.length === 0) return undefined;

    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      handleBookPreviewArrowKey(event, spreadViews.length, spreadIndex, goPrev, goNext);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [captureArrowKeys, goNext, goPrev, spreadIndex, spreadViews.length, viewMode]);

  const onPreviewKeyDownCapture = (event: KeyboardEvent<HTMLElement>): void => {
    if (captureArrowKeys || viewMode !== 'book') return;
    handleBookPreviewArrowKey(event, spreadViews.length, spreadIndex, goPrev, goNext);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void loadLyreflyExportPages(project, pageNodes, revisions, {
      revisionByPageId: revisionByPageId,
      strictRevisionMap: revisionByPageId !== undefined,
    })
      .then((loaded) => {
        if (cancelled) return;
        const loadedById = new Map(loaded.map((p) => [p.node.id, p]));
        const nodeById = new Map(pageNodes.map((n) => [n.id, n]));
        const orderedNodes = project.layoutOrder
          .map((id) => nodeById.get(id))
          .filter((n): n is PageNode => Boolean(n));
        for (const n of pageNodes) {
          if (!orderedNodes.some((o) => o.id === n.id)) orderedNodes.push(n);
        }

        let printedNum = 1;
        const isCoverLabel = (name: string): boolean =>
          /^(front\s*cover|inner\s*front|inner\s*back|back\s*cover|front|cover|back|rear)$/i.test(name);
        const formatLabel = (node: PageNode): string => {
          const raw = node.displayName?.trim() || '';
          const isDefault = !raw || /^Page\s+\d+$/i.test(raw);
          if (!isDefault) {
            if (!isCoverLabel(raw)) printedNum += node.isSpread ? 2 : 1;
            return raw;
          }
          const label = node.isSpread ? `Pages ${printedNum}–${printedNum + 1}` : `Page ${printedNum}`;
          printedNum += node.isSpread ? 2 : 1;
          return label;
        };

        const labelById = new Map(orderedNodes.map((n) => [n.id, formatLabel(n)]));
        const nextPages: ComicPreviewPage[] =
          revisionByPageId !== undefined
            ? loaded.map((page) => ({
                id: page.node.id,
                label: page.node.displayName?.trim() || labelById.get(page.node.id) || 'Page',
                imageUrl: page.dataUrl,
                isSpread: page.node.isSpread,
              }))
            : orderedNodes.map((node) => {
                const art = loadedById.get(node.id);
                return {
                  id: node.id,
                  label: labelById.get(node.id) ?? node.displayName?.trim() ?? 'Page',
                  imageUrl: art?.dataUrl ?? '',
                  isSpread: node.isSpread,
                  isBlank: !art,
                };
              });
        const nextScrollPages: ComicPreviewPage[] = orderedNodes.map((node) => {
          const art = loadedById.get(node.id);
          return {
            id: node.id,
            label: labelById.get(node.id) ?? node.displayName?.trim() ?? 'Page',
            imageUrl: art?.dataUrl ?? BLANK_SCROLL_PAGE_SVG,
            isSpread: node.isSpread,
            isBlank: !art,
          };
        });
        const nextViews =
          nextPages.length > 0 && nextPages.length < 4
            ? null
            : buildComicSpreadViews(nextPages);
        const firstArtIdx = nextViews
          ? nextViews.findIndex(
              (s) => (!s.left.isBlank && Boolean(s.left.imageUrl)) || Boolean(s.right && !s.right.isBlank && s.right.imageUrl),
            )
          : 0;
        setPages(nextPages);
        setScrollPages(nextScrollPages);
        setSpreadIndex(firstArtIdx >= 0 ? firstArtIdx : 0);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pageNodes, project, revisionMapKey, revisions, revisionByPageId]);

  if (loading) {
    return (
      <Box className="lyrefly-book-preview lyrefly-book-preview--loading" data-testid="lyrefly-book-preview">
        <CircularProgress size={28} aria-label="Loading comic preview" />
      </Box>
    );
  }

  if (spreadViews.length === 0) {
    return (
      <Box className="lyrefly-book-preview lyrefly-book-preview--empty" data-testid="lyrefly-book-preview">
        <Typography variant="body2" sx={{
          color: "text.secondary"
        }}>
          Pages are blank so far. Draw or import art to preview your comic.
        </Typography>
      </Box>
    );
  }

  if (viewMode === 'scroll') {
    return (
      <Box data-testid="lyrefly-book-preview">
        <ComicScrollReader pages={scrollPages.length > 0 ? scrollPages : pages} title={project.title} />
      </Box>
    );
  }

  const current = spreadViews[spreadIndex]!;
  const atStart = spreadIndex <= 0;
  const atEnd = spreadIndex >= spreadViews.length - 1;
  const pageCaption = current.isSpread
    ? current.left.label
    : current.right?.label?.trim()
      ? `${current.left.label || 'Blank'} · ${current.right.label}`
      : current.left.label || 'Blank';
  const spreadClass = current.isSpread
    ? 'lyrefly-book-preview__spread--wide'
    : current.isOpening
      ? 'lyrefly-book-preview__spread--opening'
      : current.right
        ? 'lyrefly-book-preview__spread--pair'
        : 'lyrefly-book-preview__spread--single';

  return (
    <Box
      className="lyrefly-book-preview"
      data-testid="lyrefly-book-preview"
      tabIndex={captureArrowKeys ? undefined : 0}
      role="region"
      aria-label="Comic book preview. Use left and right arrow keys to turn pages."
      onKeyDownCapture={onPreviewKeyDownCapture}
    >
      <div className="lyrefly-book-preview__stage">
        <IconButton
          size="small"
          aria-label="Previous spread"
          disabled={atStart}
          onClick={goPrev}
          className="lyrefly-book-preview__nav lyrefly-book-preview__nav--prev"
        >
          <ChevronLeftIcon />
        </IconButton>

        <figure className={['lyrefly-book-preview__spread', spreadClass].join(' ')}>
          {current.isSpread ? (
            renderGuidedImage(current.left, 'spread', 'lyrefly-book-preview__image lyrefly-book-preview__image--spread')
          ) : (
            <>
              {renderGuidedImage(current.left, current.right ? 'left' : 'single', 'lyrefly-book-preview__image')}
              {current.right
                ? renderGuidedImage(current.right, 'right', 'lyrefly-book-preview__image')
                : null}
            </>
          )}
        </figure>

        <IconButton
          size="small"
          aria-label="Next spread"
          disabled={atEnd}
          onClick={goNext}
          className="lyrefly-book-preview__nav lyrefly-book-preview__nav--next"
        >
          <ChevronRightIcon />
        </IconButton>
      </div>
      <div className="lyrefly-book-preview__meta">
        <Typography variant="caption" component="p" className="lyrefly-book-preview__label">
          {pageCaption}
        </Typography>
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {isShortStrip
            ? `Spread ${spreadIndex + 1} of ${spreadViews.length}`
            : `Spread ${spreadIndex + 1} of ${spreadViews.length} · Print booklet order`}
        </Typography>
      </div>
    </Box>
  );
}
