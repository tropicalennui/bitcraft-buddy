import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

// Only Svelte knows what "$state" means, and here a plain list does the same.
Object.assign(globalThis, { $state: (x: unknown) => x });
const { aloud, said, say } = await import('./say.svelte.ts');
const settle = async () => { for (let i = 0; i < 9; i++) await Promise.resolve(); };
const heard = () => said.splice(0).map((s) => s.text);

test('each message is there for a moment, then goes, even the same one twice', (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  say('Test Axe added');
  mock.timers.tick(3000);
  say('Test Axe added');
  assert.equal(said.length, 2);
  mock.timers.tick(2000);
  assert.equal(said.length, 1);
  mock.timers.tick(3000);
  assert.equal(said.length, 0);
});

test('a message is read when it appears, and again only when its words change', async (t) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => mock.timers.reset());
  const message = { textContent: ' Fetching. ' }, on = aloud(message as HTMLElement, false);
  assert.deepEqual(heard(), ['Fetching.']);
  on!.update!(false);
  await settle();
  assert.deepEqual(heard(), []);
  on!.update!(true);
  // Svelte changes the words after it says something is different.
  message.textContent = "Can't reach this";
  await settle();
  assert.deepEqual(heard(), ["Can't reach this"]);
});
