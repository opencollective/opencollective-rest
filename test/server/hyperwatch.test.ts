import http from 'http';

import express from 'express';
import type { AddressInfo } from 'net';

process.env.HYPERWATCH_ENABLED = 'true';
process.env.HYPERWATCH_SECRET = 's3cret';

// Status of the answer to a WebSocket handshake with the right credentials: 101 when it's accepted
const handshake = (server: http.Server, headers: Record<string, string> = {}): Promise<number | undefined> =>
  new Promise((resolve, reject) => {
    const req = http.get({
      host: '127.0.0.1',
      port: (server.address() as AddressInfo).port,
      path: '/_hyperwatch/logs/raw',
      auth: 'opencollective:s3cret',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        ...headers,
      },
    });
    req.on('error', reject);
    req.on('response', (res) => resolve(res.resume().statusCode));
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      resolve(res.statusCode);
    });
  });

describe('hyperwatch', () => {
  let server: http.Server;

  beforeAll(async () => {
    const { load } = await import('../../src/server/lib/hyperwatch');
    const app = express();
    server = http.createServer(app);
    load(app, server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });

  afterAll(() => {
    server.close();
  });

  test('only accepts WebSockets from non-browser clients', async () => {
    expect(await handshake(server)).toBe(101);
    expect(await handshake(server, { Origin: 'https://example.org' })).toBe(403);
    expect(await handshake(server, { Origin: 'null' })).toBe(403);
  });
});
