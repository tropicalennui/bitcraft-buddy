// Checks every installed package's version and fingerprint against npm's registry signature.
// Used instead of "npm audit signatures", which needs a site that is not on the network allowlist.
import { readFile } from 'node:fs/promises';
import { createPublicKey, verify } from 'node:crypto';

const registry = 'https://registry.npmjs.org/';
const getJson = async (path) => {
  const res = await fetch(registry + path, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
};

const { packages } = JSON.parse(await readFile('node_modules/.package-lock.json', 'utf8'));
const { keys } = await getJson('-/npm/v1/keys');
const failures = [];
const entries = Object.entries(packages);

await Promise.all(entries.map(async ([path, { version, integrity }]) => {
  const name = path.split('node_modules/').pop();
  const { versions, time } = await getJson(name.replaceAll('/', '%2f'));
  const { dist } = versions[version];
  // Sign over the fingerprint from our lock file, not the one the registry just returned.
  const message = Buffer.from(`${name}@${version}:${integrity}`);
  const ok = (dist.signatures ?? []).some(({ keyid, sig }) => {
    // A retired key still counts for packages published before it was retired.
    const key = keys.find((k) => k.keyid === keyid && (!k.expires || time[version] < k.expires));
    return key && verify('sha256', message,
      createPublicKey({ key: Buffer.from(key.key, 'base64'), format: 'der', type: 'spki' }), Buffer.from(sig, 'base64'));
  });
  if (!ok) failures.push(`${name}@${version}`);
}));

console.log(`${entries.length - failures.length} of ${entries.length} signatures are valid`);
if (failures.length) {
  console.error('Not verified:', failures.join(', '));
  process.exit(1);
}
