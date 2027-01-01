/**
 * Remembers the last drawn comic page or loose sketch in localStorage so the
 * Shelf offers a 1-tap "Continue drawing" resume bar.
 */
const STORAGE_KEY = 'lyrefly.lastStudioSession.v1';

export type LastStudioSession =
  | { kind: 'comic'; projectId: string; pageNodeId: string; title: string; pageLabel: string; updatedAt: string }
  | { kind: 'sketch'; seedId: string; title: string; updatedAt: string };

export function saveLastStudioSession(session: LastStudioSession): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Storage quota or private mode; ignore silently.
  }
}

export function readLastStudioSession(): LastStudioSession | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastStudioSession>;
    if (parsed.kind === 'comic' && parsed.projectId && parsed.pageNodeId) {
      return parsed as LastStudioSession;
    }
    if (parsed.kind === 'sketch' && parsed.seedId) {
      return parsed as LastStudioSession;
    }
    return null;
  } catch {
    return null;
  }
}
