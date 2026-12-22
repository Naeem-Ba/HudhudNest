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
    assert.match(content, /<h1[^>]*>[^<]+<\/h1>/, 'the H1 is real, visible text in the HTML');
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
  assert.equal((html.match(/<h1[ >]/g) ?? []).length, 1);
});

// The measured cause of the layout shift (Deploy Preview of PR #411, 2026-12-22): the app's global stylesheet and web font arrived
// ~2.3 s after the HTML on a slow phone and restyled the visible snapshot (photo 26 px up, breadcrumb 34 px sideways, CLS ~0.26).
// So the layer must not depend on anything that loads later.
const snapshotMarkup = kind => {
  const html = injected(kind);
  return html.slice(html.indexOf('<div id="seo-snapshot"'), html.indexOf('<app-root></app-root>'));
};

for (const kind of Object.keys(RECORDS)) {
  test(`${kind}: the layer styles itself, so the app's CSS and fonts arriving later cannot move it`, () => {
    const markup = snapshotMarkup(kind);
    assert.ok(!/\sclass=/.test(markup), 'no class: the app stylesheet has no hook into the layer');
    const styles = [...markup.matchAll(/style="([^"]*)"/g)].map(m => m[1]).join(';');
    assert.ok(!/\d(?:rem|em|vh|vw)\b/.test(styles), 'absolute px only: html{font-size} and the viewport unit quirks must not matter');
    for (const tag of ['main', 'nav', 'ol', 'li', 'h1', 'p', 'ul']) {
      const opening = new RegExp(`<${tag}\\b[^>]*>`, 'g');
      for (const [element] of markup.matchAll(opening)) {
        assert.match(element, /style="[^"]*margin:/, `<${tag}> carries its own margin`);
        assert.match(element, /style="[^"]*padding:/, `<${tag}> carries its own padding`);
      }
    }
    for (const [img] of markup.matchAll(/<img\b[^>]*>/g)) {
      assert.match(img, /aspect-ratio:\s*\d+\/\d+/, 'the photo box exists before the photo loads');
      assert.match(img, /width:100%/);
    }
  });
}

test('the layer font is a system stack: it never switches when the app web font loads', () => {
  const layer = /<div id="seo-snapshot"[^>]*>/.exec(snapshotMarkup('property'))[0];
  const stack = /font-family:([^;]+);/.exec(layer)[1];
  const names = stack.split(',').map(n => n.trim().replace(/['"]/g, ''));
  assert.equal(names[0], 'system-ui');
  assert.equal(names.at(-1), 'sans-serif');
  assert.ok(!names.some(n => /roboto|tajawal|cairo|inter|amiri|noto kufi|ibm plex/i.test(n)), `the stack names a web font: ${stack}`);
  assert.match(layer, /font-size:16px/);
  assert.match(layer, /line-height:28px/);
});
