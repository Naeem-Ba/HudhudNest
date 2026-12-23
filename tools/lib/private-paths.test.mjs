// Run with: node --test tools/lib/private-paths.test.mjs
//
// Drift guards for the SEO plumbing that has no compile-time link to the rest of the app:
//   - every guarded route in app.routes.ts is covered by PRIVATE_PATHS (so robots.txt + the
//     X-Robots-Tag header actually protect it), because the list is hand-maintained;
//   - the committed public/_headers is exactly what the generator would write;
//   - the old-domain 301 rules sit ABOVE the SPA catch-all in public/_redirects (Netlify applies
//     the first match, so the same rule placed below it would be dead code).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PRIVATE_PATHS, PATHS_WITHOUT_HEADER, buildHeadersFile, headerPatternsFor } from './private-paths.mjs';
import { buildStaticUrlEntries } from '../../netlify/edge-functions/lib/sitemap.mjs';
import { buildCspReportOnly, resolveCspApiOrigin } from './csp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = relative => readFileSync(join(root, relative), 'utf8');

/** Every `path: '...'` in app.routes.ts whose route object also has a canActivate guard. */
function guardedRoutePaths() {
  const source = read('src/app/app.routes.ts');
  const matches = [...source.matchAll(/path:\s*'([^']+)'/g)];

  return matches
    .filter((match, index) => {
      const end = index + 1 < matches.length ? matches[index + 1].index : source.length;
      return /canActivate\s*:/.test(source.slice(match.index, end));
    })
    .map(match => `/${match[1]}`);
}

function isCovered(routePath) {
  return PRIVATE_PATHS.some(privatePath => routePath.startsWith(privatePath));
}

test('app.routes.ts has guarded routes to check (guards against the regex silently matching nothing)', () => {
  assert.ok(guardedRoutePaths().length >= 20);
});

test('every route behind AuthGuard/AdminGuard/ProviderGuard is covered by PRIVATE_PATHS', () => {
  const uncovered = guardedRoutePaths().filter(routePath => !isCovered(routePath));
  assert.deepEqual(uncovered, []);
});

test('the inbox itself, not only a conversation, is private', () => {
  assert.ok(isCovered('/messages'));
  assert.ok(isCovered('/messages/abc'));
});

test('a valuation request page is private while the valuation form stays public', () => {
  assert.ok(isCovered('/valuation/abc'));
  assert.equal(isCovered('/valuation'), false);
});

// The two tests above (and isCovered) model robots.txt prefix matching. Netlify matches `_headers` differently: a rule
// ending in `/*` also applies to the bare path (measured on Production 2026-12-23: /valuation, /users and /newsletter all
// answered with X-Robots-Tag). These tests read what the generator WRITES and apply Netlify's rule to it.
function headerRules(headersFile) {
  return headersFile
    .split(/\n\s*\n/)
    .map(block => block.split('\n').filter(line => line.trim() && !line.startsWith('#')))
    .filter(lines => lines.length >= 2 && /^\/\S*$/.test(lines[0]) && lines.some(line => /X-Robots-Tag/i.test(line)))
    .map(lines => lines[0]);
}

function netlifyRuleApplies(pattern, path) {
  if (pattern === '/*') return true;
  if (pattern.endsWith('/*')) {
    const base = pattern.slice(0, -2);
    return path === base || path.startsWith(`${base}/`);
  }
  return pattern === path;
}

const productionHeaderRules = headerRules(buildHeadersFile());
const noindexHeaderAppliesTo = path => productionHeaderRules.some(pattern => netlifyRuleApplies(pattern, path));

test('the header-rule model reproduces what Netlify did on Production', () => {
  assert.ok(productionHeaderRules.length > 10);
  for (const path of ['/users', '/users/x', '/newsletter', '/admin', '/checkout', '/messages', '/messages/abc']) {
    assert.ok(noindexHeaderAppliesTo(path), `${path} is private and must carry the header`);
  }
  assert.equal(noindexHeaderAppliesTo('/properties'), false);
});

test('no page listed in the sitemap carries a noindex header (the /valuation contradiction of 2026-12-23)', () => {
  const sitemapPaths = buildStaticUrlEntries('https://hudhudnest.com').map(entry => new URL(entry.loc).pathname);
  assert.ok(sitemapPaths.includes('/valuation'), 'the valuation form is expected in the sitemap');
  const contradictions = sitemapPaths.filter(noindexHeaderAppliesTo);
  assert.deepEqual(contradictions, []);
});

