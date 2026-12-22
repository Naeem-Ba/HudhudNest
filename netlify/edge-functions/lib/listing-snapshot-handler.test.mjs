// Run with: node --test netlify/edge-functions/lib/listing-snapshot-handler.test.mjs
// Exercises the real edge entrypoint with the Netlify globals stubbed (see social-crawler-meta.test.mjs for what this
// can and cannot prove: Netlify's own routing and context.next() semantics still need a Deploy Preview).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import handler from '../social-crawler-meta.mjs';

const ID = '3f2b8a52-6a7e-4c1d-9a4b-0a1b2c3d4e5f';
const SHELL = readFileSync(new URL('../../../src/index.html', import.meta.url), 'utf8');
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36';
const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const UNKNOWN_BOT = 'SomeRandomCrawler/1.0';
const WHATSAPP = 'WhatsApp/2.23.20 A';

const PROPERTY = {
  id: ID, title: 'شقة للبيع', description: 'وصف عام', listingType: 'ForSale', purchasePrice: 1000, currencyCode: 'USD', city: 'دمشق',
  mainImageUrl: 'https://res.cloudinary.com/x/image/upload/a.jpg', imageUrls: [],
  ownerId: 'OWNER-ID-LEAK', ownerName: 'OWNER-NAME-LEAK', latitude: 33.123456789, longitude: 36.987654321, street: 'STREET-LEAK'
};

async function run({ ua = CHROME, path = `/properties/${ID}`, env = { SEO_SNAPSHOT: 'on' }, ip, api }) {
  const calls = [];
  const originalFetch = globalThis.fetch;
  const originalNetlify = globalThis.Netlify;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return api(String(url));
  };
  globalThis.Netlify = { env: { get: key => env[key] } };
  let nextCalls = 0;
  const context = {
    ip,
    next: async () => {
      nextCalls++;
      return new Response(SHELL, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate' } });
    }
  };
  try {
    const response = await handler(new Request(`https://hudhudnest.com${path}`, { headers: { 'user-agent': ua } }), context);
    return { response, body: await response.text(), calls, nextCalls };
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.Netlify = originalNetlify;
  }
}

const ok = body => async () => new Response(JSON.stringify(body), { status: 200 });

test('snapshot off (default): nothing changes and the API is never called', async () => {
  for (const ua of [CHROME, GOOGLEBOT]) {
    const { response, body, calls } = await run({ ua, env: {}, api: ok(PROPERTY) });
    assert.equal(response.status, 200);
    assert.equal(body, SHELL);
    assert.equal(calls.filter(c => c.url.includes('/properties/')).length, ua === GOOGLEBOT ? 1 : 0, 'only the pre-existing search-engine status check');
  }
});

