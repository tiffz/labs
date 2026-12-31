import axe, { type AxeResults } from 'axe-core';

/** Every rule axe turns on by default, at every impact level, except the ones jsdom cannot judge. `container` must be in the page. */
export async function runA11yAudit(container: HTMLElement): Promise<AxeResults> {
  // jsdom does no layout, so it cannot tell colours apart.
  const colorRules = axe
    .getRules(['cat.color'])
    .map(({ ruleId }) => [ruleId, { enabled: false }]);
  return axe.run(container, {
    rules: {
      ...Object.fromEntries(colorRules),
      // JSDOM does not provide landmarks/body context equivalent to browser screen readers.
      region: { enabled: false },
      // axe 4.14 turned this off by default.
      'landmark-complementary-is-top-level': { enabled: true },
    },
  });
}
