import { test, expect } from '../labsTest';
import {
  E2E_GUEST_SNAPSHOT_FILE_ID,
  stubEncoreGuestSnapshotFetch,
} from '../helpers/encoreGuestShare';

/**
 * Guest share is a P0 surface, so it must not depend on a server of ours: Drive serves the file.
 * This smoke stubs the dev proxy and Drive, and fails when the app asks the session BFF instead.
 */
test.describe('Encore guest share preview', () => {
  test('loads the snapshot without the session BFF', async ({ page }) => {
    const serverHits = await stubEncoreGuestSnapshotFetch(page);
    await page.goto(`/encore/#/share/${E2E_GUEST_SNAPSHOT_FILE_ID}`);

    await expect(page.getByRole('heading', { name: /E2E.*Repertoire/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Guest Smoke Song')).toBeVisible();
    await expect(page.getByRole('heading', { name: /Couldn.*open this snapshot/i })).toHaveCount(0);

    expect(serverHits, 'guest share must not depend on the session BFF').toEqual([]);
  });
});
