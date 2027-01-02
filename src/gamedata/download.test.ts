import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createKept } from './download.ts';
import type { Shelf } from './shelf.ts';

function shelf(broken = false) {
  const kept = new Map<string, string>();
  let last: Promise<unknown> = Promise.resolve();
  const s: Shelf = {
    read: async (name) => { if (broken) throw new Error('no storage'); return kept.get(name) ?? null; },
    write: async (name, text) => { if (broken) throw new Error('no storage'); kept.set(name, text); },
    alone: (_, work) => { const mine = last.then(work); last = mine.catch(() => {}); return mine; },
  };
  return { s, kept };
}

test('tabs opened together download once, and later visits not at all', async () => {
  const { s, kept } = shelf();
  let asked = 0;
  const get = (async () => { asked++; return new Response('[{"id":1}]'); }) as typeof fetch;
  const open = () => createKept(s, 'things-1', async (download) => (await download('thing_desc')).length, get);
  assert.deepEqual(await Promise.all([open()(), open()(), open()()]), [1, 1, 1]);
  await open()();
  assert.equal(asked, 1);
  kept.set([...kept.keys()][0], '{oops');
  await open()();
  assert.equal(asked, 2, 'a damaged copy is fetched again');
});

test('a failed download is tried again after a while, and storage that refuses is not a failure', async (t) => {
  mock.method(console, 'warn', () => {});
  t.after(() => mock.restoreAll());
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  let status = 500;
  const load = createKept(shelf(true).s, 'things-1', async (download) => (await download('thing_desc')).length, (async () => new Response('[{"id":1}]', { status })));
  await assert.rejects(load(), /500/);
  status = 200;
  await assert.rejects(load(), /500/, 'not straight away');
  t.mock.timers.tick(30_000);
  assert.equal(await load(), 1);
});
