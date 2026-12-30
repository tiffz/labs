import type { VoiceRange } from './types';

const KEY_RANGE = 'melodia:range:v2';
const KEY_TUNE = 'melodia:tune:v2';
const KEY_DONE = 'melodia:done:v2';
const KEY_MIC = 'melodia:micDeviceId';

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* Private windows and full storage: the app still works, it only forgets. */
  }
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(read(key) ?? 'null');
  } catch {
    return null;
  }
}

/** `null` until the singer has told us, so the app asks and never assumes a voice. */
export function readRange(): VoiceRange | null {
  const saved = readJson(KEY_RANGE) as Partial<VoiceRange> | null;
  if (!saved || !Number.isFinite(saved.low) || !Number.isFinite(saved.high)) return null;
  return saved.low! < saved.high! ? { low: saved.low!, high: saved.high! } : null;
}

export function writeRange(range: VoiceRange): void {
  write(KEY_RANGE, JSON.stringify(range));
}

export const readTuneId = (): string | null => read(KEY_TUNE);
export const writeTuneId = (id: string): void => write(KEY_TUNE, id);

/** Tunes sung with every note right. */
export function readDone(): string[] {
  const saved = readJson(KEY_DONE);
  return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
}

export const writeDone = (ids: string[]): void => write(KEY_DONE, JSON.stringify(ids));

export const readMicId = (): string => read(KEY_MIC) || 'default';
export const writeMicId = (id: string): void => write(KEY_MIC, id);
