#!/usr/bin/env node
// Called by .githooks/pre-commit. When the commit changes the app code or the database schema, increments the
// patch number of the version (package.json and package-lock.json) and adds both files to the commit.
// Major and minor are manual: change them with `npm run version:minor` / `npm run version:major` (or by editing
// package.json); a commit whose staged version already differs from HEAD is left untouched.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const VERSIONED_PATHS = [/^src\//, /^supabase\//, /^public\//, /^index\.html$/, /^vite\.config\.ts$/, /^tsconfig[^/]*\.json$/];

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const versionIn = text => JSON.parse(text).version;

const staged = git('diff', '--cached', '--name-only', '--diff-filter=ACMRD').split('\n').filter(Boolean);
if (!staged.some(file => VERSIONED_PATHS.some(pattern => pattern.test(file)))) process.exit(0);

let headVersion = null;
try { headVersion = versionIn(git('show', 'HEAD:package.json')); } catch { /* First commit: nothing to compare. */ }
const stagedVersion = versionIn(git('show', ':package.json'));
if (headVersion !== null && stagedVersion !== headVersion) process.exit(0); // Version changed by hand in this commit.

const unstaged = git('diff', '--name-only', '--', 'package.json', 'package-lock.json').split('\n').filter(Boolean);
if (unstaged.length) {
  console.error(`bump-version: ${unstaged.join(', ')} has unstaged changes. Stage or discard them, then commit again.`);
  process.exit(1);
}

const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(stagedVersion);
if (!match) {
  console.error(`bump-version: unsupported version "${stagedVersion}" in package.json (expected MAJOR.MINOR.PATCH).`);
  process.exit(1);
}
const next = `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;

// Replaces only the root version fields, keeping the files' formatting.
const pkg = readFileSync('package.json', 'utf8');
writeFileSync('package.json', pkg.replace(/^(  "version": )"[^"]*"/m, `$1"${next}"`));
const lock = readFileSync('package-lock.json', 'utf8');
writeFileSync('package-lock.json', lock
  .replace(/^(  "version": )"[^"]*"/m, `$1"${next}"`)
  .replace(/^(    "": \{\n(?: {6}.*\n)*? {6}"version": )"[^"]*"/m, `$1"${next}"`));
if (versionIn(readFileSync('package.json', 'utf8')) !== next) {
  console.error('bump-version: could not update package.json.');
  process.exit(1);
}

git('add', 'package.json', 'package-lock.json');
console.log(`bump-version: ${stagedVersion} → ${next}`);
