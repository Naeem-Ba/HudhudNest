// The Caddy snippets for the VPS are generated from the build's own _headers/_redirects, so the CSP and the private-path list cannot drift.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PATHS_WITHOUT_HEADER, PRIVATE_PATHS, buildHeadersFile, headerPatternsFor } from './private-paths.mjs';
import { buildCspReportOnly, resolveCspApiOrigin } from './csp.mjs';
import {
  buildCaddyHeadersSnippet,
  buildCaddyRedirectsSnippet,
  caddyQuote,
  parseHeadersFile,
  redirectsSnippetIsWellFormed,
  snippetIsWellFormed
} from './caddy-headers.mjs';

const headersFor = ({ production, apiUrl }) =>
  buildHeadersFile(PRIVATE_PATHS, {
    blockAll: !production,
    csp: buildCspReportOnly({ apiOrigin: resolveCspApiOrigin({ production, apiUrl }) })
  });

test('Production: the snippet carries the production CSP byte for byte and one noindex rule for every private path pattern', () => {
  const snippet = buildCaddyHeadersSnippet(headersFor({ production: true }));
  const csp = buildCspReportOnly({ apiOrigin: resolveCspApiOrigin({ production: true }) });
  assert.ok(snippet.includes(`header Content-Security-Policy-Report-Only ${caddyQuote(csp)}`));
  // Paths that are only listed in robots.txt (/valuation/) deliberately get no header rule, see PATHS_WITHOUT_HEADER.
  // A trailing /* rule also covers the bare path on Netlify, so the Caddy list carries both (see the generator).
  const withBare = (path) => (path.endsWith('/*') ? [path, path.slice(0, -2)] : [path]);
  const expected = [...new Set(PRIVATE_PATHS.filter((path) => !PATHS_WITHOUT_HEADER.includes(path)).flatMap(headerPatternsFor).flatMap(withBare))];
  const line = snippet.split('\n').find((l) => l.startsWith('@noindex path '));
  assert.deepEqual(line.slice('@noindex path '.length).split(' ').sort(), expected.sort());
  assert.ok(!snippet.includes('header X-Robots-Tag'), 'Production pages are indexable');
  assert.ok(snippetIsWellFormed(snippet));
});

test('Staging: the whole site is noindex and the CSP names the Staging API only', () => {
  const snippet = buildCaddyHeadersSnippet(headersFor({ production: false, apiUrl: 'https://staging-api.hudhudnest.com/api' }));
  assert.ok(snippet.includes('header X-Robots-Tag "noindex, nofollow"\n'));
  assert.ok(snippet.includes('staging-api.hudhudnest.com') && !snippet.includes('https://api.hudhudnest.com'));
  assert.ok(snippetIsWellFormed(snippet));
});

test('a build without a known API gets no CSP report target (same as _headers) and still converts', () => {
  const snippet = buildCaddyHeadersSnippet(headersFor({ production: false, apiUrl: undefined }));
  assert.ok(!snippet.includes('report-uri'));
  assert.ok(snippetIsWellFormed(snippet));
});

test('an unknown rule in _headers stops the build instead of being dropped or passed on', () => {
  const text = `${headersFor({ production: true })}\n/extra\n  Set-Cookie: a=b\n`;
  assert.throws(() => buildCaddyHeadersSnippet(text), /does not know/);
  assert.throws(() => buildCaddyHeadersSnippet('/a\n  X-Robots-Tag: all\n'), /does not know/);
});

test('values and paths that could smuggle a Caddy directive are refused', () => {
  assert.throws(() => caddyQuote('a\nreverse_proxy evil:80'), /Control character/);
  assert.throws(() => buildCaddyHeadersSnippet('/x y\n  X-Robots-Tag: noindex, nofollow\n'), /Unsupported path|Unreadable/);
  assert.throws(() => buildCaddyHeadersSnippet('/a{env.SECRET}\n  X-Robots-Tag: noindex, nofollow\n'), /Unsupported path/);
  assert.equal(caddyQuote('a"b\\c'), '"a\\"b\\\\c"');
});

test('snippetIsWellFormed accepts only the generated line shapes', () => {
  assert.ok(snippetIsWellFormed('# c\nheader @noindex X-Robots-Tag "noindex, nofollow"\n'));
  for (const bad of ['reverse_proxy evil:80\n', 'header Set-Cookie "a=b"\n', 'import /etc/passwd\n', '@noindex path /a\nheader X-Frame-Options "x"\n', 'header X-Robots-Tag "all"\n']) {
    assert.ok(!snippetIsWellFormed(bad), bad);
  }
});

test('parseHeadersFile reads the generated file shape', () => {
  assert.deepEqual(parseHeadersFile('# c\n\n/a\n  X-Robots-Tag: noindex, nofollow\n'), [{ path: '/a', headers: [['X-Robots-Tag', 'noindex, nofollow']] }]);
});

test('the download redirect is taken from the generated block of _redirects and nothing else is trusted', () => {
  const ok = '/x /y 301\n/download/android   https://github.com/Naeem-Ba/HudhudNest-Releases/releases/download/v1.4.6/HudhudNest-1.4.6.apk   302!\n';
  const snippet = buildCaddyRedirectsSnippet(ok);
  assert.ok(snippet.includes('redir /download/android https://github.com/Naeem-Ba/HudhudNest-Releases/releases/download/v1.4.6/HudhudNest-1.4.6.apk 302'));
  assert.ok(redirectsSnippetIsWellFormed(snippet));
  assert.ok(buildCaddyRedirectsSnippet('/download/android   /download   302!\n').includes('redir /download/android /download 302'));
  assert.throws(() => buildCaddyRedirectsSnippet('/download/android https://evil.example/a.apk 302!\n'), /no valid/);
  assert.throws(() => buildCaddyRedirectsSnippet('# nothing\n'), /no valid/);
  assert.ok(!redirectsSnippetIsWellFormed('redir /download/android https://evil.example/a.apk 302\n'));
});

test('the real public/_redirects of this commit converts', async () => {
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(new URL('../../public/_redirects', import.meta.url), 'utf8');
  assert.ok(redirectsSnippetIsWellFormed(buildCaddyRedirectsSnippet(text)));
});

test('bare private paths keep their noindex header like on Netlify: /admin, /provider, /auth, /checkout, /users, /newsletter', () => {
  const snippet = buildCaddyHeadersSnippet(headersFor({ production: true }));
  const paths = snippet.split('\n').find((l) => l.startsWith('@noindex path ')).slice('@noindex path '.length).split(' ');
  for (const bare of ['/admin', '/provider', '/auth', '/checkout', '/users', '/newsletter']) assert.ok(paths.includes(bare), `${bare} is covered`);
  assert.ok(!paths.includes('/valuation') && !paths.includes('/valuation/*'), '/valuation stays header-less on purpose');
  assert.ok(!paths.includes(''), 'no empty path');
});
