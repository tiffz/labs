import { createServer, get } from 'node:http';
import type { AddressInfo } from 'node:net';
import { beforeAll, describe, expect, it } from 'vitest';
import { outsideHostOf, takeReachedHosts } from './blockOutsideNetwork';

describe('blockOutsideNetwork', () => {
  describe('before the first test', () => {
    beforeAll(() => fetch('https://example.net/').catch(() => undefined));

    it('still remembers what setup tried', () => {
      expect(takeReachedHosts()).toEqual(['example.net']);
    });
  });

  it('blocks fetch and node:http to an outside host, and remembers it', async () => {
    await expect(fetch('https://example.com/font.ttf')).rejects.toThrow(
      'fetch failed'
    );
    // Taking the list keeps this test green; any other test would fail in afterEach.
    expect(takeReachedHosts()).toEqual(['example.com']);

    const error = await new Promise<Error>((resolve) => {
      get('http://example.org/').on('error', resolve);
    });
    expect(error.message).toBe('Unit tests cannot reach example.org');
    expect(takeReachedHosts()).toEqual(['example.org']);
  });

  it('lets a request to this machine through', async () => {
    const server = createServer((_req, res) => res.end('ok'));
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/`);
    expect(await res.text()).toBe('ok');
    expect(takeReachedHosts()).toEqual([]);
    await new Promise((resolve) => server.close(resolve));
  });

  it('reads every way Socket.connect is called', () => {
    expect(outsideHostOf([[{ host: 'example.com', port: 443 }, null]])).toBe(
      'example.com'
    );
    expect(outsideHostOf([443, 'example.com'])).toBe('example.com');
    expect(outsideHostOf([{ port: 80 }])).toBeNull();
    expect(outsideHostOf(['/tmp/a.sock'])).toBeNull();
    expect(outsideHostOf([{ path: '/tmp/a.sock' }])).toBeNull();
  });
});
