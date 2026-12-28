import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
};
/** The page carries its own content policy, so any web host will do. A page can't set these for itself. */
const HEADERS = {
  'content-security-policy': "frame-ancestors 'none'", 'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', 'cache-control': 'no-cache',
};

/** Marks the page as the development copy. A real web host hands it out unmarked. */
export const createFiles = (files: string) => createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  const path = pathname === '/' ? '/index.html' : pathname;
  const body = req.method === 'GET' && /^\/(index\.html|assets\/[\w-]+(\.[\w-]+)*)$/.test(path) ? await readFile(join(files, path)).catch(() => null) : null;
  if (!body) { res.writeHead(404, HEADERS).end(); return; }
  res.writeHead(200, { ...HEADERS, 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' })
    .end(path === '/index.html' ? body.toString().replace('<html ', '<html data-dev ') : body);
});
