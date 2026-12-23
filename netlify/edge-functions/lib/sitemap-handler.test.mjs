// Run with: node --test netlify/edge-functions/lib/sitemap-handler.test.mjs
//
// Lives in lib/ rather than alongside sitemap.mjs for the same reason as
// social-crawler-meta.test.mjs: Netlify's edge-function auto-discovery only scans the top
// level of netlify/edge-functions/, so a test file in a subdirectory never gets bundled as a
// deployable function by mistake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import handler from '../sitemap.mjs';
import { createSitemapService, buildStaticUrlEntries } from './sitemap.mjs';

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

// ---------------------------------------------------------------------------------------------------------------
// B1-04: a 200 sitemap is complete (fresh and verified, or an earlier complete copy) or it is not a 200.
// These tests use createSitemapService with its own `state`/`clock`, so each "isolate" is independent and time is
// movable; the default export above keeps module state and is only used for the gate and wiring tests.
// ---------------------------------------------------------------------------------------------------------------
const ENV = { SITE_URL: 'https://hudhudnest.com', API_URL: 'https://api.example.test/api' };
const SOURCE_BY_PATH = { '/properties': 'properties', '/short-stay/listings': 'short-stay', '/investments/projects': 'investments', '/agencies': 'offices' };
const SOURCES = Object.values(SOURCE_BY_PATH);
const FAILURE_KINDS = ['http', 'timeout', 'network', 'invalid-shape', 'incomplete', 'capped'];
const DAY_MS = 24 * 60 * 60 * 1000;

const items = (prefix, count) => Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, slug: `${prefix}${i}` }));
const defaultLists = () => ({ properties: items('p', 2), 'short-stay': items('s', 6), investments: [], offices: items('o', 3) });
const countUrls = xml => (xml.match(/<url>/g) || []).length;
const STATIC_URL_COUNT = buildStaticUrlEntries('https://hudhudnest.com').length;
const FULL_URL_COUNT = STATIC_URL_COUNT + 2 + 6 + 0 + 3;

/** A fake backend: pages the given lists like the real one, and fails any list in any of the six ways on demand.
 *  `mutate(source, page, body)` can alter a page body (to play a list that moves while it is read). */
