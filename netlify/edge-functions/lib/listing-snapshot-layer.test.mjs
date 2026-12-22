// Run with: node --test netlify/edge-functions/lib/listing-snapshot-layer.test.mjs
// The snapshot is a fixed, visible layer in front of an untouched <app-root> (Deploy Preview of PR #411, 2026-12-22: the old
// in-<app-root> block gave a white frame and CLS ~0.25 on a slow phone). These tests pin the shape that fixes it and the
// rules the owner set for the fix: nothing hidden, nothing chosen by user agent, one copy of every SEO element.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSnapshot, injectSnapshot } from './listing-snapshot.mjs';

const ID = '3f2b8a52-6a7e-4c1d-9a4b-0a1b2c3d4e5f';
const ORIGIN = 'https://hudhudnest.com';
const SHELL = readFileSync(new URL('../../../src/index.html', import.meta.url), 'utf8');

const RECORDS = {
  property: { path: `/properties/${ID}`, data: { id: ID, title: 'عقار تجريبي', description: 'وصف تجريبي', listingType: 'ForSale', purchasePrice: 1000, currencyCode: 'USD', city: 'مدينة', mainImageUrl: 'https://example.test/a.jpg', imageUrls: [] } },
  'short-stay': { path: `/short-stay/${ID}`, data: { id: ID, title: 'إقامة تجريبية', city: 'مدينة', description: 'وصف', photoUrls: ['https://example.test/s.jpg'] } },
  investment: { path: `/investments/${ID}`, data: { id: ID, title: 'مشروع تجريبي', propertyCity: 'مدينة', shortDescription: 'وصف', propertyMainImageUrl: 'https://example.test/i.jpg' } },
  office: { path: '/offices/مكتب-تجريبي', data: { name: 'مكتب تجريبي', city: 'مدينة', countryCode: 'SY', description: 'وصف', coverImageUrl: 'https://example.test/o.jpg' } }
};

function injected(kind) {
  const { path, data } = RECORDS[kind];
  const snapshot = buildSnapshot(kind, data, { canonicalUrl: `${ORIGIN}${path}`, canonicalOrigin: ORIGIN, lang: 'ar' });
  assert.ok(snapshot, `${kind} snapshot builds`);
  return injectSnapshot(SHELL, snapshot);
}

for (const kind of Object.keys(RECORDS)) {
  test(`${kind}: the snapshot is one fixed full-viewport layer BEFORE an untouched <app-root>`, () => {
    const html = injected(kind);
    assert.equal((html.match(/id="seo-snapshot"/g) ?? []).length, 1);
    assert.equal((html.match(/<app-root><\/app-root>/g) ?? []).length, 1, '<app-root> must stay empty');
    assert.ok(html.indexOf('id="seo-snapshot"') < html.indexOf('<app-root></app-root>'), 'the layer comes first');
    const layer = /<div id="seo-snapshot"[^>]*>/.exec(html)[0];
    assert.match(layer, /position:fixed/);
    assert.match(layer, /inset:0/);
    assert.match(layer, /overflow:auto/);
    assert.match(layer, /z-index:\d{6,}/, 'above the app, which paints underneath it');
  });

  test(`${kind}: nothing is hidden from visitors or crawlers`, () => {
    const html = injected(kind);
    const layer = /<div id="seo-snapshot"[^>]*>/.exec(html)[0];
    for (const hiding of [/display:\s*none/i, /visibility:\s*hidden/i, /opacity:\s*0(?![.\d])/i, /clip/i, /font-size:\s*0/i, /height:\s*0/i, /(?:left|top|right|text-indent):\s*-/i, /\bhidden\b/i, /aria-hidden/i]) {
      assert.ok(!hiding.test(layer), `the layer must not use ${hiding}`);
    }
    const content = html.slice(html.indexOf('id="seo-snapshot"'), html.indexOf('<app-root></app-root>'));
    assert.match(content, /<h1>[^<]+<\/h1>/, 'the H1 is real, visible text in the HTML');
    assert.ok(!/(display:\s*none|visibility:\s*hidden)/i.test(content));
  });

  test(`${kind}: data-path is the canonical path the app must land on`, () => {
    const html = injected(kind);
    const expected = new URL(`${ORIGIN}${RECORDS[kind].path}`).pathname;
    const attr = /data-path="([^"]*)"/.exec(html)[1];
    assert.equal(attr.replace(/&amp;/g, '&'), expected);
  });
}

test('the output does not depend on who asks: building twice gives identical HTML (no user-agent input exists)', () => {
  assert.equal(injected('property'), injected('property'));
});

test('head tags and JSON-LD are still one each (no duplicate title, canonical or listing JSON-LD)', () => {
  const html = injected('property');
  assert.equal((html.match(/<title>/g) ?? []).length, 1);
  assert.equal((html.match(/<link rel="canonical"/g) ?? []).length, 1);
  assert.equal((html.match(/"@type":"RealEstateListing"/g) ?? []).length, 1);
  assert.equal((html.match(/"@type":"BreadcrumbList"/g) ?? []).length, 1);
  assert.equal((html.match(/<h1>/g) ?? []).length, 1);
});
