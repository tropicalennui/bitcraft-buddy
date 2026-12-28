import test from 'node:test';
import assert from 'node:assert/strict';
import { checkVersion, nextVersion, titleOf } from './version.mjs';

test('the whole way from the first milestone to 1.0.0', () => {
  const steps = [
    ['milestone: Finish Milestone 1', '0.1.0'], ['feat: To Do list', '0.1.1'], ['docs: Setup', '0.1.1'], ['fix: Honey', '0.1.2'],
    ['milestone: Finish Milestone 2', '0.2.0'], ['ci: Checks', '0.2.0'], ['feat!: Tasks', '0.2.1'], ['release: Everything is built', '1.0.0'],
  ];
  let version;
  for (const [title, right] of steps) assert.equal(version = nextVersion(version, title), right, title);
});

test('from 1.0.0, the usual rules apply', () => {
  assert.equal(nextVersion('1.2.3', 'fix: a'), '1.2.4');
  assert.equal(nextVersion('1.2.9', 'feat: a'), '1.3.0');
  assert.equal(nextVersion('1.9.3', 'fix!: a'), '2.0.0');
  assert.equal(nextVersion('1.2.3', 'chore: a'), '1.2.3');
  assert.throws(() => nextVersion('1.2.3', 'release: a'), /only for 1\.0\.0/);
});

test('titles need a label', () => {
  for (const bad of ['Fix a', 'fix:a', 'fix: ', 'Fix: a', 'docs!: a', 'release!: a', 'fixes: a', '']) assert.throws(() => nextVersion('0.1.0', bad), /Start the pull request title/, bad);
});

test('a wrong, forgotten or mismatched number is refused', () => {
  const check = (now, title, locked = now) => checkVersion({ before: '0.1.1', now, locked, title });
  assert.equal(check('0.1.2', 'fix: a'), '0.1.2');
  assert.equal(check('0.1.1', 'docs: a'), null);
  assert.throws(() => check('0.1.1', 'fix: a'), /should be 0\.1\.2/);
  assert.throws(() => check('0.2.0', 'feat: a'), /should be 0\.1\.2/);
  assert.throws(() => check('0.1.2', 'docs: a'), /should be 0\.1\.1/);
  assert.throws(() => check(undefined, 'fix: a'), /missing/);
  assert.throws(() => check('0.1.2', 'fix: a', '0.1.1'), /package-lock/);
});

test('finds the title however it was merged', () => {
  assert.equal(titleOf({ subject: 'Merge pull request #7 from someone/fix', body: 'fix: Honey\n\nMore' }), 'fix: Honey');
  assert.equal(titleOf({ subject: 'fix: Honey (#7)', body: '' }), 'fix: Honey');
});