function fakeApi({ lists = defaultLists(), failures = {}, mutate = (_s, _p, body) => body, onRequest = () => {} } = {}) {
  const requested = [];
  const fetchImpl = async (url, init) => {
    requested.push(url);
    const parsed = new URL(url);
    const source = SOURCE_BY_PATH[parsed.pathname.replace('/api', '')];
    const page = Number(parsed.searchParams.get('page'));
    const pageSize = Number(parsed.searchParams.get('pageSize'));
    onRequest(source, page, init);
    switch (failures[source]) {
      case 'http': return new Response('', { status: 503 });
      case 'network': throw new TypeError('fetch failed');
      case 'timeout': throw new DOMException('The operation timed out', 'TimeoutError');
      case 'invalid-shape': return new Response(JSON.stringify({ error: 'boom' }), { status: 200 });
      case 'incomplete': return new Response(JSON.stringify({ items: lists[source].slice(0, 1), totalCount: lists[source].length + 5 }), { status: 200 });
      case 'capped': return new Response(JSON.stringify({ items: [], totalCount: 99999999 }), { status: 200 });
      default: break;
    }
    const all = lists[source];
    const body = mutate(source, page, { items: all.slice((page - 1) * pageSize, page * pageSize), totalCount: all.length });
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return { fetchImpl, requested };
}

function newIsolate(startAt = Date.parse('2026-12-23T10:00:00Z')) {
  const time = { now: startAt };
  const state = { lastGood: null };
  const service = createSitemapService({ state, clock: () => time.now, log: () => {} });
  return {
    time,
    state,
    serve: fetchImpl => service({ request: new Request('https://hudhudnest.com/sitemap.xml'), getEnv: key => ENV[key], fetchImpl })
  };
}

const FULL_XML = await (async () => {
  const isolate = newIsolate();
  return (await isolate.serve(fakeApi().fetchImpl)).text();
})();

function assertNever503Partial(response, body) {
  // The invariant behind the whole item: whatever the status, a 200 body is never anything but a complete sitemap.
  if (response.status === 200) {
    assert.equal(countUrls(body), FULL_URL_COUNT, 'a 200 sitemap must be complete');
  } else {
    assert.equal(response.status, 503);
    assert.doesNotMatch(body, /<urlset/);
  }
}

test('S: a healthy read answers the complete sitemap, cached for 5 minutes, no stale/failed marks, and remembers it', async () => {
  const isolate = newIsolate();
  const response = await isolate.serve(fakeApi().fetchImpl);
  const xml = await response.text();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/xml; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=300');
  assert.equal(response.headers.get('x-sitemap-stale'), null);
  assert.equal(response.headers.get('x-sitemap-failed'), null);
  assert.equal(response.headers.get('x-sitemap-degraded'), null);
  assert.equal(countUrls(xml), FULL_URL_COUNT);
  assert.equal(isolate.state.lastGood.xml, xml);
});

test('S1: cold start + backend failing (each of the six failure classes, each list alone and all together) answers 503, never a partial 200', async () => {
  for (const kind of FAILURE_KINDS) {
    const scenarios = [...SOURCES.map(source => [source]), SOURCES];
    for (const failing of scenarios) {
      const isolate = newIsolate();
      const failures = Object.fromEntries(failing.map(source => [source, kind]));
      const response = await isolate.serve(fakeApi({ failures }).fetchImpl);
      const label = `${kind} on ${failing.join('+')}`;

      assert.equal(response.status, 503, label);
      assert.equal(response.headers.get('retry-after'), '300', label);
      assert.equal(response.headers.get('cache-control'), 'no-store', label);
      for (const source of failing) {
        assert.ok((response.headers.get('x-sitemap-failed') ?? '').split(',').includes(`${source}:${kind}`), `${label}: header ${response.headers.get('x-sitemap-failed')}`);
      }
      assert.doesNotMatch(await response.text(), /<urlset/, label);
      assert.equal(isolate.state.lastGood, null, `${label}: a failure must not become the remembered copy`);
    }
  }
});

test('S2: a success followed by a failure in the same isolate within 24 h answers the very same complete XML, marked stale and not cacheable', async () => {
  const isolate = newIsolate();
  const first = await isolate.serve(fakeApi().fetchImpl);
  const firstXml = await first.text();

  isolate.time.now += 90 * 1000;
  const second = await isolate.serve(fakeApi({ failures: { 'short-stay': 'http' } }).fetchImpl);

  assert.equal(second.status, 200);
  assert.equal(await second.text(), firstXml, 'literally the same complete sitemap');
  assert.equal(second.headers.get('x-sitemap-stale'), '90');
  assert.equal(second.headers.get('x-sitemap-failed'), 'short-stay:http');
  assert.equal(second.headers.get('cache-control'), 'no-store');
  assert.equal(second.headers.get('x-sitemap-degraded'), null);
});

test('S3: after more than 24 h the remembered copy is not served any more: 503', async () => {
  const isolate = newIsolate();
  await isolate.serve(fakeApi().fetchImpl);

  isolate.time.now += DAY_MS; // exactly 24 h is still inside the limit
  const atLimit = await isolate.serve(fakeApi({ failures: { properties: 'network' } }).fetchImpl);
  assert.equal(atLimit.status, 200);
  assert.equal(atLimit.headers.get('x-sitemap-stale'), String(DAY_MS / 1000));

  isolate.time.now += 1000;
  const past = await isolate.serve(fakeApi({ failures: { properties: 'network' } }).fetchImpl);
  assert.equal(past.status, 503);
  assert.equal(past.headers.get('retry-after'), '300');
  assert.equal(past.headers.get('cache-control'), 'no-store');
  assert.doesNotMatch(await past.text(), /<urlset/);
});

test('S4: two isolates do not share a remembered copy: A has one, a fresh B answers 503', async () => {
  const a = newIsolate();
  const b = newIsolate();
  await a.serve(fakeApi().fetchImpl);

  const failing = fakeApi({ failures: { offices: 'http' } });
  const fromB = await b.serve(failing.fetchImpl);
  const fromA = await a.serve(fakeApi({ failures: { offices: 'http' } }).fetchImpl);

  assert.equal(fromB.status, 503, 'B has nothing complete to stand in');
  assert.equal(fromA.status, 200, 'A still has its own');
  assert.equal(countUrls(await fromA.text()), FULL_URL_COUNT);
});

test('S5: after a failure the first success answers the complete sitemap again and refreshes the remembered copy', async () => {
  const isolate = newIsolate();
  assert.equal((await isolate.serve(fakeApi({ failures: { properties: 'http' } }).fetchImpl)).status, 503);

  const recovered = await isolate.serve(fakeApi({ lists: { ...defaultLists(), properties: items('q', 3) } }).fetchImpl);
  const xml = await recovered.text();
  assert.equal(recovered.status, 200);
  assert.equal(recovered.headers.get('x-sitemap-stale'), null);
  assert.equal(recovered.headers.get('x-sitemap-failed'), null);
  assert.equal(countUrls(xml), FULL_URL_COUNT + 1);

  const afterwards = await isolate.serve(fakeApi({ failures: { properties: 'http' } }).fetchImpl);
  assert.equal(await afterwards.text(), xml, 'the copy that is remembered is the newest complete one, not the first');
});

test('S6: two of the four lists failing on a cold start is 503 -- the partial result is not remembered, and the next success is complete', async () => {
  const isolate = newIsolate();
  const partial = await isolate.serve(fakeApi({ failures: { 'short-stay': 'http', offices: 'timeout' } }).fetchImpl);
  assert.equal(partial.status, 503);
  assert.equal(isolate.state.lastGood, null);

  const again = await isolate.serve(fakeApi({ failures: { 'short-stay': 'http', offices: 'timeout' } }).fetchImpl);
  assert.equal(again.status, 503, 'still nothing to stand in: the partial answer was never kept');

  const ok = await isolate.serve(fakeApi().fetchImpl);
  assert.equal(ok.status, 200);
  assert.equal(countUrls(await ok.text()), FULL_URL_COUNT);
});

test('S7: whatever combination of lists fails, in any of the six ways, a 200 body is always the complete sitemap', async () => {
  const subsets = [];
  for (let mask = 1; mask < 1 << SOURCES.length; mask++) subsets.push(SOURCES.filter((_, i) => mask & (1 << i)));

  for (const warm of [false, true]) {
    let n = 0;
    for (const failing of subsets) {
      const kind = FAILURE_KINDS[n++ % FAILURE_KINDS.length];
      const isolate = newIsolate();
      if (warm) await isolate.serve(fakeApi().fetchImpl);
      const response = await isolate.serve(fakeApi({ failures: Object.fromEntries(failing.map(source => [source, kind])) }).fetchImpl);
      assertNever503Partial(response, await response.text());
      assert.equal(response.status, warm ? 200 : 503, `${warm ? 'warm' : 'cold'} ${failing.join('+')} ${kind}`);
    }
  }
});

test('S8: a valid empty list (totalCount 0) is not a failure: the section is empty on purpose and the answer is a normal 200', async () => {
  const isolate = newIsolate();
  const response = await isolate.serve(fakeApi({ lists: { ...defaultLists(), properties: [] } }).fetchImpl);
  const xml = await response.text();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-sitemap-failed'), null);
  assert.equal(countUrls(xml), FULL_URL_COUNT - 2);
  assert.doesNotMatch(xml, /\/properties\/p\d/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/properties<\/loc>/);
});

test('S9: totalCount larger than the items, a 200 {error} body, null, and a non-JSON body are failures, not an empty section', async () => {
  const bodies = {
    'totalCount bigger than items': { items: [{ id: 'p1' }], totalCount: 7 },
    '{error}': { error: 'boom' },
    null: null,
    'bare array': [{ id: 'p1' }]
  };
  for (const [label, body] of Object.entries(bodies)) {
    const isolate = newIsolate();
    const response = await isolate.serve(async url => (url.includes('/properties') ? new Response(JSON.stringify(body), { status: 200 }) : new Response(JSON.stringify({ items: [], totalCount: 0 }), { status: 200 })));
    assert.equal(response.status, 503, label);
    assert.doesNotMatch(await response.text(), /<urlset/, label);
  }
  const isolate = newIsolate();
  const notJson = await isolate.serve(async url => (url.includes('/properties') ? new Response('<html>oops</html>', { status: 200 }) : new Response(JSON.stringify({ items: [], totalCount: 0 }), { status: 200 })));
  assert.equal(notJson.status, 503);
  assert.equal(notJson.headers.get('x-sitemap-failed'), 'properties:invalid-shape');
});

test('totalCount changing while the source pages are fetched never produces a 200 with an incomplete sitemap (grows)', async () => {
  // 250 properties = 3 pages. The first page says 250, a listing is published meanwhile and the next pages say 251.
  const lists = { ...defaultLists(), properties: items('p', 250) };
  const grows = (source, page, body) => (source === 'properties' && page > 1 ? { ...body, totalCount: 251 } : body);

  const cold = newIsolate();
  const coldResponse = await cold.serve(fakeApi({ lists, mutate: grows }).fetchImpl);
  assert.equal(coldResponse.status, 503);
  assert.equal(coldResponse.headers.get('x-sitemap-failed'), 'properties:incomplete');
  assert.doesNotMatch(await coldResponse.text(), /<urlset/);
  assert.equal(cold.state.lastGood, null);

  // With an earlier complete copy in this isolate: that copy is what is answered, literally, never the new partial read.
  const warm = newIsolate();
  const earlier = await (await warm.serve(fakeApi({ lists }).fetchImpl)).text();
  assert.equal(countUrls(earlier), STATIC_URL_COUNT + 250 + 6 + 3);
  const warmResponse = await warm.serve(fakeApi({ lists, mutate: grows }).fetchImpl);
  assert.equal(warmResponse.status, 200);
  assert.equal(await warmResponse.text(), earlier);
  assert.equal(warmResponse.headers.get('x-sitemap-stale') !== null, true);
  assert.equal(warmResponse.headers.get('x-sitemap-failed'), 'properties:incomplete');
});

test('totalCount changing while the source pages are fetched never produces a 200 with an incomplete sitemap (shrinks, and in the middle of the list)', async () => {
  const lists = { ...defaultLists(), properties: items('p', 250), offices: items('o', 120) };

  // A listing expired after page 1: the later pages say 249, and the last page alone would "complete" 250 -> 249.
  const shrinks = (source, page, body) => (source === 'properties' && page > 1 ? { ...body, totalCount: 249 } : body);
  const a = newIsolate();
  const shrunk = await a.serve(fakeApi({ lists, mutate: shrinks }).fetchImpl);
  assert.equal(shrunk.status, 503);
  assert.equal(shrunk.headers.get('x-sitemap-failed'), 'properties:incomplete');

  // Only the LAST page of the offices (walked at 50 per page) changes its mind.
  const lateChange = (source, page, body) => (source === 'offices' && page === 3 ? { ...body, totalCount: 119 } : body);
  const b = newIsolate();
  const late = await b.serve(fakeApi({ lists, mutate: lateChange }).fetchImpl);
  assert.equal(late.status, 503);
  assert.equal(late.headers.get('x-sitemap-failed'), 'offices:incomplete');
  assert.doesNotMatch(await late.text(), /<urlset/);
});

test('a list that shifts while it is read (same totalCount, one id repeated at a page seam) is a failure, not a quietly smaller sitemap', async () => {
  const lists = { ...defaultLists(), properties: items('p', 150) };
  const shifted = (source, page, body) => (source === 'properties' && page === 2 ? { ...body, items: [{ id: 'p99' }, ...body.items.slice(1)] } : body);
  const isolate = newIsolate();
  const response = await isolate.serve(fakeApi({ lists, mutate: shifted }).fetchImpl);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('x-sitemap-failed'), 'properties:incomplete');
});