test('snapshot on: a listing page gets its real content inside the SPA shell', async () => {
  const { response, body, calls } = await run({ api: ok(PROPERTY) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-seo-snapshot'), 'property');
  assert.equal(response.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
  assert.match(body, /<h1[^>]*>شقة للبيع<\/h1>/);
  assert.match(body, /<link rel="canonical" href="https:\/\/hudhudnest\.com\/properties\/3f2b8a52-/);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/properties\/3f2b8a52/);
  assert.ok(calls[0].init.signal instanceof AbortSignal, 'the API call has a timeout');
});

test('NO CLOAKING: visitor, Googlebot and an unknown bot receive byte-identical documents', async () => {
  const [a, b, c] = await Promise.all([CHROME, GOOGLEBOT, UNKNOWN_BOT].map(ua => run({ ua, api: ok(PROPERTY) })));
  assert.equal(a.body, b.body);
  assert.equal(a.body, c.body);
  assert.equal(a.response.status, b.response.status);
});

test('PRIVACY through the whole handler: owner id/name, coordinates and street never appear', async () => {
  const { body } = await run({ api: ok(PROPERTY) });
  for (const leak of ['OWNER-ID-LEAK', 'OWNER-NAME-LEAK', 'STREET-LEAK', '33.123456789', '36.987654321']) {
    assert.ok(!body.includes(leak), leak);
  }
});

test('a definitive API 404 gives a real 404 with the SPA body (the app renders its own not-found page)', async () => {
  for (const path of [`/properties/${ID}`, `/short-stay/${ID}`, `/investments/${ID}`, '/offices/no-such-office']) {
    const { response, body } = await run({ path, api: async () => new Response('', { status: 404 }) });
    assert.equal(response.status, 404, path);
    assert.equal(body, SHELL, path);
  }
});

test('FAIL-OPEN: 500, 503, 429, a thrown timeout and a malformed body all serve the unmodified SPA with 200', async () => {
  const failures = [
    async () => new Response('', { status: 500 }),
    async () => new Response('', { status: 503 }),
    async () => new Response('', { status: 429 }),
    async () => { throw new DOMException('timed out', 'TimeoutError'); },
    async () => new Response('not json', { status: 200 }),
    async () => new Response(JSON.stringify({ title: '' }), { status: 200 })
  ];
  for (const api of failures) {
    const { response, body } = await run({ api });
    assert.equal(response.status, 200);
    assert.equal(body, SHELL);
  }
});

test('private and non-detail paths never reach the API', async () => {
  for (const path of ['/short-stay/bookings', '/short-stay/manage/new', '/investments/watchlist', '/properties/not-a-guid', '/offices', '/properties/edit/' + ID]) {
    const { body, calls } = await run({ path, ua: CHROME, api: ok(PROPERTY) });
    assert.equal(body, SHELL, path);
    assert.equal(calls.length, 0, path);
  }
});

test('short-stay, investment and office pages get their snapshot too', async () => {
  const stay = await run({ path: `/short-stay/${ID}`, api: ok({ id: ID, title: 'شاليه', description: 'هادئ', city: 'اللاذقية', photoUrls: ['https://res.cloudinary.com/x/s.jpg'], ownerId: 'OWNER-ID-LEAK' }) });
  assert.match(stay.body, /data-snapshot="short-stay"/);
  assert.match(stay.calls[0].url, /\/short-stay\/listings\//);
  const inv = await run({ path: `/investments/${ID}`, api: ok({ id: ID, title: 'مشروع', description: 'د', propertyCity: 'حلب', expectedReturnMax: 99.5 }) });
  assert.match(inv.body, /data-snapshot="investment"/);
  assert.ok(!inv.body.includes('99.5'));
  const office = await run({ path: '/offices/al-amin', api: ok({ name: 'مكتب الأمين', slug: 'al-amin', description: 'د', city: 'دمشق', contactEmail: 'x-leak@example.com', licenseNumber: 'LIC-LEAK', ownerUserId: 'OWNER-USER-LEAK' }) });
  assert.match(office.body, /data-snapshot="office"/);
  for (const leak of ['x-leak@example.com', 'LIC-LEAK', 'OWNER-USER-LEAK']) assert.ok(!office.body.includes(leak), leak);
});

test('a social unfurler keeps its own preview document (unchanged by the snapshot)', async () => {
  const { body } = await run({ ua: WHATSAPP, api: ok(PROPERTY) });
  assert.match(body, /<meta property="og:title"/);
  assert.ok(!body.includes('data-snapshot="property"'));
});

test('a non-HTML or non-200 shell is passed through, never rewritten', async () => {
  const originalFetch = globalThis.fetch;
  const originalNetlify = globalThis.Netlify;
  globalThis.fetch = ok(PROPERTY);
  globalThis.Netlify = { env: { get: () => 'on' } };
  try {
    const context = { next: async () => new Response('moved', { status: 302, headers: { location: '/x' } }) };
    const response = await handler(new Request(`https://hudhudnest.com/properties/${ID}`, { headers: { 'user-agent': CHROME } }), context);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('x-seo-snapshot'), null);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.Netlify = originalNetlify;
  }
});

test('the function is registered for all four detail sections', () => {
  const source = readFileSync(new URL('../social-crawler-meta.mjs', import.meta.url), 'utf8');
  assert.match(source, /path: \['\/properties\/\*', '\/landing', '\/offices\/\*', '\/short-stay\/\*', '\/investments\/\*'\]/);
});

test('snapshot on: the API call carries the visitor address and the shared secret when both exist, and nothing extra otherwise', async () => {
  const withSecret = await run({ ip: '203.0.113.9', env: { SEO_SNAPSHOT: 'on', EDGE_PROXY_SECRET: 's'.repeat(32) }, api: ok(PROPERTY) });
  const headers = new Headers(withSecret.calls[0].init.headers);
  assert.equal(headers.get('x-hn-client-ip'), '203.0.113.9');
  assert.equal(headers.get('x-hn-edge-secret'), 's'.repeat(32));
  assert.equal(headers.get('accept'), 'application/json');
  // Never part of what the visitor gets back.
  assert.ok(!withSecret.body.includes('203.0.113.9'));
  assert.ok(!withSecret.body.includes('s'.repeat(32)));

  const without = await run({ ip: '203.0.113.9', api: ok(PROPERTY) });
  const plain = new Headers(without.calls[0].init.headers);
  assert.equal(plain.get('x-hn-client-ip'), null);
  assert.equal(plain.get('x-hn-edge-secret'), null);
});
