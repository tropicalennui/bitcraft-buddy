import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

/** Ways to turn text into part of the page, or into code. Names from the game or other players must never go through one. */
const RAW = /@html\b|\b(?:inner|outer)HTML\b|\binsertAdjacentHTML\b|\bcreateContextualFragment\b|\bsetHTMLUnsafe\b|\bDOMParser\b|\bdocument\.write|\bsrcdoc\b|\beval\s*\(|\bnew\s+Function\b|javascript:/gi;
const rawIn = (text: string) => text.match(RAW) ?? [];

// CodeQL can't read Svelte files, so this looks for the biggest risk in them.
test("screens never put raw HTML on the page, except the app's own icons", () => {
  const ui = new URL('./', import.meta.url);
  const files = readdirSync(ui, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(svelte|ts|html)$/.test(f) && !f.endsWith('.test.ts'));
  assert.ok(files.includes('App.svelte') && files.includes('index.html'), 'the screens were found');
  const read = (file: string) => {
    const text = readFileSync(new URL(file, ui), 'utf8');
    // Only the fixed pictures in Icon.svelte, and only this once.
    return file === 'Icon.svelte' ? text.replace('{@html pictures[name]}', '') : text;
  };
  assert.deepEqual(files.flatMap((file) => rawIn(read(file)).map((found) => `${file}: ${found}`)), []);
});

test('raw HTML is noticed however it is written', () => {
  for (const bad of ['{@html name}', '{ @html name }', 'box.innerHTML = name', 'box.outerHTML=name', "box.insertAdjacentHTML('beforeend', name)", 'document.write(name)', '<iframe srcdoc={name}>', 'eval(name)', 'new Function(name)', '<a href="javascript:go()">']) {
    assert.equal(rawIn(bad).length, 1, bad);
  }
  assert.deepEqual(rawIn('<b>{name}</b> {@render row()} evaluate(name)'), []);
});
