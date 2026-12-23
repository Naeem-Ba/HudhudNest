// The old domain realestateworld.world is not renewed (owner decision 2026-12-23, docs/development/old-domain-retirement-2026-12.md).
// Nothing live may mention it: no redirect, allowed host, canonical, CORS/OAuth note or deploy config. History and this test are the only exceptions.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HISTORICAL = new Set([
  'docs/development/domain-migration-hudhudnest.md',
  'docs/development/old-domain-retirement-2026-12.md',
  'tools/lib/old-domain.test.mjs'
]);

test('no tracked file outside the historical records names the old domain', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const offenders = files
    .filter((file) => !HISTORICAL.has(file) && !/\.(png|jpe?g|webp|gif|ico|svg|woff2?|apk|aab|jar|zip|pdf|keystore|jks)$/i.test(file))
    .filter((file) => {
      try { return /realestateworld/i.test(readFileSync(join(root, file), 'utf8')); } catch { return false; }
    });
  assert.deepEqual(offenders, [], 'the old domain must not come back into live configuration, code or tests');
});

test('the canonical-host list of the social crawler function holds only hosts of the current deployment', () => {
  const text = readFileSync(join(root, 'netlify', 'edge-functions', 'lib', 'social-crawler.mjs'), 'utf8');
  const list = /PRODUCTION_ALIAS_HOSTNAMES = new Set\(\[([\s\S]*?)\]\)/.exec(text)?.[1] ?? '';
  const hosts = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(hosts, ['hudhudnest.com', 'hudhudnest.netlify.app', 'www.hudhudnest.com']);
});
