// Run with: node --test netlify/edge-functions/lib/sitemap-handler.test.mjs
//
// Lives in lib/ rather than alongside sitemap.mjs for the same reason as
// social-crawler-meta.test.mjs: Netlify's edge-function auto-discovery only scans the top
// level of netlify/edge-functions/, so a test file in a subdirectory never gets bundled as a
// deployable function by mistake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../sitemap.mjs';

function withFetchStub(impl, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  return Promise.resolve(fn()).finally(() => {
    globalThis.fetch = original;
  });
}

function withNetlifyEnvStub(vars, fn) {
  const original = globalThis.Netlify;
  globalThis.Netlify = { env: { get: key => vars[key] } };
  return Promise.resolve(fn()).finally(() => {
    globalThis.Netlify = original;
  });
}

test('serves an empty, noindex sitemap when SITE_URL is not the production origin', async () => {
  const response = await withNetlifyEnvStub({ SITE_URL: 'https://staging--hudhudnest.netlify.app' }, () =>
    withFetchStub(async () => {
      throw new Error('must not call the backend for a non-production origin');
    }, () => handler())
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
  const xml = await response.text();
  assert.match(xml, /<urlset[^>]*>\s*<\/urlset>/);
});

test('serves the real sitemap when SITE_URL is unset/mis-scoped but the request hit the production host', async () => {
  const requestedUrls = [];
  const response = await withNetlifyEnvStub({}, () =>
    withFetchStub(async url => {
      requestedUrls.push(url);
      return new Response(JSON.stringify({ items: [{ id: 'p1' }], totalCount: 1 }), { status: 200 });
    }, () => handler(new Request('https://hudhudnest.com/sitemap.xml')))
  );

  assert.equal(response.headers.get('x-robots-tag'), null);
  const xml = await response.text();
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/properties\/p1<\/loc>/);
  // properties, short-stay listings, investment projects and offices: one request each.
  assert.equal(requestedUrls.length, 4);
});

test('stays empty+noindex for a non-production host even if SITE_URL is unset', async () => {
  const response = await withNetlifyEnvStub({}, () =>
    withFetchStub(async () => {
      throw new Error('must not call the backend for a non-production host');
    }, () => handler(new Request('https://staging--hudhudnest.netlify.app/sitemap.xml')))
  );

  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
});

test('serves an empty sitemap (not a crash) when SITE_URL is unset', async () => {
  const response = await withNetlifyEnvStub({}, () => handler());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
});

