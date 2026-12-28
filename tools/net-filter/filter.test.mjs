import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, createServer } from 'node:net';
import { once } from 'node:events';
import { allowedTarget, createDoor, createFilter, isPublicAddress, parseRules } from './filter.mjs';

const rules = parseRules('registry.npmjs.org:443, relay.example:3000-3025');

test('only exact hosts and ports are allowed', () => {
  assert.deepEqual(allowedTarget('registry.npmjs.org:443', rules), { host: 'registry.npmjs.org', port: 443 });
  assert.ok(allowedTarget('REGISTRY.npmjs.org:443', rules));
  assert.ok(allowedTarget('relay.example:3025', rules));
  for (const bad of ['registry.npmjs.org:80', 'relay.example:3026', 'evil-registry.npmjs.org:443',
    'registry.npmjs.org.evil.com:443', 'registry.npmjs.org.:443', '192.168.0.1:443', '[::1]:443',
    'user@registry.npmjs.org:443', 'registry.npmjs.org', '', undefined]) {
    assert.equal(allowedTarget(bad, rules), null, String(bad));
  }
});

test('local addresses are not public', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.0.1', '169.254.1.1', '100.64.0.1',
    '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::ffff:192.168.0.1', 'nonsense']) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  assert.equal(isPublicAddress('104.16.0.1'), true);
});

test('bad rules stop the filter from starting', () => {
  assert.throws(() => parseRules('*:443'));
  assert.throws(() => parseRules('host'));
});

async function request(filter, authority) {
  filter.listen(0, '127.0.0.1');
  await once(filter, 'listening');
  const s = connect(filter.address().port, '127.0.0.1');
  s.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\nping`);
  let out = '';
  s.on('data', (d) => { out += d; if (out.includes('pong')) s.end(); });
  await once(s, 'close');
  filter.close();
  return out;
}

test('refuses an allowed name that resolves to a local address', async () => {
  const out = await request(createFilter({ rules, log() {}, resolve: async () => ({ address: '192.168.0.1' }),
    dial: () => assert.fail('must not connect') }), 'registry.npmjs.org:443');
  assert.match(out, /^HTTP\/1.1 403/);
});

test('carries data both ways to the address that was checked', async () => {
  const echo = createServer((c) => c.on('data', (d) => c.write(String(d) === 'ping' ? 'pong' : '?')));
  echo.listen(0, '127.0.0.1');
  await once(echo, 'listening');
  let dialled;
  const out = await request(createFilter({ rules, log() {}, resolve: async () => ({ address: '104.16.0.1' }),
    dial: (o) => { dialled = o; return connect(echo.address().port, '127.0.0.1'); } }), 'registry.npmjs.org:443');
  echo.close();
  assert.deepEqual(dialled, { host: '104.16.0.1', port: 443 });
  assert.match(out, /200 Connection Established[\s\S]*pong/);
});

test('the door only leads to the app, and survives it being down', async () => {
  const app = createServer((c) => c.on('data', () => c.end('hello')));
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const { port } = app.address();
  const visit = async () => {
    const door = createDoor({ host: '127.0.0.1', port });
    door.listen(0, '127.0.0.1');
    await once(door, 'listening');
    const s = connect(door.address().port, '127.0.0.1');
    s.write('hi');
    let out = '';
    s.on('data', (d) => { out += d; });
    s.on('error', () => {});
    await once(s, 'close');
    door.close();
    return out;
  };
  assert.equal(await visit(), 'hello');
  app.close();
  assert.equal(await visit(), '');
});
