import test from 'node:test';
import assert from 'node:assert/strict';
import { createTabs, SETTLE_MS, type Page } from './tabs.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('one tab leads, the one you look at takes over', async () => {
  let id = 0;
  const name = `test-${process.pid}`, leading = new Set<number>(), channels: BroadcastChannel[] = [];
  function open(seen: boolean) {
    const me = id++;
    let look = () => {};
    const page: Page = { visible: () => seen, onVisible: (tell) => { look = tell; }, onSaved: () => {} };
    const channel = new BroadcastChannel(name);
    channels.push(channel);
    createTabs(name, page, navigator.locks, channel).lead(() => {
      leading.add(me);
      return () => { leading.delete(me); };
    });
    return { me, show: () => { seen = true; look(); }, hide: () => { seen = false; } };
  }
  const first = open(true), second = open(false);
  await wait(SETTLE_MS + 200);
  assert.deepEqual([...leading], [first.me], 'opening a tab in the background changes nothing');
  first.hide();
  second.show();
  await wait(SETTLE_MS + 200);
  assert.deepEqual([...leading], [second.me]);
  second.hide();
  first.show();
  await wait(SETTLE_MS + 200);
  assert.deepEqual([...leading], [first.me], 'it can go back again');
  for (const c of channels) c.close();
});

test('something saved by another tab counts as a change', (t) => {
  let saved = () => {};
  const heard: string[] = [], channel = new BroadcastChannel(`test-saved-${process.pid}`);
  t.after(() => channel.close());
  createTabs('unused', { visible: () => true, onVisible: () => {}, onSaved: (tell) => { saved = tell; } }, navigator.locks, channel).listen((m) => heard.push(m.kind));
  saved();
  assert.deepEqual(heard, ['changed']);
});
