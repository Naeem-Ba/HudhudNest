// Run with: node --test netlify/edge-functions/lib/sitemap.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRODUCTION_SITE_URL,
  isProductionSiteUrl,
  escapeXml,
  toLastmod,
  buildStaticUrlEntries,
  buildPropertyUrlEntries,
  buildShortStayUrlEntries,
  buildInvestmentUrlEntries,
  buildOfficeUrlEntries,
  MAX_SITEMAP_URLS,
  buildSitemapXml,
  buildEmptySitemapXml,
  fetchCompleteList,
  SitemapSourceError
} from './sitemap.mjs';

test('isProductionSiteUrl matches only the real production origin', () => {
  assert.equal(isProductionSiteUrl(PRODUCTION_SITE_URL), true);
  assert.equal(isProductionSiteUrl(`${PRODUCTION_SITE_URL}/`), true);
  assert.equal(isProductionSiteUrl('https://staging--hudhudnest.netlify.app'), false);
  assert.equal(isProductionSiteUrl('https://deploy-preview-42--hudhudnest.netlify.app'), false);
  assert.equal(isProductionSiteUrl(''), false);
  assert.equal(isProductionSiteUrl(undefined), false);
});

test('escapeXml escapes all five XML-significant characters', () => {
  assert.equal(escapeXml(`a & b < c > d " e ' f`), 'a &amp; b &lt; c &gt; d &quot; e &apos; f');
});

test('toLastmod returns a date-only ISO string for a valid date', () => {
  assert.equal(toLastmod('2026-09-18T12:34:56Z'), '2026-09-18');
});

test('toLastmod returns null for missing or unparseable input', () => {
  assert.equal(toLastmod(null), null);
  assert.equal(toLastmod(undefined), null);
  assert.equal(toLastmod('not-a-date'), null);
});

test('buildStaticUrlEntries lists every public page, once, and no private route', () => {
  const entries = buildStaticUrlEntries('https://hudhudnest.com');
  const locs = entries.map(e => e.loc);
  for (const path of ['/', '/properties', '/short-stay', '/investments', '/services', '/offices', '/price-estimate',
    '/valuation', '/expats', '/pricing', '/ueber-uns', '/fuer-anbieter', '/kontakt', '/privacy-policy', '/terms-of-service', '/impressum', '/download']) {
    assert.ok(locs.includes(`https://hudhudnest.com${path}`), `missing ${path}`);
  }
  assert.equal(new Set(locs).size, locs.length, 'duplicate static entries');
  assert.ok(!locs.some(l => /\/(admin|dashboard|login|my-|account|messages)/.test(l)), 'private route leaked');
  // S-08: /map is an interactive viewer of listings already listed; /landing is a campaign page.
  assert.ok(!locs.includes('https://hudhudnest.com/map'));
  assert.ok(!locs.includes('https://hudhudnest.com/landing'));
});

test('buildShortStayUrlEntries skips hidden, unpublished and id-less listings', () => {
  const entries = buildShortStayUrlEntries('https://hudhudnest.com', [
    { id: 's1', updatedAt: '2026-02-03T00:00:00Z', isPublished: true },
    { id: 's2', isPublished: false },
    { id: 's3', isTakenDown: true },
    { id: 's4' },
    null,
    {}
  ]);
  assert.deepEqual(entries.map(e => e.loc), [
    'https://hudhudnest.com/short-stay/s1',
    'https://hudhudnest.com/short-stay/s4'
  ]);
  assert.equal(entries[0].lastmod, '2026-02-03');
});

test('buildInvestmentUrlEntries builds one /investments/:id entry per project', () => {
  const entries = buildInvestmentUrlEntries('https://hudhudnest.com', [{ id: 'i1' }, { id: '' }, { id: 'i2' }]);
  assert.deepEqual(entries.map(e => e.loc), [
    'https://hudhudnest.com/investments/i1',
    'https://hudhudnest.com/investments/i2'
  ]);
});

test('buildSitemapXml never exceeds the 50000-URL protocol cap', () => {
  const entries = Array.from({ length: MAX_SITEMAP_URLS + 25 }, (_, i) => ({ loc: `https://hudhudnest.com/properties/${i}` }));
  const xml = buildSitemapXml(entries);
  assert.equal((xml.match(/<url>/g) || []).length, MAX_SITEMAP_URLS);
});

