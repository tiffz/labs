/**
 * Lets a tester who knows nothing play an app through screenshots and a real mouse.
 * Used by the labs-fresh-player skill.
 *
 *   node scripts/fresh-player.mjs serve <dir> <url> [--phone] [--plant <faults.json>]
 *   node scripts/fresh-player.mjs <dir> click <x> <y> [times] [msBetween]
 *   node scripts/fresh-player.mjs <dir> move <x> <y> | drag <x1> <y1> <x2> <y2>
 *   node scripts/fresh-player.mjs <dir> scroll <x> <y> <pixels> | key <key>
 *   node scripts/fresh-player.mjs <dir> wait <seconds> | look | reload | stop
 *
 * Each command prints the path of a new screenshot. A click run or a wait also saves a strip of
 * frames, because a jump never shows in a still. The app's clock runs only during a command, so
 * a slow tester does not get free income, and times in the log are real playing times.
 *
 * `--plant` swaps text in what the server sends: [{ "url": "script.ts", "find": "a", "put": "b" }].
 * Use it to check that testers still catch faults we know about.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { chromium } from '@playwright/test';

const [first, ...rest] = process.argv.slice(2);

if (first === 'serve') await serve(rest);
else await send(first, rest);

function send(dir, command) {
  const { port } = JSON.parse(
    fs.readFileSync(path.join(dir, 'session.json'), 'utf8')
  );
  return new Promise((done, fail) => {
    const request = http.request(
      { host: '127.0.0.1', port, method: 'POST' },
      (response) => {
        response.pipe(process.stdout);
        response.on('end', () => {
          if (response.statusCode !== 200) process.exitCode = 1;
          done();
        });
      }
    );
    request.on('error', fail);
    request.end(JSON.stringify(command));
  });
}

async function serve([dir, url, ...flags]) {
  fs.mkdirSync(dir, { recursive: true });
  const isPhone = flags.includes('--phone');
  const viewport = isPhone
    ? { width: 390, height: 844 }
    : { width: 1440, height: 900 };
  const faults = flags.includes('--plant')
    ? JSON.parse(fs.readFileSync(flags[flags.indexOf('--plant') + 1], 'utf8'))
    : [];
  const browser = await chromium.launch({ args: ['--disable-audio-output'] });
  const page = await browser.newPage({ viewport, isMobile: isPhone, hasTouch: isPhone });
  // Code changes during a session must not reload the page under the tester.
  await page.routeWebSocket(/.*/, () => {});
  const planted = new Set();
  if (faults.length)
    await page.route(
      (address) => faults.some((fault) => address.pathname.endsWith(fault.url)),
      async (route) => {
        const response = await route.fetch();
        let body = await response.text();
        for (const fault of faults)
          if (body.includes(fault.find)) {
            planted.add(fault);
            body = body.replaceAll(fault.find, fault.put);
          }
        await route.fulfill({ response, body });
      }
    );
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => {
    errors.push(`A dialog asked: ${dialog.message()}`);
    dialog.accept();
  });
  // The badge that marks a local server is not part of the app.
  await page.addInitScript(`document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = '.labs-local-dev-badge{display:none}';
    document.head.append(style);
  });`);
  await page.clock.install();
  await page.goto(url);
  await page.clock.runFor(1000);
  await page.waitForLoadState('networkidle');
  await page.clock.pauseAt(Date.now() + 60_000);
  if (planted.size < faults.length) {
    await browser.close();
    throw new Error(
      'A planted fault never matched, so this run proves nothing.'
    );
  }

  let played = 0;
  let shots = 0;
  let film = [];
  const log = (line) =>
    fs.appendFileSync(
      path.join(dir, 'log.txt'),
      `${played.toFixed(1)}s ${line}\n`
    );
  const run = async (ms) => {
    await page.clock.runFor(ms);
    played += ms / 1000;
  };
  const frame = async () =>
    film.push(
      (await page.screenshot({ type: 'jpeg', quality: 60 })).toString('base64')
    );

  /** Up to 8 frames side by side, oldest first. */
  const saveStrip = async (name) => {
    const strip = await browser.newPage({
      viewport: { width: isPhone ? 1560 : 1920, height: 500 },
    });
    await strip.setContent(
      `<body style="margin:0;display:grid;gap:4px;grid-template-columns:repeat(${isPhone ? 8 : 4},1fr)">` +
        film
          .slice(-8)
          .map(
            (data) =>
              `<img style="width:100%" src="data:image/jpeg;base64,${data}">`
          )
          .join('')
    );
    const file = path.join(dir, `${name}-strip.png`);
    await strip.screenshot({ path: file, fullPage: true });
    await strip.close();
    return file;
  };

  const act = async ([command, ...args]) => {
    const n = args.map(Number);
    film = [];
    if (command === 'click') {
      const [x, y, times = 1, gap = 250] = n;
      const total = Math.min(times, 120);
      await page.mouse.move(x, y);
      for (let i = 0; i < total; i++) {
        await page.mouse.click(x, y);
        await run(gap);
        if (total > 1 && i % Math.ceil(total / 8) === 0) await frame();
      }
    } else if (command === 'move') await page.mouse.move(n[0], n[1]);
    else if (command === 'drag') {
      await page.mouse.move(n[0], n[1]);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) {
        await page.mouse.move(
          n[0] + ((n[2] - n[0]) * i) / 10,
          n[1] + ((n[3] - n[1]) * i) / 10
        );
        await run(30);
      }
      await page.mouse.up();
    } else if (command === 'scroll') {
      await page.mouse.move(n[0], n[1]);
      await page.mouse.wheel(0, n[2]);
    } else if (command === 'key') await page.keyboard.press(args[0]);
    else if (command === 'wait')
      for (let i = 0; i < 8; i++) {
        await run((Math.min(n[0], 60) * 1000) / 8);
        await frame();
      }
    else if (command === 'reload') await page.reload();
    else if (command !== 'look') throw new Error(`Unknown command: ${command}`);

    if (command !== 'look' && command !== 'wait') await run(300);
    // Fades and slides run on the real clock.
    await new Promise((done) => setTimeout(done, 350));
    const name = String(++shots).padStart(3, '0');
    const shot = path.join(dir, `${name}.png`);
    await page.screenshot({ path: shot });
    log(`${command} ${args.join(' ')} -> ${name}`);
    const lines = [`Played ${played.toFixed(0)} seconds.`, `Screen: ${shot}`];
    if (film.length > 1)
      lines.push(`Frames on the way there: ${await saveStrip(name)}`);
    if (errors.length) lines.push(`The page said: ${errors.splice(0).join()}`);
    return lines.join('\n');
  };

  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', async () => {
      try {
        const command = JSON.parse(body);
        if (command[0] === 'stop') {
          response.end('Stopped.\n');
          await browser.close();
          process.exit(0);
        }
        response.end(`${await act(command)}\n`);
      } catch (error) {
        response.statusCode = 500;
        response.end(`${error.message}\n`);
      }
    });
  });
  server.listen(0, '127.0.0.1', () => {
    fs.writeFileSync(
      path.join(dir, 'session.json'),
      JSON.stringify({ port: server.address().port })
    );
    process.stdout.write('Ready.\n');
  });
}
