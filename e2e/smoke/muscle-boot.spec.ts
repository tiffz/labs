import { test } from '../labsTest';
import { bootAppShell } from '../helpers/bootAppShell';
import { MUSCLE_TRACE } from '../helpers/muscleTrace';
import { SMOKE_ROUTE_SPECS } from '../routeRegistry';

test.use({ trace: MUSCLE_TRACE });

test.describe('Muscle Memory boot', () => {
  for (const spec of SMOKE_ROUTE_SPECS.filter((s) => s.route === '/muscle/')) {
    test(`boots ${spec.route}`, async ({ page }) => {
      await bootAppShell(page, spec);
    });
  }
});