test('buildPropertyUrlEntries builds one /properties/:id entry per property; lastmod only from a real updatedAt', () => {
  const entries = buildPropertyUrlEntries('https://hudhudnest.com', [
    { id: 'p1', updatedAt: '2026-01-02T00:00:00Z' },
    { id: 'p2', publishedAt: '2026-03-04T00:00:00Z' },
    { id: 'p 3' }
  ]);

  assert.equal(entries[0].loc, 'https://hudhudnest.com/properties/p1');
  assert.equal(entries[0].lastmod, '2026-01-02');
  assert.equal(entries[1].loc, 'https://hudhudnest.com/properties/p2');
  // A publish date is not a modification date: no lastmod rather than a made-up one (S-08).
  assert.equal(entries[1].lastmod, null);
  // A GUID never needs escaping in practice, but the id is still passed through encodeURIComponent.
  assert.equal(entries[2].loc, 'https://hudhudnest.com/properties/p%203');
  assert.equal(entries[2].lastmod, null);
});

test('buildSitemapXml emits a valid urlset with lastmod only when present', () => {
  const xml = buildSitemapXml([
    { loc: 'https://hudhudnest.com/', changefreq: 'daily', priority: '1.0' },
    { loc: 'https://hudhudnest.com/properties/p1', lastmod: '2026-01-02', changefreq: 'daily', priority: '0.6' }
  ]);

  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/<\/loc><changefreq>daily<\/changefreq><priority>1\.0<\/priority>/);
  assert.match(xml, /<loc>https:\/\/hudhudnest\.com\/properties\/p1<\/loc><lastmod>2026-01-02<\/lastmod>/);
  assert.match(xml, /<\/urlset>\s*$/);
});

test('buildEmptySitemapXml is a valid, empty urlset', () => {
  const xml = buildEmptySitemapXml();
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">\s*<\/urlset>/);
});

const ids = (from, count) => Array.from({ length: count }, (_, i) => ({ id: `p${from + i}` }));

async function failureOf(promise) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof SitemapSourceError, `expected a SitemapSourceError, got ${error}`);
    return error;
  }
  assert.fail('expected the read to fail, but it returned a list');
}

test('fetchCompleteList stops once totalCount is reached, not on a short-page guess', async () => {
  const calls = [];
  const items = await fetchCompleteList(async (page, pageSize) => {
    calls.push(page);
    if (page === 1) return { items: ids(0, pageSize), totalCount: 150 };
    if (page === 2) return { items: ids(100, 50), totalCount: 150 };
    throw new Error('should not fetch a third page');
  }, { pageSize: 100 });

  assert.deepEqual(calls, [1, 2]);
  assert.equal(items.length, 150);
});

test('fetchCompleteList: a valid empty list (totalCount 0) is a success, not a failure', async () => {
  const items = await fetchCompleteList(async () => ({ items: [], totalCount: 0 }));
  assert.deepEqual(items, []);
});

test('fetchCompleteList: a request that fails is a failure of the whole list, with its class', async () => {
  const http = await failureOf(fetchCompleteList(async () => { throw new SitemapSourceError('http', '503'); }));
  assert.equal(http.kind, 'http');
  const network = await failureOf(fetchCompleteList(async () => { throw new TypeError('fetch failed'); }));
  assert.equal(network.kind, 'network');
  const timeout = await failureOf(fetchCompleteList(async () => { throw new DOMException('timed out', 'TimeoutError'); }));
  assert.equal(timeout.kind, 'timeout');
});

test('fetchCompleteList: a later page failing does NOT return the pages already read', async () => {
  const error = await failureOf(fetchCompleteList(async page => {
    if (page === 1) return { items: ids(0, 1), totalCount: 5 };
    throw new TypeError('backend down');
  }, { pageSize: 1 }));
  assert.equal(error.kind, 'network');
});

test('fetchCompleteList: 200 bodies that are not { items, totalCount } are invalid-shape (never an empty list)', async () => {
  for (const body of [null, undefined, {}, { error: 'boom' }, 'oops', [], [{ id: 'a' }], { items: [] }, { items: {}, totalCount: 0 }, { items: [], totalCount: '0' }, { items: [], totalCount: 1.5 }, { items: [], totalCount: -1 }, { items: [{ id: 'a' }], totalCount: null }]) {
    const error = await failureOf(fetchCompleteList(async () => body));
    assert.equal(error.kind, 'invalid-shape', JSON.stringify(body));
  }
});

test('fetchCompleteList: totalCount larger than what the pages deliver is incomplete', async () => {
  // Short page before the total is reached.
  const short = await failureOf(fetchCompleteList(async () => ({ items: ids(0, 3), totalCount: 10 }), { pageSize: 5 }));
  assert.equal(short.kind, 'incomplete');
  // Empty page before the total is reached.
  const empty = await failureOf(fetchCompleteList(async page => (page === 1 ? { items: ids(0, 2), totalCount: 4 } : { items: [], totalCount: 4 }), { pageSize: 2 }));
  assert.equal(empty.kind, 'incomplete');
});

