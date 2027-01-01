import type { LyreflyWorkflowStage } from '../workflow/lyreflyWorkflowStages';

export type LyreflyRoute =
  | { kind: 'gallery' }
  | { kind: 'draw'; projectId: string; pageNodeId?: string; drawer?: 'script' | 'reference' | 'book' }
  | { kind: 'sketch'; seedId: string; pocket?: boolean }
  | { kind: 'pocket' }
  | { kind: 'sketchbook' }
  | { kind: 'workbench' }
  | { kind: 'accounts' }
  | { kind: 'collections'; collectionId?: string }
  | { kind: 'project'; projectId: string; stage?: LyreflyWorkflowStage }
  | { kind: 'profile'; projectId: string }
  | { kind: 'script'; projectId: string };

const STAGE_IDS = new Set<LyreflyWorkflowStage>(['brainstorm', 'script', 'art', 'publish']);

export function parseLyreflyHash(hash: string): LyreflyRoute {
  const cleaned = hash.replace(/^#/, '').replace(/^\//, '');
  const [pathPart = '', queryPart = ''] = cleaned.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  if (segments.length === 0 || segments[0] === 'gallery' || segments[0] === 'shelf' || segments[0] === 'logo-gallery') {
    return { kind: 'gallery' };
  }
  if (segments[0] === 'draw' && segments[1]) {
    const drawerParam = queryPart ? new URLSearchParams(queryPart).get('drawer') : null;
    const drawer =
      drawerParam === 'script' || drawerParam === 'reference' || drawerParam === 'book'
        ? drawerParam
        : undefined;
    return {
      kind: 'draw',
      projectId: decodeURIComponent(segments[1]),
      pageNodeId: segments[2] ? decodeURIComponent(segments[2]) : undefined,
      drawer,
    };
  }
  if (segments[0] === 'sketch' && segments[1]) {
    return {
      kind: 'sketch',
      seedId: decodeURIComponent(segments[1]),
      pocket: segments[2] === 'pocket',
    };
  }
  if (segments[0] === 'pocket') {
    return { kind: 'pocket' };
  }
  if (segments[0] === 'workbench') {
    return { kind: 'workbench' };
  }
  if (segments[0] === 'sketchbook') {
    return { kind: 'sketchbook' };
  }
  // `accounts` is the tab's old name; links to it still land here.
  if (segments[0] === 'identities' || segments[0] === 'accounts') {
    return { kind: 'accounts' };
  }
  if (segments[0] === 'collections') {
    return segments[1] ? { kind: 'collections', collectionId: decodeURIComponent(segments[1]) } : { kind: 'collections' };
  }
  if (segments[0] === 'project' && segments[1]) {
    const projectId = decodeURIComponent(segments[1]);
    if (segments[2] === 'profile') {
      return { kind: 'profile', projectId };
    }
    const maybeStage = segments[2];
    const stage = maybeStage && STAGE_IDS.has(maybeStage as LyreflyWorkflowStage)
      ? (maybeStage as LyreflyWorkflowStage)
      : undefined;
    return { kind: 'project', projectId, stage };
  }
  if (segments[0] === 'script' && segments[1]) {
    return { kind: 'script', projectId: decodeURIComponent(segments[1]) };
  }
  return { kind: 'gallery' };
}

export function lyreflyGalleryHref(): string {
  return '#/gallery';
}

export function lyreflyDrawHref(projectId: string, pageNodeId?: string): string {
  return pageNodeId
    ? `#/draw/${encodeURIComponent(projectId)}/${encodeURIComponent(pageNodeId)}`
    : `#/draw/${encodeURIComponent(projectId)}`;
}

export function lyreflySketchHref(seedId: string, pocket = false): string {
  return pocket
    ? `#/sketch/${encodeURIComponent(seedId)}/pocket`
    : `#/sketch/${encodeURIComponent(seedId)}`;
}

export function lyreflyPocketHref(): string {
  return '#/pocket';
}

export function lyreflySketchbookHref(): string {
  return '#/sketchbook';
}

export function lyreflyCollectionsHref(collectionId?: string): string {
  return collectionId ? `#/collections/${encodeURIComponent(collectionId)}` : '#/collections';
}

export function lyreflyProjectHref(projectId: string): string {
  return `#/project/${encodeURIComponent(projectId)}`;
}

export function lyreflyProjectStageHref(projectId: string, stage: LyreflyWorkflowStage): string {
  return `#/project/${encodeURIComponent(projectId)}/${stage}`;
}

export function lyreflyProjectProfileHref(projectId: string): string {
  return `#/project/${encodeURIComponent(projectId)}/profile`;
}

export function lyreflyScriptHref(projectId: string): string {
  return `#/project/${encodeURIComponent(projectId)}/script`;
}

export function navigateLyreflyHash(href: string): void {
  window.location.hash = href.replace(/^#/, '');
}
