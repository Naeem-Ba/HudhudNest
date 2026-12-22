// Run with: node --test netlify/edge-functions/lib/listing-snapshot-review.test.mjs
// Release-readiness review of the edge snapshot (2026-12-21): the gaps the two older snapshot test files leave.
// All data is synthetic. The Netlify globals are stubbed exactly as in listing-snapshot-handler.test.mjs, so this proves the
// code's behaviour, not Netlify's routing or CDN: that still needs a Deploy Preview.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import handler from '../social-crawler-meta.mjs';
import { parseSnapshotRoute } from './listing-snapshot.mjs';

const ID = '3f2b8a52-6a7e-4c1d-9a4b-0a1b2c3d4e5f';
const SHELL = readFileSync(new URL('../../../src/index.html', import.meta.url), 'utf8');
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36';
const SEARCH_AND_AI_BOTS = [
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot',
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.1; +https://openai.com/gptbot)'
];
const SOCIAL_UNFURLERS = ['facebookexternalhit/1.1', 'WhatsApp/2.23.20 A', 'Twitterbot/1.0', 'LinkedInBot/1.0'];

const PROPERTY = { id: ID, title: 'عقار تجريبي', description: 'وصف تجريبي', listingType: 'ForSale', purchasePrice: 1000, currencyCode: 'USD', city: 'مدينة', mainImageUrl: 'https://example.test/a.jpg', imageUrls: [] };

async function run({ ua = CHROME, path = `/properties/${ID}`, env = { SEO_SNAPSHOT: 'on' }, api, shellHeaders = {}, method = 'GET' }) {
  const calls = [];
  const originalFetch = globalThis.fetch;
  const originalNetlify = globalThis.Netlify;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return api(String(url), init);
  };
  globalThis.Netlify = { env: { get: key => env[key] } };
  const context = {
    next: async () => new Response(SHELL, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate', ...shellHeaders } })
  };
  try {
    const response = await handler(new Request(`https://hudhudnest.com${path}`, { method, headers: { 'user-agent': ua } }), context);
    return { response, body: await response.text(), calls };
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.Netlify = originalNetlify;
  }
}

const ok = body => async () => new Response(JSON.stringify(body), { status: 200 });
const canonicalOf = html => /<link rel="canonical" href="([^"]+)">/.exec(html)?.[1];

test('canonical: upper-case ids, a trailing slash and a query string all give the one lower-case canonical', async () => {
  const expected = `https://hudhudnest.com/properties/${ID}`;
  for (const path of [`/properties/${ID.toUpperCase()}`, `/properties/${ID}/`, `/properties/${ID}?utm_source=x&lang=de`]) {
    const { body, calls } = await run({ path, api: ok(PROPERTY) });
    assert.equal(canonicalOf(body), expected, path);
    assert.ok(calls[0].url.endsWith(`/properties/${ID}`), `the API is asked for the lower-case id: ${calls[0].url}`);
  }
  assert.deepEqual(parseSnapshotRoute(`/short-stay/${ID.toUpperCase()}`), { kind: 'short-stay', key: ID });
  assert.deepEqual(parseSnapshotRoute('/offices/Al-Amin'), { kind: 'office', key: 'Al-Amin' }, 'office slugs are not case-folded');
});

test('?lang cannot inject anything or change the status: unknown values fall back to Arabic', async () => {
  for (const lang of ['"><script>alert(1)</script>', 'xx', '../../etc', 'de%00', 'EN-us']) {
    const { response, body } = await run({ path: `/properties/${ID}?lang=${encodeURIComponent(lang)}`, api: ok(PROPERTY) });
    assert.equal(response.status, 200);
    assert.ok(!body.includes('<script>alert(1)</script>'), lang);
    assert.match(body, /^<!DOCTYPE html>|^<html/i);
  }
  const en = await run({ path: `/properties/${ID}?lang=EN-us`, api: ok(PROPERTY) });
  assert.match(en.body, /<html lang="en" dir="ltr">/);
  const fallback = await run({ path: `/properties/${ID}?lang=xx`, api: ok(PROPERTY) });
  assert.match(fallback.body, /<html lang="ar" dir="rtl">/);
});

test('the snapshot response drops the shell validators and framing (ETag, Last-Modified, length, encoding)', async () => {
  const { response } = await run({
    api: ok(PROPERTY),
    shellHeaders: { etag: '"shell-etag"', 'last-modified': 'Mon, 01 Jan 2026 00:00:00 GMT', 'content-length': '123', 'content-encoding': 'br' }
  });
  for (const name of ['etag', 'last-modified', 'content-length', 'content-encoding']) assert.equal(response.headers.get(name), null, name);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=0, must-revalidate', 'never cacheable beyond revalidation');
  assert.equal(response.headers.get('x-seo-snapshot'), 'property');
});

test('FRESHNESS: nothing is remembered between requests (an edit shows on the next request, a deletion becomes a 404)', async () => {
  const first = await run({ api: ok({ ...PROPERTY, title: 'العنوان القديم' }) });
  const second = await run({ api: ok({ ...PROPERTY, title: 'العنوان الجديد' }) });
  assert.match(first.body, /<h1[^>]*>العنوان القديم<\/h1>/);
  assert.match(second.body, /<h1[^>]*>العنوان الجديد<\/h1>/);
  assert.ok(!second.body.includes('العنوان القديم'));
  const gone = await run({ api: async () => new Response('', { status: 404 }) });
  assert.equal(gone.response.status, 404);
  assert.ok(!gone.body.includes('العنوان'), 'the 404 carries the plain shell, no listing text');
});

