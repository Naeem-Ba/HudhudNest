// SEO audit 2026-12-15 (S-02): real 301s for two duplicate aliases and real 404s for four machine-readable files
// that do not exist, without touching assets, App Links or the SPA fallback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const rules = readFileSync(join(root, 'public', '_redirects'), 'utf8')
  .split(/\r?\n/)
  .map((line, index) => ({ line: line.trim(), index }))
  .filter(({ line }) => line && !line.startsWith('#'))
  .map(({ line, index }) => {
    const [from, to, status] = line.split(/\s+/);
    return { from, to, status, index };
  });
const catchAll = rules.findIndex(r => r.from === '/*' && r.to === '/index.html');

function rule(from) {
  const found = rules.find(r => r.from === from);
  assert.ok(found, `no rule for ${from}`);
  return found;
}

test('the SPA catch-all exists and is last', () => {
  assert.ok(catchAll >= 0);
  assert.equal(catchAll, rules.length - 1);
});

test('/agencies and /home are forced 301s above the catch-all', () => {
  for (const [from, to] of [['/agencies', '/offices'], ['/agencies/*', '/offices/:splat'], ['/home', '/']]) {
    const r = rule(from);
    assert.equal(r.to, to);
    assert.equal(r.status, '301!');
    assert.ok(rules.indexOf(r) < catchAll, `${from} must be above the catch-all`);
  }
});

test('non-existent machine files answer a forced real 404, above the catch-all', () => {
  for (const from of ['/llms.txt', '/llms-full.txt', '/ai.txt', '/feed.xml', '/sitemap_index.xml']) {
    const r = rule(from);
    assert.equal(r.to, '/404.html');
    assert.equal(r.status, '404!');
    assert.ok(rules.indexOf(r) < catchAll);
  }
});

test('the 404 target exists, is noindex and needs no script', () => {
  const file = join(root, 'public', '404.html');
  assert.ok(existsSync(file));
  const html = readFileSync(file, 'utf8');
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.doesNotMatch(html, /<script/i);
});

test('no blanket extension rule can shadow JS, CSS, images, fonts, i18n or the manifest', () => {
  for (const r of rules) {
    assert.doesNotMatch(r.from, /\*\.[a-z0-9]+$/i, `extension-wide rule ${r.from}`);
    if (r.status === '404!' || r.status === '404') {
      assert.doesNotMatch(r.from, /\*/, `wildcard 404 rule ${r.from}`);
    }
  }
});

test('the static files that must keep working are not redirected or 404ed', () => {
  const protectedPaths = ['/robots.txt', '/sitemap.xml', '/manifest.webmanifest', '/favicon.ico', '/.well-known/assetlinks.json', '/i18n/ar.json'];
  for (const path of protectedPaths) {
    assert.ok(!rules.some(r => r.from === path && r.status !== '200!' && r.status !== '200'), `${path} must not be redirected`);
  }
});
