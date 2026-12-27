import { Socket } from 'node:net';
import { afterEach } from 'vitest';

/**
 * Unit tests must not reach the internet. One that does fails whenever that host does, and blocks
 * every pull request (docs/ci-failures/unit-test-downloaded-a-font.json).
 *
 * Every client (`fetch`, jsdom's XHR, `node:https`) ends in `Socket.connect`, so this sees them all.
 * A stubbed `fetch` never gets here.
 */
const LOCAL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  '0.0.0.0',
]);

type ConnectOptions = { host?: string; port?: number | string; path?: string };

/** The outside host a `Socket.connect` call is for, or null when it stays on this machine. */
export function outsideHostOf(args: unknown[]): string | null {
  // `net.connect` hands `Socket.connect` its arguments already packed: [[options, callback]].
  const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
  const options: ConnectOptions =
    typeof first === 'object' && first !== null
      ? (first as ConnectOptions)
      : {
          port: first as number,
          host: typeof args[1] === 'string' ? args[1] : undefined,
        };
  // No host means localhost; a path (or a string that is not a port) is a local pipe.
  if (options.path || !options.host) return null;
  return LOCAL_HOSTS.has(options.host) ? null : options.host;
}

type Guard = { connect: typeof Socket.prototype.connect; reached: string[] };

/*
 * Files that share a worker run this setup again on the same `Socket`. Keep the real `connect` where
 * the next run can find it, or each file would wrap the last one's wrapper.
 */
const GUARD = Symbol.for('labs.blockOutsideNetwork');
const store = globalThis as typeof globalThis & { [GUARD]?: Guard };
const guard = (store[GUARD] ??= {
  connect: Socket.prototype.connect,
  reached: [],
});

/** The outside hosts tried since the last call. */
export function takeReachedHosts(): string[] {
  const hosts = [...new Set(guard.reached)];
  guard.reached = [];
  return hosts;
}

const originalConnect = guard.connect;
Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
  const host = outsideHostOf(args);
  if (host === null)
    return Reflect.apply(originalConnect, this, args) as Socket;
  guard.reached.push(host);
  process.nextTick(() =>
    this.destroy(new Error(`Unit tests cannot reach ${host}`))
  );
  return this;
} as typeof originalConnect;

// Code under test often swallows a failed request, so blocking alone would pass in silence. What setup
// tried in `beforeAll` or an import shows up here too, after the file's first test.
afterEach(() => {
  const hosts = takeReachedHosts();
  if (hosts.length === 0) return;
  throw new Error(
    `This unit test tried to reach ${hosts.join(', ')}. Stub the request, for example with vi.stubGlobal('fetch', ...).`
  );
});
