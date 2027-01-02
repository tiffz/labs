import { describe, expect, it } from 'vitest';

import { mergeLyreflyIdentities } from '../../drive/lyreflyIdentitiesMerge';
import { mergeLyreflyProjectFields } from '../../drive/lyreflyPackageFieldMerge';
import { createBlankComicProject } from '../../types';
import { createBlankCanvasDoc, DEFAULT_BRAND_KIT, type LyreflyCanvasDoc } from '../types';
import { mergeLyreflyCanvasDoc } from './lyreflyCanvasMerge';

const T0 = '2026-11-01T00:00:00.000Z';
const T1 = '2026-11-01T01:00:00.000Z';
const T2 = '2026-11-01T02:00:00.000Z';

function baseDoc(): LyreflyCanvasDoc {
  const doc = createBlankCanvasDoc({ pageNodeId: 'page-1', projectId: 'proj-1', width: 1024, height: 1024 });
  doc.updatedAt = T0;
  return doc;
}

describe('mergeLyreflyCanvasDoc (ADR 0033 B2)', () => {
  it('auto-merges disjoint tile edits on the same layer cleanly', () => {
    const local = baseDoc();
    const remote = baseDoc();
    const localInks = local.layers.find((l) => l.id === 'layer-inks')!;
    const remoteInks = remote.layers.find((l) => l.id === 'layer-inks')!;

    localInks.tileRefs = {
      '0_0': { version: 2, contentHash: 'aaaa1111', driveFileId: 'drv-a', updatedAt: T1 },
    };
    remoteInks.tileRefs = {
      '1_0': { version: 2, contentHash: 'bbbb2222', driveFileId: 'drv-b', updatedAt: T2 },
    };

    const { doc: merged, forkedLayerIds } = mergeLyreflyCanvasDoc(local, remote);
    const inks = merged.layers.find((l) => l.id === 'layer-inks')!;
    expect(inks.tileRefs?.['0_0']?.contentHash).toBe('aaaa1111');
    expect(inks.tileRefs?.['1_0']?.contentHash).toBe('bbbb2222');
    expect(forkedLayerIds).toEqual([]);
  });

  it('preserves erased empty tiles instead of resurrecting stale remote tiles', () => {
    const local = baseDoc();
    const remote = baseDoc();
    const localInks = local.layers.find((l) => l.id === 'layer-inks')!;
    const remoteInks = remote.layers.find((l) => l.id === 'layer-inks')!;

    // Remote has older tile; local explicitly erased it after that base.
    remoteInks.tileRefs = {
      '0_0': { version: 1, contentHash: 'oldhash1', driveFileId: 'drv-old', updatedAt: T0 },
    };
    localInks.tileRefs = {
      '0_0': {
        version: 2,
        contentHash: 'empty',
        baseContentHash: 'oldhash1',
        empty: true,
        updatedAt: T1,
      },
    };

    const { doc: merged, forkedLayerIds } = mergeLyreflyCanvasDoc(local, remote);
    const inks = merged.layers.find((l) => l.id === 'layer-inks')!;
    expect(inks.tileRefs?.['0_0']?.empty).toBe(true);
    expect(forkedLayerIds).toEqual([]);
  });

  it('forks conflicting concurrent edits to the same tile into a sibling layer with zero lost pixels', () => {
    const local = baseDoc();
    const remote = baseDoc();
    const localInks = local.layers.find((l) => l.id === 'layer-inks')!;
    const remoteInks = remote.layers.find((l) => l.id === 'layer-inks')!;

    localInks.tileRefs = {
      '0_0': { version: 2, contentHash: 'ipad1111', baseContentHash: 'base0000', driveFileId: 'drv-ipad', updatedAt: T1 },
    };
    remoteInks.tileRefs = {
      '0_0': { version: 2, contentHash: 'desk2222', baseContentHash: 'base0000', driveFileId: 'drv-desk', updatedAt: T2 },
    };

    const { doc: merged, forkedLayerIds } = mergeLyreflyCanvasDoc(local, remote);
    const inks = merged.layers.find((l) => l.id === 'layer-inks')!;
    const fork = merged.layers.find((l) => l.name === 'Inks (other device)');
    expect(forkedLayerIds).toHaveLength(1);
    expect(inks.tileRefs?.['0_0']?.contentHash).toBe('ipad1111');
    expect(fork).toBeDefined();
    expect(fork?.tileRefs?.['0_0']?.contentHash).toBe('desk2222');
    expect(fork?.tileRefs?.['0_0']?.driveFileId).toBe('drv-desk');
  });

  it('honors vector speech bubble tombstones so deleted bubbles never resurrect', () => {
    const local = baseDoc();
    const remote = baseDoc();
    const localLetters = local.layers.find((l) => l.id === 'layer-letters')!;
    const remoteLetters = remote.layers.find((l) => l.id === 'layer-letters')!;

    const bubble = {
      id: 'bub-1',
      kind: 'speech' as const,
      text: 'Rain outside',
      x: 200,
      y: 200,
      width: 180,
      height: 80,
      fontFamily: 'sans-serif',
      fontSize: 28,
      textColor: '#171717',
      fillColor: '#ffffff',
      strokeColor: '#171717',
      strokeWidth: 3,
      updatedAt: T0,
    };
    remoteLetters.bubbles = [bubble];
    localLetters.bubbles = [];
    localLetters.deletedVectorIds = { 'bub-1': T1 };

    const { doc: merged } = mergeLyreflyCanvasDoc(local, remote);
    const letters = merged.layers.find((l) => l.id === 'layer-letters')!;
    expect(letters.bubbles).toEqual([]);
    expect(letters.deletedVectorIds?.['bub-1']).toBe(T1);
  });

  it('does not fork a sibling layer on a sequential single-device edit after syncing', () => {
    const local = baseDoc();
    const remote = baseDoc();
    const localInks = local.layers.find((l) => l.id === 'layer-inks')!;
    const remoteInks = remote.layers.find((l) => l.id === 'layer-inks')!;

    // Remote has v1 synced from this device earlier; local then drew v2 on top of v1.
    remoteInks.tileRefs = {
      '0_0': { version: 1, contentHash: 'hash1111', baseContentHash: 'hash1111', driveFileId: 'drv-v1', updatedAt: T0 },
    };
    localInks.tileRefs = {
      '0_0': { version: 2, contentHash: 'hash2222', baseContentHash: 'hash1111', driveFileId: 'drv-v2', updatedAt: T1 },
    };

    const { doc: merged, forkedLayerIds } = mergeLyreflyCanvasDoc(local, remote);
    const inks = merged.layers.find((l) => l.id === 'layer-inks')!;
    expect(forkedLayerIds).toEqual([]);
    expect(merged.layers.some((l) => l.name.includes('other device'))).toBe(false);
    expect(inks.tileRefs?.['0_0']?.contentHash).toBe('hash2222');
    expect(inks.tileRefs?.['0_0']?.driveFileId).toBe('drv-v2');
  });

  it('does not copy remote stale compositeDriveFileId onto a newer unsynced local composite', () => {
    const local = baseDoc();
    const remote = baseDoc();
    local.updatedAt = T2;
    local.compositeHash = 'local-new-comp';
    local.compositeDriveFileId = undefined;

    remote.updatedAt = T1;
    remote.compositeHash = 'remote-old-comp';
    remote.compositeDriveFileId = 'drv-old-comp';

    const { doc: merged } = mergeLyreflyCanvasDoc(local, remote);
    expect(merged.compositeHash).toBe('local-new-comp');
    expect(merged.compositeDriveFileId).toBeUndefined();
  });

  it('produces distinct fork layer ids for distinct concurrent conflicts at the same timestamp', () => {
    const local = baseDoc();
    const remoteA = baseDoc();
    const remoteB = baseDoc();
    local.layers.find((l) => l.id === 'layer-inks')!.tileRefs = {
      '0_0': { version: 2, contentHash: 'local-aaa', baseContentHash: 'base0000', updatedAt: T1 },
    };
    remoteA.layers.find((l) => l.id === 'layer-inks')!.tileRefs = {
      '0_0': { version: 2, contentHash: 'remote-bbb', baseContentHash: 'base0000', driveFileId: 'drv-b', updatedAt: T1 },
    };
    remoteB.layers.find((l) => l.id === 'layer-inks')!.tileRefs = {
      '0_0': { version: 2, contentHash: 'remote-ccc', baseContentHash: 'base0000', driveFileId: 'drv-c', updatedAt: T1 },
    };

    const resA = mergeLyreflyCanvasDoc(local, remoteA);
    const resB = mergeLyreflyCanvasDoc(local, remoteB);
    expect(resA.forkedLayerIds).toHaveLength(1);
    expect(resB.forkedLayerIds).toHaveLength(1);
    expect(resA.forkedLayerIds[0]).not.toBe(resB.forkedLayerIds[0]);
  });

  it('preserves Phase 4 optional layer metadata (locked, groupId, collapsed, group kind, extended blend modes) across merge', () => {
    const local = baseDoc();
    const remote = baseDoc();
    const groupLayer = {
      id: 'grp-inks',
      name: 'Foreground',
      kind: 'group' as const,
      visible: true,
      opacity: 1,
      blendMode: 'normal' as const,
      clippedToBelow: false,
      isReference: false,
      alphaLock: false,
      collapsed: true,
      updatedAt: T1,
    };
    remote.layers.push(groupLayer);
    const remoteInks = remote.layers.find((l) => l.id === 'layer-inks')!;
    remoteInks.locked = true;
    remoteInks.groupId = 'grp-inks';
    remoteInks.blendMode = 'soft-light';
    remoteInks.updatedAt = T2;

    const { doc: merged } = mergeLyreflyCanvasDoc(local, remote);
    const mergedGroup = merged.layers.find((l) => l.id === 'grp-inks');
    const mergedInks = merged.layers.find((l) => l.id === 'layer-inks');
    expect(mergedGroup?.kind).toBe('group');
    expect(mergedGroup?.collapsed).toBe(true);
    expect(mergedInks?.locked).toBe(true);
    expect(mergedInks?.groupId).toBe('grp-inks');
    expect(mergedInks?.blendMode).toBe('soft-light');
  });

  it('merges clipToPanels with explicit true/false winning on newer doc and preserving prior value when omitted', () => {
    const localOn = { ...baseDoc(), clipToPanels: true, updatedAt: T1 };
    const remoteOlderClient = { ...baseDoc(), updatedAt: T2 };
    expect(mergeLyreflyCanvasDoc(localOn, remoteOlderClient).doc.clipToPanels).toBe(true);

    const remoteExplicitOff = { ...baseDoc(), clipToPanels: false, updatedAt: T2 };
    expect(mergeLyreflyCanvasDoc(localOn, remoteExplicitOff).doc.clipToPanels).toBe(false);

    const localOff = { ...baseDoc(), clipToPanels: false, updatedAt: T1 };
    const remoteExplicitOn = { ...baseDoc(), clipToPanels: true, updatedAt: T2 };
    expect(mergeLyreflyCanvasDoc(localOff, remoteExplicitOn).doc.clipToPanels).toBe(true);
  });
});

