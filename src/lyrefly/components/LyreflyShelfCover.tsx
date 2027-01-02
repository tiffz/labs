import { useEffect, useMemo, useState, type CSSProperties, type ReactElement } from 'react';

import { loadRevisionBlobUrl, loadVisualDevBlobUrl } from '../db/lyreflyProjectMutations';
import { coverInitialFromTitle, coverPaletteForProject } from '../design/lyreflyCoverPalette';
import { loadPageDisplayBlobUrl } from '../studio/storage/lyreflyCanvasStorage';
import type { ComicProject, LyreflyAssetRef } from '../types';

export type LyreflyShelfCoverProps = {
  project: ComicProject;
  /** Cover page node id when a live studio canvas composite exists. */
  coverPageNodeId?: string;
  /** Active revision on the front cover page when available. */
  coverRevisionId?: string;
  /** Newest concept-art image when no cover page art exists. */
  conceptAssetId?: string;
};

async function loadCoverRefUrl(ref: LyreflyAssetRef): Promise<string | null> {
  if (ref.kind === 'visual_dev' || ref.kind === 'cover') {
    return loadVisualDevBlobUrl(ref.id);
  }
  if (ref.kind === 'page_revision') {
    return loadRevisionBlobUrl(ref.id);
  }
  return null;
}

async function inspectCoverImage(url: string): Promise<{ blank: boolean; landscape: boolean }> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return { blank: false, landscape: false };
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const landscape = img.naturalWidth > img.naturalHeight * 1.05;
      try {
        const size = 12;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ blank: false, landscape });
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);
        const r0 = data[0] ?? 255;
        const g0 = data[1] ?? 255;
        const b0 = data[2] ?? 255;
        const a0 = data[3] ?? 0;
        for (let i = 4; i < data.length; i += 4) {
          if (
            Math.abs((data[i] ?? 0) - r0) > 6 ||
            Math.abs((data[i + 1] ?? 0) - g0) > 6 ||
            Math.abs((data[i + 2] ?? 0) - b0) > 6 ||
            Math.abs((data[i + 3] ?? 0) - a0) > 6
          ) {
            resolve({ blank: false, landscape });
            return;
          }
        }
        const isBlankStubPixel = a0 < 16 || (r0 >= 245 && g0 >= 245 && b0 >= 245);
        resolve({ blank: isBlankStubPixel, landscape });
      } catch {
        resolve({ blank: false, landscape });
      }
    };
    img.onerror = () => resolve({ blank: true, landscape: false });
    img.src = url;
  });
}

export function LyreflyShelfCover({
  project,
  coverPageNodeId,
  coverRevisionId,
  conceptAssetId,
}: LyreflyShelfCoverProps): ReactElement {
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [isLandscape, setIsLandscape] = useState(false);
  const palette = useMemo(() => coverPaletteForProject(project.id), [project.id]);
  const initial = coverInitialFromTitle(project.title);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    void (async () => {
      let loaded: string | null = null;
      let landscape = false;
      if (coverPageNodeId) {
        loaded = await loadPageDisplayBlobUrl(coverPageNodeId, coverRevisionId);
      } else if (project.coverRef) {
        loaded = await loadCoverRefUrl(project.coverRef);
      } else if (coverRevisionId) {
        loaded = await loadRevisionBlobUrl(coverRevisionId);
      } else if (conceptAssetId) {
        loaded = await loadVisualDevBlobUrl(conceptAssetId);
      }
      if (loaded) {
        const info = await inspectCoverImage(loaded);
        landscape = info.landscape;
        if (info.blank) {
          URL.revokeObjectURL(loaded);
          loaded = null;
          landscape = false;
        }
      }
      if (cancelled) {
        if (loaded) URL.revokeObjectURL(loaded);
        return;
      }
      objectUrl = loaded;
      setIsLandscape(landscape);
      setCoverUrl(loaded);
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [conceptAssetId, coverPageNodeId, coverRevisionId, project.coverRef, project.updatedAt]);

  const style = useMemo((): CSSProperties | undefined => {
    if (coverUrl) return undefined;
    return {
      '--lyrefly-cover-wash-custom': palette.wash,
    } as CSSProperties;
  }, [coverUrl, palette]);

  return (
    <div
      className="lyrefly-shelf__cover"
      style={style}
      data-has-cover={coverUrl ? 'true' : 'false'}
      aria-hidden
    >
      {coverUrl ? (
        <img
          className="lyrefly-shelf__cover-img"
          data-landscape={isLandscape ? 'true' : 'false'}
          src={coverUrl}
          alt=""
        />
      ) : (
        <div className="lyrefly-shelf__cover-frame">
          <span className="lyrefly-shelf__cover-rule" />
          <span className="lyrefly-shelf__cover-initial">{initial}</span>
          <span className="lyrefly-shelf__cover-dots" />
        </div>
      )}
    </div>
  );
}
