import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { every } from './every.ts';

const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

test('keeps going when showing the answer goes wrong, until it is stopped', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const warn = mock.method(console, 'warn', () => {});
  t.after(() => { mock.timers.reset(); mock.restoreAll(); });
  let asked = 0;
  const stop = every(() => Promise.resolve(++asked), () => { throw new Error('made-up failure'); }, 1000);
  await settle();
  assert.equal(asked, 1);
  assert.equal(warn.mock.callCount(), 1, 'it says so');
  mock.timers.tick(1000);
  await settle();
  assert.equal(asked, 2);
  stop();
  mock.timers.tick(10_000);
  await settle();
  assert.equal(asked, 2);
});

test('waits longer after a failed load', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  let asked = 0;
  const seen: unknown[] = [];
  const stop = every(() => { asked++; return Promise.reject(new Error('down')); }, (fresh) => { seen.push(fresh); }, 1000);
  await settle();
  mock.timers.tick(3999);
  await settle();
  assert.equal(asked, 1);
  mock.timers.tick(1);
  await settle();
  assert.equal(asked, 2);
  assert.deepEqual(seen, [null, null]);
  stop();
});