test('fetchCompleteList: more items than totalCount, or a page bigger than asked, is not trusted', async () => {
  const more = await failureOf(fetchCompleteList(async () => ({ items: ids(0, 3), totalCount: 2 }), { pageSize: 5 }));
  assert.equal(more.kind, 'incomplete');
  const oversized = await failureOf(fetchCompleteList(async () => ({ items: ids(0, 6), totalCount: 6 }), { pageSize: 5 }));
  assert.equal(oversized.kind, 'invalid-shape');
});

test('fetchCompleteList: totalCount changing while the pages are fetched is never returned as a list (grows)', async () => {
  const calls = [];
  const error = await failureOf(fetchCompleteList(async (page, pageSize) => {
    calls.push(page);
    // A listing was published between page 1 and page 2: the total went from 4 to 5.
    if (page === 1) return { items: ids(0, pageSize), totalCount: 4 };
    return { items: ids(2, pageSize), totalCount: 5 };
  }, { pageSize: 2 }));
  assert.equal(error.kind, 'incomplete');
  assert.match(error.message, /totalCount changed from 4 to 5/);
  assert.deepEqual(calls, [1, 2]);
});

test('fetchCompleteList: totalCount changing while the pages are fetched is never returned as a list (shrinks)', async () => {
  // A listing expired between pages: the last page would now "complete" the old total of 4 with fewer items.
  const error = await failureOf(fetchCompleteList(async (page, pageSize) => {
    if (page === 1) return { items: ids(0, pageSize), totalCount: 4 };
    return { items: ids(2, 1), totalCount: 3 };
  }, { pageSize: 2 }));
  assert.equal(error.kind, 'incomplete');
  assert.match(error.message, /totalCount changed from 4 to 3/);
});

test('fetchCompleteList: an item repeated across pages (the list shifted at the seam) is incomplete', async () => {
  // Same totalCount on both pages, but the list moved by one: p1 is seen twice and one listing was never seen.
  const error = await failureOf(fetchCompleteList(async page => (page === 1 ? { items: [{ id: 'p0' }, { id: 'p1' }], totalCount: 4 } : { items: [{ id: 'p1' }, { id: 'p2' }], totalCount: 4 }), { pageSize: 2 }));
  assert.equal(error.kind, 'incomplete');
  assert.match(error.message, /appears twice/);
});

test('fetchCompleteList: totalCount that needs more than maxPages, or is flagged as capped, fails as capped (never a cut list)', async () => {
  let calls = 0;
  const tooMany = await failureOf(fetchCompleteList(async () => { calls++; return { items: ids(0, 1), totalCount: Number.MAX_SAFE_INTEGER }; }, { pageSize: 1, maxPages: 3 }));
  assert.equal(tooMany.kind, 'capped');
  assert.equal(calls, 1, 'the cap is computed from totalCount: no page walk to find out');

  const capped = await failureOf(fetchCompleteList(async () => ({ items: ids(0, 2), totalCount: 2, isTotalCapped: true })));
  assert.equal(capped.kind, 'capped');
});

test('fetchCompleteList: an exhausted overall deadline stops the walk as a timeout', async () => {
  let t = 1000;
  const error = await failureOf(fetchCompleteList(async (page, pageSize) => {
    t += 6000; // each page "takes" 6 s
    return { items: ids(page * 10, pageSize), totalCount: 100 };
  }, { pageSize: 10, deadline: 1000 + 10000, now: () => t }));
  assert.equal(error.kind, 'timeout');
});

test('list builders drop items without an id and repeated ids, so no /properties/undefined', () => {
  const entries = buildPropertyUrlEntries('https://hudhudnest.com', [{ id: 'a' }, { id: 'a' }, {}, null, { id: '' }, { id: 'b' }]);
  assert.deepEqual(entries.map(e => e.loc), ['https://hudhudnest.com/properties/a', 'https://hudhudnest.com/properties/b']);
  assert.equal(buildInvestmentUrlEntries('https://hudhudnest.com', [{ id: 'i' }, { id: 'i' }, {}]).length, 1);
  assert.equal(buildShortStayUrlEntries('https://hudhudnest.com', [{ id: 's' }, { id: 's' }]).length, 1);
});

test('buildOfficeUrlEntries lists each directory office once, by slug, with no lastmod', () => {
  const entries = buildOfficeUrlEntries('https://hudhudnest.com', [
    { id: 'a1', slug: 'yasmin' },
    { id: 'a2', slug: '' },
    { id: 'a3' },
    null,
    { id: 'a1', slug: 'yasmin' },
    { id: 'a4', slug: 'مكتب-الشام' }
  ]);
  assert.deepEqual(entries.map(e => e.loc), [
    'https://hudhudnest.com/offices/yasmin',
    `https://hudhudnest.com/offices/${encodeURIComponent('مكتب-الشام')}`
  ]);
  assert.ok(entries.every(e => e.lastmod === null));
});
