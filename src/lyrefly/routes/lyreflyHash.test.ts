import { describe, expect, it } from 'vitest';

import { lyreflyProjectProfileHref, lyreflyProjectStageHref, lyreflyScriptHref, parseLyreflyHash } from '../routes/lyreflyHash';

describe('parseLyreflyHash', () => {
  it('parses gallery', () => {
    expect(parseLyreflyHash('#/gallery')).toEqual({ kind: 'gallery' });
  });

  it('treats legacy logo gallery hash as comics shelf', () => {
    expect(parseLyreflyHash('#/logo-gallery')).toEqual({ kind: 'gallery' });
  });

  it('parses sketchbook', () => {
    expect(parseLyreflyHash('#/sketchbook')).toEqual({ kind: 'sketchbook' });
  });

  it('parses collections and one collection', () => {
    expect(parseLyreflyHash('#/collections')).toEqual({ kind: 'collections' });
    expect(parseLyreflyHash('#/collections/abc-1')).toEqual({ kind: 'collections', collectionId: 'abc-1' });
  });

  it('parses project with stage', () => {
    expect(parseLyreflyHash('#/project/abc/script')).toEqual({
      kind: 'project',
      projectId: 'abc',
      stage: 'script',
    });
  });

  it('parses project profile route', () => {
    expect(parseLyreflyHash('#/project/abc/profile')).toEqual({
      kind: 'profile',
      projectId: 'abc',
    });
  });

  it('parses legacy script route', () => {
    expect(parseLyreflyHash('#/script/abc')).toEqual({ kind: 'script', projectId: 'abc' });
  });

  it('builds stage hrefs', () => {
    expect(lyreflyProjectStageHref('abc', 'art')).toBe('#/project/abc/art');
    expect(lyreflyProjectProfileHref('abc')).toBe('#/project/abc/profile');
    expect(lyreflyScriptHref('abc')).toBe('#/project/abc/script');
  });

  it('parses draw, sketch, and pocket studio routes', () => {
    expect(parseLyreflyHash('#/draw/proj-1')).toEqual({ kind: 'draw', projectId: 'proj-1', pageNodeId: undefined });
    expect(parseLyreflyHash('#/draw/proj-1/page-2')).toEqual({ kind: 'draw', projectId: 'proj-1', pageNodeId: 'page-2' });
    expect(parseLyreflyHash('#/sketch/seed-9')).toEqual({ kind: 'sketch', seedId: 'seed-9', pocket: false });
    expect(parseLyreflyHash('#/sketch/seed-9/pocket')).toEqual({ kind: 'sketch', seedId: 'seed-9', pocket: true });
    expect(parseLyreflyHash('#/pocket')).toEqual({ kind: 'pocket' });
  });
});
