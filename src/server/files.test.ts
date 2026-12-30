import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { Agent, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFiles } from './files.ts';

// Its own agent, so the dev container's proxy settings don't apply.
const direct = new Agent();

test('only the built files can be read', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'files-')), dist = join(root, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(root, 'secret.js'), 'secret');
  writeFileSync(join(dist, 'index.html'), '<html lang="en">');
  writeFileSync(join(dist, 'assets/index-a_b.js'), 'code');
  const server = createFiles(dist).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); rmSync(root, { recursive: true }); });
  // Not `fetch`, which tidies up addresses before sending them.
  const get = (path: string, method = 'GET') => new Promise<{ status?: number; type?: string; body: string }>((done, fail) => {
    request({ agent: direct, host: '127.0.0.1', port: (server.address() as AddressInfo).port, path, method }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; }).on('end', () => done({ status: res.statusCode, type: res.headers['content-type'], body }));
    }).on('error', fail).end();
  });
  assert.equal((await get('/')).body, '<html data-dev lang="en">');
  assert.deepEqual(await get('/assets/index-a_b.js'), { status: 200, type: 'text/javascript; charset=utf-8', body: 'code' });
  for (const path of ['/../secret.js', '/assets/../../secret.js', '/assets/%2e%2e/%2e%2e/secret.js', '/secret.js']) {
    assert.equal((await get(path)).status, 404, path);
  }
  assert.equal((await get('/', 'POST')).status, 404);
  assert.equal((await get('//')).status, 404, "an address that can't be read");
  assert.equal((await get('/')).status, 200, 'still running');
});

test('a request that goes wrong never stops the server', async (t) => {
  // Not a folder at all, so every request fails.
  const server = createFiles(undefined as unknown as string).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const ask = () => new Promise((done, fail) => {
    request({ agent: direct, host: '127.0.0.1', port: (server.address() as AddressInfo).port, path: '/' }, done).on('error', fail).end();
  });
  await assert.rejects(ask(), { code: 'ECONNRESET' });
  await assert.rejects(ask(), { code: 'ECONNRESET' }, 'still running');
});
