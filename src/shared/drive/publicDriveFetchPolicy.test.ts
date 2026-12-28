import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isPublicDriveGuestFetchConfigured,
  resolvePublicDriveFetchRoute,
} from './buildPublicDriveAltMediaUrl';

/**
 * Guardrail: opening a shared link must not depend on a server of ours. Google Drive serves public
 * files to the browser directly, so a session BFF outage must not break guest links.
 * See `docs/AGENT_INVARIANTS.md`.
 */
describe('public Drive fetch policy (static hosting)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads Drive directly in production, with or without the session BFF', () => {
    vi.stubEnv('MODE', 'production');
    vi.stubEnv('VITE_GOOGLE_API_KEY', 'k');
    for (const bff of ['', 'https://labs-session-bff.example.workers.dev']) {
      vi.stubEnv('VITE_LABS_SESSION_BFF_URL', bff);
      expect(resolvePublicDriveFetchRoute()).toBe('direct');
      expect(isPublicDriveGuestFetchConfigured()).toBe(true);
    }
  });
});