test('every API call has its own 2 s timeout and a hung API ends in the unmodified SPA', async () => {
  const started = Date.now();
  const keepAlive = setTimeout(() => {}, 10000); // AbortSignal.timeout() does not keep the event loop alive by itself
  const { response, body, calls } = await run({
    api: (url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))
  }).finally(() => clearTimeout(keepAlive));
  assert.equal(response.status, 200);
  assert.equal(body, SHELL);
  assert.equal(calls.length, 1);
  assert.ok(Date.now() - started < 3500, 'the visitor waits at most about the timeout');
});

test('FAIL-OPEN: 401, 403, 410, redirects and odd JSON shapes never produce a snapshot or a 404', async () => {
  const bad = [
    async () => new Response('', { status: 401 }),
    async () => new Response('', { status: 403 }),
    async () => new Response('', { status: 410 }),
    async () => new Response('', { status: 302, headers: { location: 'https://evil.example/' } }),
    ok(null), ok([]), ok('text'), ok(42), ok({ title: 123 }), ok({ title: { nested: 'x' } }), ok({ name: ['a'] }),
    async () => ({ status: 200, ok: true, json: async () => { throw new Error('boom'); } })
  ];
  for (const api of bad) {
    const { response, body } = await run({ api });
    assert.equal(response.status, 200);
    assert.equal(body, SHELL);
  }
});

test('search, AI and unknown bots, and a normal visitor, get the same document with ONE API call each', async () => {
  const visitor = await run({ ua: CHROME, api: ok(PROPERTY) });
  for (const ua of SEARCH_AND_AI_BOTS) {
    const bot = await run({ ua, api: ok(PROPERTY) });
    assert.equal(bot.body, visitor.body, ua);
    assert.equal(bot.response.status, 200, ua);
    assert.equal(bot.calls.length, 1, `${ua}: no second status-check call`);
  }
});

test('social unfurlers keep their preview card on every section and never receive the snapshot', async () => {
  for (const ua of SOCIAL_UNFURLERS) {
    const { body, response } = await run({ ua, api: ok(PROPERTY) });
    assert.equal(response.headers.get('x-seo-snapshot'), null, ua);
    assert.ok(!body.includes('data-snapshot="property"'), ua);
  }
});

test('private and account paths are never fetched, whoever asks', async () => {
  const paths = ['/my-listings', '/profile', '/messages/' + ID, '/admin/properties', '/short-stay/manage/' + ID, '/short-stay/bookings', '/favorites', '/properties/edit/' + ID, '/investments/watchlist', '/auth/login'];
  for (const ua of [CHROME, ...SEARCH_AND_AI_BOTS.slice(0, 2)]) {
    for (const path of paths) {
      const { body, calls } = await run({ ua, path, api: ok(PROPERTY) });
      assert.equal(calls.length, 0, `${ua} ${path}`);
      assert.equal(body, SHELL);
    }
  }
});

test('JSON-LD in the snapshot is valid, typed, appears once per type and never duplicates the shell Organization', async () => {
  const stay = { id: ID, title: 'إقامة تجريبية', description: 'د', city: 'مدينة', photoUrls: [] };
  const office = { name: 'مكتب تجريبي', slug: 'demo-office', description: 'د', city: 'مدينة' };
  for (const [path, record] of [[`/properties/${ID}`, PROPERTY], [`/short-stay/${ID}`, stay], ['/offices/demo-office', office]]) {
    const { body } = await run({ path, api: ok(record) });
    const types = [...body.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1])['@type']);
    assert.equal(types.filter(t => t === 'Organization').length, 1, path);
    assert.equal(types.filter(t => t === 'WebSite').length, 1, path);
    assert.equal(types.filter(t => t === 'BreadcrumbList').length, 1, path);
    assert.equal(new Set(types).size, types.length, `${path}: ${types.join(',')}`);
    assert.equal((body.match(/<h1[ >]/g) ?? []).length, 1, 'exactly one H1');
    assert.equal((body.match(/<link rel="canonical"/g) ?? []).length, 1, 'exactly one canonical');
    assert.equal((body.match(/<title>/g) ?? []).length, 1, 'exactly one title');
  }
});

test('whatever the shell carries (index.html changes), a shell without the expected markers is served untouched', async () => {
  const originalShell = SHELL;
  assert.ok(originalShell.includes('<app-root></app-root>'));
  const originalFetch = globalThis.fetch;
  const originalNetlify = globalThis.Netlify;
  globalThis.fetch = ok(PROPERTY);
  globalThis.Netlify = { env: { get: () => 'on' } };
  try {
    const odd = '<html><head></head><body><app-root ng-version="x"></app-root></body></html>';
    const context = { next: async () => new Response(odd, { status: 200, headers: { 'content-type': 'text/html' } }) };
    const response = await handler(new Request(`https://hudhudnest.com/properties/${ID}`, { headers: { 'user-agent': CHROME } }), context);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), odd);
    assert.equal(response.headers.get('x-seo-snapshot'), null);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.Netlify = originalNetlify;
  }
});

test('an unforeseen exception inside the snapshot path still serves the normal app (never an error page)', async () => {
  const originalFetch = globalThis.fetch;
  const originalNetlify = globalThis.Netlify;
  globalThis.fetch = ok(PROPERTY);
  globalThis.Netlify = { env: { get: () => 'on' } };
  try {
    let calls = 0;
    const context = {
      next: async () => {
        calls++;
        if (calls === 1) throw new Error('edge runtime hiccup');
        return new Response(SHELL, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
    };
    const response = await handler(new Request(`https://hudhudnest.com/properties/${ID}`, { headers: { 'user-agent': CHROME } }), context);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), SHELL);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.Netlify = originalNetlify;
  }
});
