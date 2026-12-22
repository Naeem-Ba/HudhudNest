// Run with: node --test netlify/edge-functions/lib/listing-snapshot.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  isSnapshotEnabled,
  parseSnapshotRoute,
  snapshotApiUrl,
  buildSnapshot,
  injectSnapshot,
  snapshotRequestHeaders,
  MAX_IMAGES
} from './listing-snapshot.mjs';

const ID = '3f2b8a52-6a7e-4c1d-9a4b-0a1b2c3d4e5f';
const ORIGIN = 'https://hudhudnest.com';
const SHELL = readFileSync(new URL('../../../src/index.html', import.meta.url), 'utf8');

// Every value a public API record may carry that must NEVER reach the page. Each is a unique sentinel.
const SECRETS = {
  ownerId: 'OWNER-ID-7c1', ownerUserId: 'OWNER-USER-ID-7c2', ownerName: 'OWNER-NAME-7c3',
  contactEmail: 'secret-7c4@example.com', contactPhone: '+963-SECRET-7c5', licenseNumber: 'LICENSE-7c6',
  street: 'SECRET STREET 7c7', latitude: 33.123456789, longitude: 36.987654321,
  propertyLatitude: 33.111111111, propertyLongitude: 36.222222222, expectedReturnMax: 77.77, targetAmount: 987654321
};

const property = () => ({
  id: ID, title: 'شقة للبيع في المزة', description: 'شقة واسعة ومشمسة.', listingType: 'ForSale', purchasePrice: 125000,
  currencyCode: 'USD', area: 140, rooms: 3, city: 'دمشق', region: 'المزة', countryCode: 'SY', status: 'Available',
  mainImageUrl: 'https://res.cloudinary.com/x/image/upload/a.jpg',
  imageUrls: ['https://res.cloudinary.com/x/image/upload/a.jpg', 'https://res.cloudinary.com/x/image/upload/b.jpg'],
  isLocationApproximate: true, ...SECRETS
});

const build = (kind, data, extra = {}) =>
  buildSnapshot(kind, data, { canonicalUrl: `${ORIGIN}/properties/${ID}`, canonicalOrigin: ORIGIN, lang: 'ar', ...extra });

const everythingOf = snapshot => JSON.stringify(snapshot) + (injectSnapshot(SHELL, snapshot) ?? '');

test('isSnapshotEnabled is true only for the exact value "on"', () => {
  assert.equal(isSnapshotEnabled('on'), true);
  assert.equal(isSnapshotEnabled(' ON '), true);
  for (const v of [undefined, '', 'off', 'true', '1', 'yes']) assert.equal(isSnapshotEnabled(v), false, String(v));
});

test('parseSnapshotRoute accepts the four public detail routes and nothing else', () => {
  assert.deepEqual(parseSnapshotRoute(`/properties/${ID}`), { kind: 'property', key: ID });
  assert.deepEqual(parseSnapshotRoute(`/properties/${ID}/`), { kind: 'property', key: ID });
  assert.deepEqual(parseSnapshotRoute(`/short-stay/${ID}`), { kind: 'short-stay', key: ID });
  assert.deepEqual(parseSnapshotRoute(`/investments/${ID}`), { kind: 'investment', key: ID });
  assert.deepEqual(parseSnapshotRoute('/offices/al-amin'), { kind: 'office', key: 'al-amin' });
  assert.deepEqual(parseSnapshotRoute('/offices/%D9%85%D9%83%D8%AA%D8%A8'), { kind: 'office', key: 'مكتب' });
  for (const p of ['/', '/properties', '/properties/not-a-guid', '/properties/edit/' + ID, `/properties/${ID}/x`, '/short-stay/bookings',
    '/short-stay/manage', '/short-stay/manage/new', '/investments/watchlist', '/offices', '/offices/a/b', '/offices/%E0%A4%A', '/admin/x', '/offices/a<b', '/offices/..', '/offices/%2e%2e', '/offices/.', '/offices/a%2Fb']) {
    assert.equal(parseSnapshotRoute(p), null, p);
  }
});