test('serves a full sitemap with static pages and paginated properties for the production origin', async () => {
  const requestedUrls = [];
  const response = await withNetlifyEnvStub(
    { SITE_URL: 'https://hudhudnest.com', API_URL: 'https://api.example.test/api' },
    () =>
      withFetchStub(async url => {
        requestedUrls.push(url);
        if (url.includes('/short-stay/listings')) {
          return new Response(
            JSON.stringify({
              items: [
                { id: 's1', isPublished: true, isTakenDown: false },
                { id: 's-hidden', isPublished: true, isTakenDown: true },
                { id: 's-draft', isPublished: false, isTakenDown: false }
              ],
              totalCount: 3
            }),
            { status: 200 }
          );
        }
        if (url.includes('/investments/projects')) {
          return new Response(JSON.stringify({ items: [{ id: 'i1' }, { id: 'i2' }], totalCount: 2 }), { status: 200 });
        }
        if (url.includes('/agencies')) {
          return new Response(
            JSON.stringify({ items: [{ id: 'a1', slug: 'yasmin' }, { id: 'a2', slug: 'al-sham office' }], totalCount: 2 }),
            { status: 200 }
          );
        }
        if (url.includes('page=1')) {
          return new Response(
            JSON.stringify({
              items: Array.from({ length: 100 }, (_, i) => ({ id: `p${i}`, updatedAt: '2026-01-01T00:00:00Z' })),
              totalCount: 101
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ items: [{ id: 'p100', updatedAt: '2026-01-02T00:00:00Z' }], totalCount: 101 }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }, () => handler())
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/xml; charset=utf-8');
  assert.equal(requestedUrls.length, 5);
  // The office directory is walked at its own maximum page size (50); a larger page would be refused.
  assert.ok(requestedUrls.includes('https://api.example.test/api/agencies?page=1&pageSize=50'));
  assert.ok(requestedUrls.includes('https://api.example.test/api/properties?page=1&pageSize=100'));
  assert.ok(requestedUrls.includes('https://api.example.test/api/properties?page=2&pageSize=100'));
  assert.ok(requestedUrls.includes('https://api.example.test/api/short-stay/listings?page=1&pageSize=100'));
  assert.ok(requestedUrls.includes('https://api.example.test/api/investments/projects?page=1&pageSize=100'));

  const xml = await response.text();
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/offices\/yasmin<\/loc>/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/offices\/al-sham%20office<\/loc>/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/properties<\/loc>/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/short-stay<\/loc>/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/investments<\/loc>/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/properties\/p0<\/loc>/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/properties\/p100<\/loc><lastmod>2026-01-02<\/lastmod>/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/short-stay\/s1<\/loc>/);
  assert.doesNotMatch(xml, /s-hidden|s-draft/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/investments\/i1<\/loc>/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/investments\/i2<\/loc>/);
});

test('one failing list does not remove the others from the sitemap', async () => {
  const response = await withNetlifyEnvStub(
    { SITE_URL: 'https://hudhudnest.com', API_URL: 'https://api.example.test/api' },
    () =>
      withFetchStub(async url => {
        if (url.includes('/short-stay/listings')) {
          return new Response('', { status: 503 });
        }
        if (url.includes('/investments/projects')) {
          return new Response(JSON.stringify({ items: [{ id: 'i1' }], totalCount: 1 }), { status: 200 });
        }
        return new Response(JSON.stringify({ items: [{ id: 'p1' }], totalCount: 1 }), { status: 200 });
      }, () => handler())
  );

  const xml = await response.text();
  assert.match(xml, /\/properties\/p1</);
  assert.match(xml, /\/investments\/i1</);
  assert.doesNotMatch(xml, /\/short-stay\/[a-z0-9]/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/short-stay<\/loc>/);
});

test('answers 503 with Retry-After (not a static-only 200) when the backend is unreachable', async () => {
  const response = await withNetlifyEnvStub({ SITE_URL: 'https://hudhudnest.com' }, () =>
    withFetchStub(async () => {
      throw new Error('network down');
    }, () => handler())
  );

  assert.equal(response.status, 503);
  assert.equal(response.headers.get('retry-after'), '300');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.doesNotMatch(await response.text(), /<urlset/);
});

test('answers 503 when every list returns a non-OK status', async () => {
  const response = await withNetlifyEnvStub({ SITE_URL: 'https://hudhudnest.com' }, () =>
    withFetchStub(async () => new Response('', { status: 500 }), () => handler())
  );

  assert.equal(response.status, 503);
  assert.equal(response.headers.get('retry-after'), '300');
});

test('a partly failing sitemap is valid, short-cached and says which lists are missing', async () => {
  const response = await withNetlifyEnvStub(
    { SITE_URL: 'https://hudhudnest.com', API_URL: 'https://api.example.test/api' },
    () =>
      withFetchStub(async url => {
        if (url.includes('/short-stay/listings') || url.includes('/agencies')) {
          return new Response('', { status: 503 });
        }
        return new Response(JSON.stringify({ items: [{ id: 'p1' }], totalCount: 1 }), { status: 200 });
      }, () => handler())
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=300');
  assert.deepEqual(response.headers.get('x-sitemap-degraded').split(',').sort(), ['offices', 'short-stay']);
  assert.match(await response.text(), /\/properties\/p1</);
});

test('a healthy sitemap is cached for an hour and not marked degraded', async () => {
  const response = await withNetlifyEnvStub(
    { SITE_URL: 'https://hudhudnest.com', API_URL: 'https://api.example.test/api' },
    () => withFetchStub(async () => new Response(JSON.stringify({ items: [], totalCount: 0 }), { status: 200 }), () => handler())
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=3600');
  assert.equal(response.headers.get('x-sitemap-degraded'), null);
});

test('every backend request carries an abort signal (timeout)', async () => {
  const signals = [];
  await withNetlifyEnvStub({ SITE_URL: 'https://hudhudnest.com' }, () =>
    withFetchStub(async (url, init) => {
      signals.push(init?.signal);
      return new Response(JSON.stringify({ items: [], totalCount: 0 }), { status: 200 });
    }, () => handler())
  );

  assert.equal(signals.length, 4);
  assert.ok(signals.every(signal => signal instanceof AbortSignal));
});