describe('BrandKit & CharacterPalettes merge policies (ADR 0033 B5)', () => {
  it('preserves series brandKit when a newer un-migrated device omits brandKit, and allows explicit null clear', () => {
    const withKit = {
      id: 's1',
      title: 'Slant of Rain',
      brandKit: { ...DEFAULT_BRAND_KIT, letteringFontSize: 32 },
      updatedAt: T0,
    };
    const newerWithoutField = { id: 's1', title: 'Slant of Rain', updatedAt: T1 };
    const merged = mergeLyreflyIdentities(
      { personas: [], series: [withKit], accounts: [] },
      { personas: [], series: [newerWithoutField], accounts: [] },
    );
    expect(merged.series[0]?.brandKit?.letteringFontSize).toBe(32);

    const cleared = { id: 's1', title: 'Slant of Rain', brandKit: null, updatedAt: T2 };
    const mergedCleared = mergeLyreflyIdentities(
      { personas: [], series: [withKit], accounts: [] },
      { personas: [], series: [cleared], accounts: [] },
    );
    expect(mergedCleared.series[0]?.brandKit).toBeNull();
  });

  it('merges ComicProject.characterPalettes by id union with newer updatedAt winning', () => {
    const base = createBlankComicProject(T0);
    const local = {
      ...base,
      characterPalettes: [
        { id: 'c1', name: 'Mina', swatches: [{ id: 'sw1', label: 'Coat', hex: '#224466' }], updatedAt: T1 },
      ],
      updatedAt: T1,
    };
    const remote = {
      ...base,
      characterPalettes: [
        { id: 'c1', name: 'Mina', swatches: [{ id: 'sw1', label: 'Coat', hex: '#113355' }], updatedAt: T2 },
        { id: 'c2', name: 'Rain', swatches: [{ id: 'sw2', label: 'Sky', hex: '#99bbee' }], updatedAt: T1 },
      ],
      updatedAt: T2,
    };

    const merged = mergeLyreflyProjectFields(local, remote);
    expect(merged.characterPalettes).toHaveLength(2);
    expect(merged.characterPalettes?.find((c) => c.id === 'c1')?.swatches[0]?.hex).toBe('#113355');
    expect(merged.characterPalettes?.find((c) => c.id === 'c2')?.name).toBe('Rain');
  });
});
