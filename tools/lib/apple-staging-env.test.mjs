import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
// Whole-line comments only: URLs contain "//", so a naive strip would damage them.
const code = (source) => source.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

test('environment.staging.ts has no Production web origin and no default Apple callback', () => {
  const staging = code(read('src/environments/environment.staging.ts'));
  assert.doesNotMatch(staging, /\/\/(?:www\.)?hudhudnest\.com(?![\w.-])/i, 'no Production origin');
  assert.doesNotMatch(staging, /auth\/apple\/callback/, 'no literal Apple callback: it comes from APPLE_REDIRECT_URI only');
  assert.match(staging, /resolveStagingAppleConfig\(/, 'Apple settings go through the validating resolver');
  assert.doesNotMatch(staging, /APPLE_REDIRECT_URI['"]\)\s*\|\|/, 'no `|| default` after reading APPLE_REDIRECT_URI');
});

test('environment.prod.ts keeps its own Apple callback default (Production behaviour is unchanged)', () => {
  assert.match(read('src/environments/environment.prod.ts'), /readProcessEnv\('APPLE_REDIRECT_URI'\) \|\| 'https:\/\/hudhudnest\.com\/auth\/apple\/callback'/);
});
