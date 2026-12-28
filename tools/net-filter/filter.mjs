// Allowlist proxy. The containers have no other route out, so anything not listed here is unreachable.
// Only supports CONNECT, which carries HTTPS, WebSockets and (through tools/ssh-connect.mjs) SSH.
import { createServer } from 'node:http';
import { connect, createServer as createTcpServer, BlockList, isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

const privateRanges = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
]) privateRanges.addSubnet(net, bits, 'ipv4');

/** Public IPv4 only. IPv6 is refused outright: it is not needed and has many ways to spell a local address. */
export const isPublicAddress = (ip) => isIP(ip) === 4 && !privateRanges.check(ip, 'ipv4');

/** "host:443,host:3000-3025" -> [{ host, from, to }] */
export function parseRules(text) {
  return text.split(',').map((s) => s.trim()).filter(Boolean).map((rule) => {
    const m = /^([a-z0-9.-]+):(\d+)(?:-(\d+))?$/.exec(rule);
    if (!m) throw new Error(`Bad rule: ${rule}`);
    return { host: m[1], from: Number(m[2]), to: Number(m[3] ?? m[2]) };
  });
}

/** "host:port" -> { host, port } if a rule matches exactly, otherwise null. */
export function allowedTarget(authority, rules) {
  const m = /^([a-z0-9.-]+):(\d{1,5})$/.exec(String(authority).toLowerCase());
  if (!m) return null;
  const [host, port] = [m[1], Number(m[2])];
  return rules.some((r) => r.host === host && port >= r.from && port <= r.to) ? { host, port } : null;
}

export function createFilter({ rules, resolve = lookup, dial = connect, log = console.log }) {
  const server = createServer((_req, res) => res.writeHead(403).end('Only CONNECT to allowed hosts\n'));
  server.on('connect', async (req, client, head) => {
    client.on('error', () => client.destroy());
    const refuse = (code, why) => {
      log(`BLOCKED ${JSON.stringify(req.url).slice(0, 120)} ${why}`);
      if (!client.destroyed) client.end(`HTTP/1.1 ${code}\r\nConnection: close\r\n\r\n`);
    };
    const target = allowedTarget(req.url, rules);
    if (!target) return refuse('403 Forbidden', 'not on the allowlist');
    let address;
    try {
      ({ address } = await resolve(target.host, { family: 4 }));
    } catch {
      return refuse('502 Bad Gateway', 'name lookup failed');
    }
    // Connect to the address that was checked, so a second lookup can't swap in a local one.
    if (!isPublicAddress(address)) return refuse('403 Forbidden', 'resolves to a local address');
    if (client.destroyed) return;
    const upstream = dial({ host: address, port: target.port });
    let open = false;
    upstream.setTimeout(15_000, () => upstream.destroy(new Error('timed out')));
    upstream.on('connect', () => {
      open = true;
      upstream.setTimeout(0);
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      client.pipe(upstream).pipe(client);
    });
    upstream.on('error', () => (open ? client.destroy() : refuse('502 Bad Gateway', 'could not connect')));
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.end());
  });
  return server;
}

/** The one way in: passes connections from the desktop to the app, and nowhere else. */
export function createDoor({ host, port, dial = connect }) {
  return createTcpServer((client) => {
    const app = dial({ host, port });
    client.on('error', () => app.destroy());
    app.on('error', () => client.destroy());
    client.on('close', () => app.destroy());
    app.on('close', () => client.destroy());
    client.pipe(app).pipe(client);
  });
}

if (import.meta.main) {
  const rules = parseRules(process.env.ALLOW ?? '');
  if (!rules.length) throw new Error('ALLOW is empty');
  createFilter({ rules }).listen(3128, '0.0.0.0', () => console.log(`Allowing ${process.env.ALLOW}`));
  // "host:port" of the app. scripts/dev.sh opens this port on the desktop's own address only.
  const door = /^([\d.]+):(\d+)$/.exec(process.env.APP ?? '');
  if (door) createDoor({ host: door[1], port: Number(door[2]) }).listen(Number(door[2]), '0.0.0.0', () => console.log(`App door to ${door[0]}`));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => process.exit(0));
}
