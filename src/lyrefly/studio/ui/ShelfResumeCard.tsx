import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import Button from '@mui/material/Button';
import { useEffect, useMemo, useState, type CSSProperties, type ReactElement } from 'react';

import { loadSketchbookBlob } from '../../db/sketchbookMutations';
import { coverInitialFromTitle, coverPaletteForProject } from '../../design/lyreflyCoverPalette';
import { loadPageDisplayBlobUrl, sketchCanvasPageId } from '../storage/lyreflyCanvasStorage';
import type { LastStudioSession } from './studioLastSession';

export type ShelfResumeCardProps = {
  session: LastStudioSession;
  coverPageNodeId?: string;
  coverRevisionId?: string;
  onResume: () => void;
};

export function ShelfResumeCard({
  session,
  coverPageNodeId,
  coverRevisionId,
  onResume,
}: ShelfResumeCardProps): ReactElement {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const keyId = session.kind === 'comic' ? session.projectId : session.seedId;
  const palette = useMemo(() => coverPaletteForProject(keyId), [keyId]);
  const initial = coverInitialFromTitle(session.title);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    void (async () => {
      let loaded: string | null = null;
      if (session.kind === 'comic') {
        const targetPage = session.pageNodeId ?? coverPageNodeId;
        if (targetPage) {
          loaded = await loadPageDisplayBlobUrl(targetPage, coverRevisionId);
        }
      } else {
        loaded = await loadPageDisplayBlobUrl(sketchCanvasPageId(session.seedId), null);
        if (!loaded) {
          const blob = await loadSketchbookBlob(session.seedId);
          if (blob) loaded = URL.createObjectURL(blob);
        }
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
  }, [coverPageNodeId, coverRevisionId, session]);

  const thumbStyle = useMemo((): CSSProperties | undefined => {
    if (thumbUrl) return undefined;
    return { background: palette.wash };
  }, [palette.wash, thumbUrl]);

  return (
    <section className="lyrefly-resume-banner" aria-label="Continue drawing">
      <div className="lyrefly-resume-banner__thumb" style={thumbStyle} aria-hidden="true">
        {thumbUrl ? <img src={thumbUrl} alt="" /> : <span>{initial}</span>}
      </div>
      <div className="lyrefly-resume-banner__copy">
        <span className="lyrefly-resume-banner__eyebrow">Continue</span>
        <strong>
          {session.title}
          {session.kind === 'comic' ? ` · ${session.pageLabel}` : ''}
        </strong>
      </div>
      <Button
        size="small"
        variant="contained"
        endIcon={<ArrowForwardIcon fontSize="small" />}
        onClick={onResume}
        aria-label={`Resume ${session.title}`}
        sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}
        data-testid="lyrefly-continue-drawing-btn"
      >
        Resume
      </Button>
    </section>
  );
}
