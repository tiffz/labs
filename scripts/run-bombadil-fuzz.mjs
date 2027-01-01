#!/usr/bin/env node
/**
 * Property-based UI fuzzer built on Bombadil (`@antithesishq/bombadil`) against a local
 * production build (`vite preview`).
 *
 * Usage:
 *   npm run test:fuzz:ui                                    # 3 interactive apps, 20s each
 *   npm run test:fuzz:ui -- /cats/overhaul/ /lyrefly/ --seconds=30
 *   npm run test:fuzz:ui -- /drums/ --mode=fuzz --seconds=60 --run-seconds=20
 *   npm run test:fuzz:ui -- --build /encore/
 *
 * Traces land in `.cache/bombadil/` (gitignored). Exits non-zero if any route hits a violation
 * (exit 2) or stalls (exit 1), and prints the `--reproduce` command for failing traces.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const DEFAULT_ROUTES = ['/cats/overhaul/', '/lyrefly/', '/drums/'];
const DEFAULT_SPEC = 'e2e/fuzz/labs.bombadil.ts';
const TRACE_DIR = path.resolve('.cache/bombadil');

function parseArgs(argv) {
  const routes = [];
  let seconds = 20;
  let runSeconds = 15;
  let mode = 'test';
  let spec = DEFAULT_SPEC;
  let shouldBuild = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: npm run test:fuzz:ui -- [routes...] [--seconds=20] [--mode=test|fuzz] [--run-seconds=15] [--spec=path] [--build]',
          '',
          `Default routes: ${DEFAULT_ROUTES.join(' ')}`,
          `Default spec:   ${DEFAULT_SPEC}`,
        ].join('\n'),
      );
      process.exit(0);
    } else if (arg === '--build') {
      shouldBuild = true;
    } else if (arg.startsWith('--seconds=')) {
      seconds = Number(arg.slice('--seconds='.length));
    } else if (arg === '--seconds' && argv[i + 1]) {
      seconds = Number(argv[++i]);
    } else if (arg.startsWith('--run-seconds=')) {
      runSeconds = Number(arg.slice('--run-seconds='.length));
    } else if (arg === '--run-seconds' && argv[i + 1]) {
      runSeconds = Number(argv[++i]);
    } else if (arg.startsWith('--mode=')) {
      mode = arg.slice('--mode='.length);
    } else if (arg === '--mode' && argv[i + 1]) {
      mode = argv[++i];
    } else if (arg.startsWith('--spec=')) {
      spec = arg.slice('--spec='.length);
    } else if (arg === '--spec' && argv[i + 1]) {
      spec = argv[++i];
    } else if (!arg.startsWith('-')) {
      const normalized = arg.startsWith('/') ? arg : `/${arg}`;
      routes.push(normalized.endsWith('/') ? normalized : `${normalized}/`);
    }
  }

  if (mode !== 'test' && mode !== 'fuzz') {
    console.error(`Invalid --mode "${mode}". Use "test" or "fuzz".`);
    process.exit(1);
  }
  if (!Number.isFinite(seconds) || seconds < 5) {
    console.error(`Invalid --seconds "${seconds}". Use a number >= 5.`);
    process.exit(1);
  }

  return {
    routes: routes.length > 0 ? routes : DEFAULT_ROUTES,
    seconds,
    runSeconds: Math.min(runSeconds, seconds),
    mode,
    spec,
    shouldBuild,
  };
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, child, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`vite preview exited early with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server still starting.
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`vite preview did not answer at ${url} within ${timeoutMs}ms`);
}

function routeSlug(route) {
  return route.replace(/^\/|\/$/g, '').replace(/[^a-z0-9]+/gi, '-') || 'home';
}

async function main() {
  const { routes, seconds, runSeconds, mode, spec, shouldBuild } = parseArgs(process.argv.slice(2));

  if (shouldBuild) {
    const build = spawnSync('npm', ['run', 'build'], { stdio: 'inherit' });
    if (build.status !== 0) process.exit(build.status ?? 1);
  } else if (!existsSync(path.resolve('dist/index.html'))) {
    console.error('dist/index.html not found. Run `npm run build` first, or pass `--build`.');
    process.exit(1);
  }

  mkdirSync(TRACE_DIR, { recursive: true });
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const viteBin = path.resolve('node_modules/.bin/vite');
  const preview = spawn(
    viteBin,
    ['preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--bypass-lock'],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let previewStderr = '';
  preview.stderr.on('data', (chunk) => {
    previewStderr += chunk.toString();
  });

  const stopPreview = () => {
    if (preview.exitCode === null && !preview.killed) preview.kill('SIGTERM');
  };
  process.on('SIGINT', () => {
    stopPreview();
    process.exit(130);
  });

  try {
    await waitForServer(`${baseUrl}/`, preview);
    const failures = [];
    const stamp = Date.now();

    for (const route of routes) {
      const url = `${baseUrl}${route}`;
      const allowPattern = `${baseUrl}${route}*`;
      const tracePath = path.join(TRACE_DIR, `${routeSlug(route)}-${stamp}.bin`);
      const bombadilArgs =
        mode === 'fuzz'
          ? [
              'bombadil',
              'browser',
              'fuzz',
              '--headless',
              '--no-sandbox',
              '--no-screenshots',
              '--time-limit-fuzz',
              `${seconds}s`,
              '--time-limit-run',
              `${runSeconds}s`,
              '--allow-url',
              allowPattern,
              '--output-path',
              tracePath,
              url,
              spec,
            ]
          : [
              'bombadil',
              'browser',
              'test',
              '--headless',
              '--no-sandbox',
              '--no-screenshots',
              '--time-limit',
              `${seconds}s`,
              '--exit-on-violation',
              '--allow-url',
              allowPattern,
              '--output-path',
              tracePath,
              url,
              spec,
            ];

      console.log(`\n== Bombadil (${mode}, ${seconds}s): ${route} ==`);
      const run = spawnSync('npx', bombadilArgs, { stdio: 'inherit' });
      if (run.status !== 0) {
        failures.push({ route, code: run.status ?? 1, tracePath });
      }
    }

    if (failures.length > 0) {
      console.error('\nBombadil found failures:');
      for (const f of failures) {
        console.error(`  - ${f.route} (exit ${f.code}): trace at ${f.tracePath}`);
      }
      process.exit(2);
    }

    console.log(`\nBombadil passed on ${routes.length} route(s) (${seconds}s each).`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    if (previewStderr.trim()) console.error(previewStderr.trim());
    process.exit(1);
  } finally {
    stopPreview();
  }
}

await main();
