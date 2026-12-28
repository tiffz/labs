// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  noteBeatAnswer,
  noteListen,
  stanzaListenReport,
} from './stanzaListenLog';

describe('listen log', () => {
  beforeEach(() => localStorage.clear());

  it('files each answer under the song it was about, and names no song', () => {
    noteListen({ songId: 'secret-a', bpm: 120, score: 2.5 });
    noteListen({ songId: 'secret-b', problem: 'no-beat' });
    noteBeatAnswer('secret-a', 'between');
    noteBeatAnswer('secret-a', 'yes');
    noteBeatAnswer('secret-b', 'yes');
    const report = stanzaListenReport();
    expect(report).toContain('song 1: 120 BPM, score 2.50: between, yes');
    expect(report).toContain('song 2: no tempo (no-beat)');
    expect(report).not.toContain('secret');
  });

  it('keeps the latest 50', () => {
    for (let i = 0; i < 60; i += 1)
      noteListen({ songId: `s${i}`, bpm: 60 + i });
    const lines = stanzaListenReport().split('\n');
    expect(lines).toHaveLength(50);
    expect(lines.at(-1)).toContain('119 BPM');
  });

  it('never breaks practice when storage is blocked or damaged', () => {
    localStorage.setItem('stanza:listen-log:v1', '{oops');
    expect(stanzaListenReport()).toBe('No listens yet.');
    const set = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('full');
      });
    expect(() => noteListen({ songId: 'a', bpm: 100 })).not.toThrow();
    set.mockRestore();
  });
});