test('the valuation form carries no noindex header, and its personal result pages stay private by robots.txt and AuthGuard', () => {
  assert.equal(noindexHeaderAppliesTo('/valuation'), false);
  assert.ok(PATHS_WITHOUT_HEADER.includes('/valuation/'));
  assert.ok(PRIVATE_PATHS.includes('/valuation/'), 'robots.txt must keep disallowing /valuation/...');
  assert.ok(isCovered('/valuation/abc'));
  assert.equal(isCovered('/valuation'), false, '...but not the form itself');
  assert.ok(guardedRoutePaths().includes('/valuation/:id'), 'the result route must stay behind AuthGuard');
  assert.ok(!guardedRoutePaths().includes('/valuation'), 'the form must stay open to visitors');
});

test('every path exempted from the header is documented as such and still disallowed in robots.txt', () => {
  for (const path of PATHS_WITHOUT_HEADER) {
    assert.ok(PRIVATE_PATHS.includes(path), `${path} must stay in PRIVATE_PATHS (robots.txt)`);
    assert.equal(headerRules(buildHeadersFile()).some(rule => rule.startsWith(path)), false);
  }
});

test('public pages are not accidentally private', () => {
  for (const publicPath of ['/', '/home', '/properties', '/properties/123', '/short-stay', '/investments', '/pricing']) {
    assert.equal(isCovered(publicPath), false, `${publicPath} must stay indexable`);
  }
});

test('headerPatternsFor: prefix paths need the exact path and the subtree, slash paths just the subtree', () => {
  assert.deepEqual(headerPatternsFor('/profile'), ['/profile', '/profile/*']);
  assert.deepEqual(headerPatternsFor('/admin/'), ['/admin/*']);
});

test('public/_headers matches what the generator writes from PRIVATE_PATHS', () => {
  // `npm ci` runs the generator (postinstall) with no CONTEXT, i.e. as a non-Production build, so in CI the working copy
  // is the block-all form; the committed file is the Production form. Either must equal its own generator output.
  const actual = read('public/_headers').replace(/\r\n/g, '\n');
  // The CSP line depends on the build's API_URL (tools/lib/csp.test.mjs covers its value), so feed back what the file carries.
  const csp = /^ {2}Content-Security-Policy-Report-Only: (.+)$/m.exec(actual)?.[1] ?? null;
  assert.ok(csp, 'public/_headers lost its Content-Security-Policy-Report-Only rule');
  assert.equal(actual, buildHeadersFile(PRIVATE_PATHS, { blockAll: actual.includes('NON-PRODUCTION build'), csp }));
});

test('the COMMITTED public/_headers is the Production form (no site-wide noindex)', () => {
  const committed = execFileSync('git', ['show', 'HEAD:public/_headers'], { cwd: join(dirname(fileURLToPath(import.meta.url)), '..', '..'), encoding: 'utf8' });
  assert.equal(committed.replace(/\r\n/g, '\n'), buildHeadersFile(PRIVATE_PATHS, { csp: buildCspReportOnly({ apiOrigin: resolveCspApiOrigin({ production: true }) }) }));
});

test('old-domain redirects come before the SPA catch-all in public/_redirects', () => {
  const rules = read('public/_redirects')
    .split(/\r?\n/)
    .filter(line => line.trim() && !line.trim().startsWith('#'));

  const catchAll = rules.findIndex(line => /^\/\*\s+\/index\.html\s+200/.test(line));
  const oldDomain = rules
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.includes('realestateworld.world'));

  assert.ok(catchAll >= 0, 'SPA catch-all rule missing');
  assert.ok(oldDomain.length >= 4, 'expected http/https x apex/www old-domain rules');
  for (const { line, index } of oldDomain) {
    assert.ok(index < catchAll, `old-domain rule must precede the catch-all: ${line}`);
    assert.match(line, /https:\/\/hudhudnest\.com\/:splat\s+301!/);
  }
});

test('a non-Production headers file marks the whole site noindex; the Production one does not (S-17)', () => {
  const prod = buildHeadersFile();
  const nonProd = buildHeadersFile(PRIVATE_PATHS, { blockAll: true });
  assert.ok(!/^\/\*\n {2}X-Robots-Tag/m.test(prod), 'Production must never carry a site-wide noindex');
  assert.match(nonProd, /^\/\*\n {2}X-Robots-Tag: noindex, nofollow$/m);
  // The private-path blocks are still there in both.
  assert.ok(nonProd.includes('/my-listings\n  X-Robots-Tag: noindex, nofollow'));
});

test('the generator only opts a build into indexing when CONTEXT is exactly "production" (S-17)', () => {
  const fs = readFileSync(new URL('../generate-robots.mjs', import.meta.url), 'utf8');
  assert.match(fs, /const isProduction = context === 'production';/);
  assert.match(fs, /blockAll: !isProduction/);
});