test('a sitemap that would not fit one file (more than 50,000 URLs) fails as capped instead of being cut at 200', async () => {
  // 50,000 properties alone are 500 pages (the walk allows that), and together with the static pages and the other
  // lists they exceed the protocol's per-file limit: cutting the tail would be an incomplete 200.
  const isolate = newIsolate();
  const response = await isolate.serve(fakeApi({ lists: { ...defaultLists(), properties: items('p', 50000) } }).fetchImpl);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('x-sitemap-failed'), 'sitemap:capped');
  assert.equal(isolate.state.lastGood, null);

  // A total that needs more pages than the walk allows fails before any page is walked.
  const tooMany = await newIsolate().serve(fakeApi({ failures: { properties: 'capped' } }).fetchImpl);
  assert.equal(tooMany.headers.get('x-sitemap-failed'), 'properties:capped');
});

test('the overall time is bounded: a backend that answers slowly page after page ends as a timeout failure, not a long wait', async () => {
  const isolate = newIsolate();
  const lists = { ...defaultLists(), properties: items('p', 450) }; // 5 pages
  const slow = fakeApi({ lists, onRequest: () => { isolate.time.now += 9000; } }); // each request "takes" 9 s
  const response = await isolate.serve(slow.fetchImpl);

  assert.equal(response.status, 503);
  assert.match(response.headers.get('x-sitemap-failed'), /properties:timeout/);
  assert.ok(slow.requested.filter(url => url.includes('/properties')).length < 5, 'the walk stopped at the deadline');
});