test('snapshotApiUrl targets the public GET of each kind', () => {
  assert.equal(snapshotApiUrl('https://api/x', { kind: 'property', key: ID }), `https://api/x/properties/${ID}`);
  assert.equal(snapshotApiUrl('https://api/x', { kind: 'short-stay', key: ID }), `https://api/x/short-stay/listings/${ID}`);
  assert.equal(snapshotApiUrl('https://api/x', { kind: 'investment', key: ID }), `https://api/x/investments/projects/${ID}`);
  assert.equal(snapshotApiUrl('https://api/x', { kind: 'office', key: 'a b' }), 'https://api/x/agencies/a%20b');
});

test('a property snapshot carries the public facts: H1, summary, description, photos, breadcrumb and JSON-LD', () => {
  const html = injectSnapshot(SHELL, build('property', property()));
  assert.match(html, /<div id="seo-snapshot" data-snapshot="property" data-path="\/properties\/3f2b8a52-[^"]+" style="[^"]*"><main /);
  assert.ok(html.includes('<app-root></app-root>'), '<app-root> stays untouched: Angular boots into it and draws under the layer');
  assert.match(html, /<h1[^>]*>شقة للبيع في المزة<\/h1>/);
  assert.match(html, /125,000 USD/);
  assert.match(html, /شقة واسعة ومشمسة\./);
  assert.equal((html.match(/<img /g) ?? []).length, 2, 'duplicates of the main image are listed once');
  assert.match(html, /<link rel="canonical" href="https:\/\/hudhudnest\.com\/properties\/3f2b8a52-[^"]+">/);
  assert.match(html, /<title>شقة للبيع في المزة \| هدهد نيست<\/title>/);
  assert.match(html, /<html lang="ar" dir="rtl">/);
  const ld = [...html.matchAll(/<script type="application\/ld\+json" data-snapshot="1">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  assert.deepEqual(ld.map(x => x['@type']), ['RealEstateListing', 'BreadcrumbList']);
  assert.equal(ld[0].offers.price, 125000);
  assert.equal(ld[0].address.addressLocality, 'دمشق');
});

test('PRIVACY: no id, name, e-mail, phone, licence, street or coordinate ever reaches the page, for every kind', () => {
  const records = {
    property: property(),
    office: { name: 'مكتب الأمين', slug: 'al-amin', description: 'مكتب عقاري', city: 'دمشق', countryCode: 'SY', logoUrl: 'https://res.cloudinary.com/x/l.png', ...SECRETS },
    'short-stay': { id: ID, title: 'شاليه', description: 'إقامة هادئة', city: 'اللاذقية', photoUrls: ['https://res.cloudinary.com/x/s.jpg'], ...SECRETS },
    investment: { id: ID, title: 'مشروع', shortDescription: 'وصف', propertyCity: 'حلب', propertyMainImageUrl: 'https://res.cloudinary.com/x/i.jpg', ...SECRETS }
  };
  for (const [kind, data] of Object.entries(records)) {
    const out = everythingOf(build(kind, data));
    for (const [field, secret] of Object.entries(SECRETS)) {
      assert.ok(!out.includes(String(secret)), `${kind}: ${field} leaked`);
    }
    assert.ok(!/latitude|longitude|ownerId|ownerUserId|contactEmail|licenseNumber|streetAddress/i.test(JSON.stringify(build(kind, data))), `${kind}: private key name in snapshot`);
  }
});

test('PRIVACY: investment returns, amounts and risk are not shown', () => {
  const out = everythingOf(build('investment', { title: 'مشروع', description: 'وصف', expectedReturnMin: 12.5, expectedReturnMax: 18.5, targetAmount: 555555, minimumInvestment: 4321, riskLevel: 'High' }));
  for (const bad of ['12.5', '18.5', '555555', '4321', 'High']) assert.ok(!out.includes(bad), bad);
});

test('XSS: markup in every text field is neutralised in the page and in JSON-LD', () => {
  const evil = '</script><script>alert(1)</script><img src=x onerror=alert(2)>"\'';
  const data = { ...property(), title: evil + 'T', description: evil + 'D', city: evil + 'C', region: evil, mainImageUrl: 'https://x.test/a.jpg"><script>alert(3)</script>', imageUrls: ['javascript:alert(4)', 'https://ok.test/a.jpg?x="onerror="alert(5)'] };
  const html = injectSnapshot(SHELL, build('property', data));
  const shellScripts = (SHELL.match(/<script/g) ?? []).length;
  const scripts = (html.match(/<script/g) ?? []).length;
  assert.equal(scripts, shellScripts + 2, 'only our two JSON-LD scripts were added');
  assert.ok(!html.includes('alert(1)') || !/<script>alert/.test(html));
  assert.ok(!/<img[^>]*onerror/i.test(html));
  assert.ok(!html.includes('javascript:'));
  assert.ok(!/<script>alert/.test(html));
  for (const m of html.matchAll(/<script type="application\/ld\+json" data-snapshot="1">([\s\S]*?)<\/script>/g)) {
    assert.ok(!m[1].includes('</'), 'JSON-LD cannot close its own script');
    JSON.parse(m[1]);
  }
});

test('"$&" and "$1" in values are inserted literally (no replace-pattern injection)', () => {
  const html = injectSnapshot(SHELL, build('property', { ...property(), title: 'Price $& $1 $` $\'' }));
  assert.ok(html.includes('Price $&amp; $1 $` $&#39;'), 'literal dollar sequences kept');
});

test('lengths are capped and the photo list is limited', () => {
  const data = { ...property(), title: 'T'.repeat(5000), description: 'D'.repeat(20000), imageUrls: Array.from({ length: 30 }, (_, i) => `https://i.test/${i}.jpg`) };
  const snap = build('property', data);
  assert.ok(snap.h1.length <= 200);
  assert.ok(snap.description.length <= 160);
  assert.ok((snap.bodyHtml.match(/<img /g) ?? []).length <= MAX_IMAGES);
  assert.ok(snap.bodyHtml.length < 8000, 'inline styles included, the worst case stays small');
});

test('same input gives byte-identical output (no per-visitor variation)', () => {
  assert.equal(injectSnapshot(SHELL, build('property', property())), injectSnapshot(SHELL, build('property', property())));
});

test('the language of the labels follows ?lang; the record text stays as written', () => {
  const en = injectSnapshot(SHELL, build('property', property(), { lang: 'en' }));
  assert.match(en, /<html lang="en" dir="ltr">/);
  assert.match(en, />Properties</);
  assert.match(en, /<h1[^>]*>شقة للبيع في المزة<\/h1>/);
});

test('an unusable record or an unexpected shell yields null (caller serves the SPA untouched)', () => {
  assert.equal(build('property', { title: '   ', description: 'x' }), null);
  assert.equal(build('property', null), null);
  assert.equal(build('unknown', property()), null);
  assert.equal(build('property', property(), { canonicalUrl: '' }), null);
  assert.equal(injectSnapshot('<html><head></head><body>no app root</body></html>', build('property', property())), null);
  assert.equal(injectSnapshot('<app-root></app-root>', build('property', property())), null);
  assert.equal(injectSnapshot(SHELL, null), null);
});

test('the injection keeps the rest of the shell intact', () => {
  const html = injectSnapshot(SHELL, build('property', property()));
  assert.ok(html.includes('<base href="/">'));
  assert.ok(html.includes('"@type": "Organization"') || html.includes('Organization'));
  assert.equal((html.match(/<app-root>/g) ?? []).length, 1);
  assert.equal((html.match(/<title>/g) ?? []).length, 1);
});

test('snapshotRequestHeaders sends the visitor address only together with the shared secret', () => {
  const both = snapshotRequestHeaders('203.0.113.9', 'x'.repeat(32));
  assert.equal(both.get('accept'), 'application/json');
  assert.equal(both.get('x-hn-client-ip'), '203.0.113.9');
  assert.equal(both.get('x-hn-edge-secret'), 'x'.repeat(32));

  for (const [ip, secret] of [['203.0.113.9', undefined], ['203.0.113.9', ''], [undefined, 'x'.repeat(32)], ['', 'x'.repeat(32)]]) {
    const h = snapshotRequestHeaders(ip, secret);
    assert.equal(h.get('x-hn-client-ip'), null);
    assert.equal(h.get('x-hn-edge-secret'), null);
    assert.equal(h.get('accept'), 'application/json');
  }
});
