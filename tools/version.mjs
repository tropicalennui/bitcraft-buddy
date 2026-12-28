// Checks that package.json has the right next version for a change, following https://semver.org.
// The kind of change comes from the label at the start of the pull request's title.
//
// Before 1.0.0:  feat: or fix:  0.1.0 -> 0.1.1      milestone:  0.1.2 -> 0.2.0      release:  0.4.6 -> 1.0.0
// From 1.0.0:    fix:  1.2.3 -> 1.2.4    feat: or milestone:  1.2.3 -> 1.3.0    any of them with "!":  1.2.3 -> 2.0.0
// Always:        docs:, ci:, test: and chore: don't affect the app, so the version stays the same.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const APP = ['milestone', 'feat', 'fix'];
// Used once, when everything planned is built.
const FIRST_FULL = 'release';
const OTHER = ['docs', 'ci', 'test', 'chore'];
const LABEL = new RegExp(`^(${[...APP, FIRST_FULL, ...OTHER].join('|')})(!?): \\S`);

/** A merge keeps the pull request's title on its second line. A squash puts it first, with the number after it. */
export const titleOf = ({ subject, body }) => (/^Merge pull request #\d+ /.test(subject) ? body.trim().split('\n')[0] : subject.replace(/ \(#\d+\)$/, ''));

/** The version a change should have. `before` is undefined until the first version. */
export function nextVersion(before, title) {
  const [, kind, mark] = LABEL.exec(title) ?? [];
  if (!kind || (mark && !APP.includes(kind))) throw new Error(`Start the pull request title with one of these, then a colon and a space: ${[...APP, FIRST_FULL, ...OTHER].join(', ')}`);
  if (OTHER.includes(kind)) return before;
  const [major, minor, patch] = (before ?? '0.0.0').split('.').map(Number);
  if (kind === FIRST_FULL) {
    if (major > 0) throw new Error('release: is only for 1.0.0');
    return '1.0.0';
  }
  if (mark && major > 0) return `${major + 1}.0.0`;
  if (kind === 'milestone' || (major > 0 && kind === 'feat')) return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

/** Returns the new version, or null when this change isn't a release. Throws when the number is wrong. */
export function checkVersion({ before, now, locked, title }) {
  const right = nextVersion(before, title);
  if (now !== right) throw new Error(`The version in package.json should be ${right ?? 'left out'}, not ${now ?? 'missing'}`);
  if (locked !== now) throw new Error('package-lock.json has a different version from package.json');
  return now === before ? null : now;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  // The first parent is main as it was, both for a pull request's trial merge and for a real one.
  const isFirst = git('rev-list', '--parents', '-n1', 'HEAD').trim().split(' ').length === 1;
  const [subject, body] = git('log', '-1', '--format=%s%x1f%b').split('\x1f');
  try {
    // The very first commit has nothing to compare with, so its version is released as it is.
    const release = isFirst ? JSON.parse(readFileSync('package.json', 'utf8')).version : checkVersion({
      before: JSON.parse(git('show', 'HEAD^1:package.json')).version,
      now: JSON.parse(readFileSync('package.json', 'utf8')).version,
      locked: JSON.parse(readFileSync('package-lock.json', 'utf8')).version,
      title: process.env.TITLE ?? titleOf({ subject, body }),
    });
    console.log(release ? `New version: ${release}` : 'No new version');
    if (release && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${release}\n`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
