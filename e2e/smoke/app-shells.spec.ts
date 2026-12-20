import { test } from '../labsTest';
import { bootAppShell } from '../helpers/bootAppShell';
import { SMOKE_ROUTE_SPECS } from '../routeRegistry';

test.describe('All app shells smoke', () => {
  for (const spec of SMOKE_ROUTE_SPECS.filter((s) => !s.ownBootSpec)) {
    test(`boots ${spec.route}`, async ({ page }) => {
      await bootAppShell(page, spec);
    });
  }
});
