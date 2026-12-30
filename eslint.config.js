import globals from 'globals';
import tseslint from 'typescript-eslint';
import pluginReact from 'eslint-plugin-react';
import pluginReactHooks from 'eslint-plugin-react-hooks';
import pluginReactRefresh from 'eslint-plugin-react-refresh';
import pluginJsxA11y from 'eslint-plugin-jsx-a11y';
import js from '@eslint/js';
import effectRules from './eslint-rules/effects.mjs';

export default [
  // Global ignores
  {
    // .cache/ is gitignored scratch (ESLint's own cache, e2e state, agent probes). Flat config does
    // not read .gitignore, so without this `eslint .` lints whatever is left there.
    ignores: ['dist/', 'node_modules/', '*.min.js', 'build/', 'coverage/', 'public/', 'storybook-static/', '.claude/worktrees/', '.cache/'],
  },

  // Base JS and TS configs
  js.configs.recommended,
  ...tseslint.configs.recommended,

  // Config for Node.js files (e.g., config files in root)
  {
    files: [
      'eslint.config.js',
      'vite.config.ts',
      'vite.config.js',
      'postcss.config.js',
      'tailwind.config.cjs',
      'scripts/**/*.mjs',
      'scripts/**/*.js',
    ],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },

  // Config for React application source files
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: {
      react: pluginReact,
      'react-hooks': pluginReactHooks,
      'react-refresh': pluginReactRefresh,
      'jsx-a11y': pluginJsxA11y,
      'labs-effects': effectRules,
    },
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
    rules: {
      ...pluginReact.configs.recommended.rules,
      ...pluginReactHooks.configs.recommended.rules,
      ...pluginJsxA11y.flatConfigs.recommended.rules,
      // react-hooks v7 folded React Compiler checks into `recommended` as
      // errors. Keep all 14 `off` here: enabling even one triggers React
      // Compiler's Babel pass inside `npm run lint` and `lint-staged` (measured
      // >4 min cold vs ~45s without). `scripts/check-react-hooks-ratchet.mjs`
      // enforces all 14 per-rule on its own cache and CI job, so the 7 rules
      // already at 0 hard-fail on any new violation without slowing `lint`.
      'react-hooks/static-components': 'off',
      'react-hooks/use-memo': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/globals': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/error-boundaries': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/set-state-in-render': 'off',
      'react-hooks/config': 'off',
      'react-hooks/gating': 'off',
      'react-hooks/incompatible-library': 'off',
      'react-hooks/unsupported-syntax': 'off',
      // exhaustive-deps ships as 'warn' in recommended and lint sets no
      // --max-warnings, so stale/missing effect deps never blocked CI. The
      // active count is already 0 (every real case is an explicit inline
      // eslint-disable with a documented reason), so promote to 'error': new
      // undisabled violations now fail CI instead of silently warning.
      'react-hooks/exhaustive-deps': 'error',
      // The two effect bugs this repo keeps writing: docs/REACT_EFFECTS.md.
      'labs-effects/guard-async-effect': 'error',
      'labs-effects/no-draft-reset-in-effect': 'error',
      'labs-effects/no-frame-in-promise': 'error',
      // Function size / complexity are held `off` here and tracked by an ADVISORY
      // ratchet (scripts/check-complexity-ratchet.mjs, baseline complexity-baseline.json)
      // that reports growth but never fails the build. The file-size guard
      // (componentSizeGuardrails) catches whole god-files; these catch a single huge
      // function or deeply-nested branch inside a small file. Burn the baseline down,
      // then flip a rule to 'error' here and drop it from the ratchet's RULE_OVERRIDES.
      complexity: 'off',
      'max-lines-per-function': 'off',
      'react/react-in-jsx-scope': 'off',
      // Enforced after the SPA a11y audit. Keep these at 'error' so new
      // regressions block CI instead of silently accumulating.
      'jsx-a11y/click-events-have-key-events': 'error',
      'jsx-a11y/control-has-associated-label': 'off',
      'jsx-a11y/interactive-supports-focus': 'error',
      'jsx-a11y/label-has-associated-control': 'off',
      'jsx-a11y/media-has-caption': 'error',
      'jsx-a11y/no-autofocus': 'error',
      'jsx-a11y/no-noninteractive-element-interactions': 'error',
      'jsx-a11y/no-noninteractive-tabindex': 'error',
      'jsx-a11y/no-static-element-interactions': 'error',
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      // Allow react-three-fiber JSX properties (position, rotation, geometry, material, etc.)
      'react/no-unknown-property': [
        'error',
        {
          ignore: [
            'position',
            'rotation',
            'scale',
            'geometry',
            'material',
            'intensity',
            'object',
            'args',
            'attach',
            'castShadow',
            'receiveShadow',
            'renderOrder',
          ],
        },
      ],
      // Google TypeScript Style Guide: Prefer named imports over default imports
      // Note: This is a warning, not an error, to allow gradual migration
      'import/no-default-export': 'off', // We'll use a custom rule or manual review
      // Enforce consistent import ordering (style guide recommends: imports, then implementation)
      'import/order': 'off', // Can be enabled with eslint-plugin-import if needed
      // Console policy: route diagnostics through shared/utils/serverLogger.
      // `warn` for now because ~40 call sites predate this rule — see the
      // Phase 2 plan in docs/ENGINEERING_AUDIT. Once those are routed, flip
      // to `error`.
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },

  // Frames stop in a hidden tab, and sound driven by them stops too. Audio code loops through
  // PreciseScheduler, which swaps to a timer there. Exempt a line, with the reason, if it has its
  // own timer or only draws.
  {
    files: [
      'src/shared/{audio,rhythm,hooks,playback}/**/*.{ts,tsx}',
      'src/chords/utils/playback/**/*.ts',
    ],
    ignores: ['**/*.test.{ts,tsx}', '**/__test__/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            ":matches(Identifier[name='requestAnimationFrame'], Literal[value='requestAnimationFrame'])",
          message:
            'Frames stop in a hidden tab, so sound driven by them stops. Loop through PreciseScheduler.startLoop.',
        },
      ],
    },
  },

  // Known fault, not an exception: a hidden tab stalls Encore's sync here. Another change owns the
  // file. Delete this block when it calls afterPaint.
  {
    files: ['src/encore/drive/repertoireSync.ts'],
    rules: {
      'labs-effects/no-frame-in-promise': 'off',
    },
  },

  // Tests may freely use console for diagnostic output; do not warn there.
  {
    files: ['src/**/*.test.{ts,tsx}', 'src/**/__test__/**/*.{ts,tsx}', 'src/shared/test/**/*.{ts,tsx}'],
    rules: {
      'no-console': 'off',
    },
  },

  // Shared server logger internally uses console to surface bootstrap issues
  // (and has its own explicit comments); exempt it from the rule.
  {
    files: ['src/shared/utils/serverLogger.ts'],
    rules: {
      'no-console': 'off',
    },
  },

  // CLI runners / tooling scripts executed via `tsx` print diagnostic output
  // directly to stdout by design; the serverLogger policy does not apply.
  {
    files: [
      'src/shared/beat/regression/**/*.{ts,tsx}',
      'src/shared/beat/bpmAccuracyTest.ts',
      'scripts/**/*.{ts,mjs,js}',
    ],
    rules: {
      'no-console': 'off',
    },
  },
];