test('every request stays on the configured API host, and no persistent store or external service is used', async () => {
  const isolate = newIsolate();
  const api = fakeApi();
  await isolate.serve(api.fetchImpl);
  assert.ok(api.requested.length >= 4);
  assert.ok(api.requested.every(url => url.startsWith('https://api.example.test/api/')));

  // Static check (S10): the remembered copy is plain isolate memory; nothing durable, nothing else called.
  const here = dirname(fileURLToPath(import.meta.url));
  for (const file of [join(here, 'sitemap.mjs'), join(here, '..', 'sitemap.mjs')]) {
    const source = readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(source, /@netlify\/blobs|getStore|Deno\.openKv|\bcaches\b|localStorage|indexedDB/, file);
    assert.deepEqual(source.match(/https?:\/\/[^'"`\s)]+/g)?.filter(url => !/hudhudnest\.com/.test(url) && !/sitemaps\.org|w3\.org/.test(url)) ?? [], [], file);
  }
  const libSource = readFileSync(join(here, 'sitemap.mjs'), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(libSource, /\bNetlify\./, 'lib/ must stay runtime-neutral (it moves to the VPS unchanged)');
});

test('wiring: the edge function entry point reads SITE_URL/API_URL from Netlify.env and answers through the service', async () => {
  const response = await withNetlifyEnvStub(ENV, () => withFetchStub(fakeApi().fetchImpl, () => handler(new Request('https://hudhudnest.com/sitemap.xml'))));
  assert.equal(response.status, 200);
  assert.equal(countUrls(await response.text()), FULL_URL_COUNT);
});

test('answers 503 with Retry-After (not a static-only 200) when the backend is unreachable on a cold start', async () => {
  const isolate = newIsolate();
  const response = await isolate.serve(async () => {
    throw new Error('network down');
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('retry-after'), '300');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.doesNotMatch(await response.text(), /<urlset/);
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
