// SSH ProxyCommand: joins ssh's input and output to a CONNECT tunnel through the network filter.
import { request } from 'node:http';
const proxy = new URL(process.env.HTTPS_PROXY);
const req = request({ host: proxy.hostname, port: proxy.port, method: 'CONNECT', path: `${process.argv[2]}:${process.argv[3]}` });
const fail = (why) => { console.error(`ssh-connect: ${why}`); process.exit(1); };
req.on('connect', (res, socket, head) => {
  if (res.statusCode !== 200) fail(`refused (${res.statusCode})`);
  if (head.length) process.stdout.write(head);
  process.stdin.pipe(socket).pipe(process.stdout);
  socket.on('error', (e) => fail(e.message)).on('close', () => process.exit(0));
});
req.on('error', (e) => fail(e.message)).end();
