import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Snapshot } from '../shared/model.ts';
import { createPoller, EVERY_MS, RETRY_MS, SOONEST_MS } from './poller.ts';

const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const set = (id: string) => ({ player: { id }, places: [], at: 0 }) as unknown as Snapshot;

test('polls only while a screen is open, at a steady pace', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.after(() => mock.timers.reset());
  let calls = 0;
  const p = createPoller(async (id) => { calls++; return set(id); }, () => {});
  const pass = async (ms: number) => { mock.timers.tick(ms); await settle(); };
  p.follow('1');
  await pass(EVERY_MS * 3);
  assert.equal(calls, 0, 'no screen, no requests');
  const close = p.watch();
  await pass(0);
  assert.equal(calls, 1);
  close();
  const again = p.watch();
  await pass(EVERY_MS - 1);
  assert.equal(calls, 1, 'reloading the page must not cause extra requests');
  await pass(1);
  assert.equal(calls, 2);
  again();
  await pass(EVERY_MS * 5);
  assert.equal(calls, 2);
});

test('slows down after failures and recovers', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  mock.method(console, 'warn', () => {});
  t.after(() => { mock.timers.reset(); mock.restoreAll(); });
  let calls = 0, broken = true;
  const seen: boolean[] = [];
  const p = createPoller(async (id) => { calls++; if (broken) throw new Error('down'); return set(id); }, (s) => seen.push(!!s));
  const pass = async (ms: number) => { mock.timers.tick(ms); await settle(); };
  p.follow('1');
  p.watch();
  await pass(0);
  await pass(RETRY_MS - 1);
  assert.equal(calls, 1, 'the relay gets a rest first');
  await pass(1);
  assert.equal(calls, 2);
  await pass(RETRY_MS);
  assert.equal(calls, 2, 'the second wait is longer');
  broken = false;
  await pass(RETRY_MS);
  await pass(EVERY_MS);
  assert.equal(calls, 4);
  assert.deepEqual(seen, [false, false, true, true]);
});

test('a late answer for the previous player is thrown away', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.after(() => mock.timers.reset());
  const waiting: ((s: Snapshot) => void)[] = [];
  const seen: string[] = [];
  const p = createPoller(() => new Promise((r) => waiting.push(r)), (s) => seen.push(s!.player.id));
  p.watch();
  p.follow('1');
  mock.timers.tick(0);
  p.follow('2');
  mock.timers.tick(0);
  waiting[1](set('2'));
  waiting[0](set('1'));
  await settle();
  assert.deepEqual(seen, ['2']);
});

test('a change brings the next refresh forward, but never too close to the last', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  t.after(() => mock.timers.reset());
  let calls = 0;
  const p = createPoller(async (id) => { calls++; return set(id); }, () => {});
  const pass = async (ms: number) => { mock.timers.tick(ms); await settle(); };
  p.follow('1');
  p.watch();
  await pass(0);
  p.soon();
  await pass(SOONEST_MS - 1);
  assert.equal(calls, 1);
  await pass(1);
  assert.equal(calls, 2);
});

test('keeps refreshing when showing the result goes wrong', async (t) => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const warn = mock.method(console, 'warn', () => {});
  t.after(() => { mock.timers.reset(); mock.restoreAll(); });
  let calls = 0;
  const p = createPoller((id) => { calls++; return Promise.resolve(set(id)); }, () => { throw new Error('made-up failure'); });
  const pass = async (ms: number) => { mock.timers.tick(ms); await settle(); };
  p.follow('1');
  p.watch();
  await pass(0);
  assert.equal(calls, 1);
  assert.equal(warn.mock.callCount(), 1, 'it says so');
  await pass(EVERY_MS - 1);
  assert.equal(calls, 1, 'at the usual pace');
  await pass(1);
  assert.equal(calls, 2);
});
