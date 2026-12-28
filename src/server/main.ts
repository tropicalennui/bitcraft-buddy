// Hands out the built page for development, and nothing else. Everything the app does happens in the browser.
import { join } from 'node:path';
import { createFiles } from './files.ts';

const port = Number(process.env.PORT ?? 8420);
// Inside a container this has to be 0.0.0.0. The container's own port is only opened to this computer.
const host = process.env.HOST ?? '127.0.0.1';

createFiles(join(import.meta.dirname, '../../dist'))
  .listen(port, host, () => console.log(`Bitcraft Buddy is at http://localhost:${port}`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => process.exit(0));
