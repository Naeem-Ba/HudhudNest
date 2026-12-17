// Run with: node --test netlify/edge-functions/lib
// Plain Node's built-in test runner — no extra dependency, and this file (like the module it
// tests) needs nothing beyond standard JS, so it runs identically to how Deno would run it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isSocialCrawlerUserAgent,
  extractPropertyIdFromPath,
  sanitizeText,
  escapeHtml,
  buildSummary,
  buildListingJsonLd,
  buildPropertyMetaHtml,
  buildNotFoundHtml,
  buildOfficeMetaHtml,
  cloudinaryPreviewUrl
} from './social-crawler.mjs';

test('isSocialCrawlerUserAgent recognizes known crawlers (case-insensitive)', () => {
  assert.equal(isSocialCrawlerUserAgent('facebookexternalhit/1.1'), true);
  assert.equal(isSocialCrawlerUserAgent('WhatsApp/2.23.20.0'), true);
  assert.equal(isSocialCrawlerUserAgent('TelegramBot (like TwitterBot)'), true);
  assert.equal(isSocialCrawlerUserAgent('Mozilla/5.0 (compatible; Twitterbot/1.0)'), true);
  assert.equal(isSocialCrawlerUserAgent('LinkedInBot/1.0'), true);
});

test('isSocialCrawlerUserAgent rejects a normal browser UA', () => {
  assert.equal(
    isSocialCrawlerUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
    ),
    false
  );
});

test('isSocialCrawlerUserAgent rejects an empty/missing UA', () => {
  assert.equal(isSocialCrawlerUserAgent(''), false);
  assert.equal(isSocialCrawlerUserAgent(undefined), false);
});

test('isSocialCrawlerUserAgent rejects Googlebot, Bingbot, and Yandex -- they get the real SPA, not this stand-in', () => {
  // See CRAWLER_USER_AGENT_SIGNATURES' doc comment: these three run JavaScript and (now that the
  // app uses real paths, not hash routing) can render the real page themselves. Intercepting them
  // here would mean search engines index a thinner document than what a visitor actually sees --
  // cloaking by Google's own definition, regardless of intent.
  assert.equal(isSocialCrawlerUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), false);
  assert.equal(isSocialCrawlerUserAgent('Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'), false);
  assert.equal(isSocialCrawlerUserAgent('Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)'), false);
});

test('isSocialCrawlerUserAgent still recognizes Applebot (preview/Siri-suggestion use, not a ranking search index)', () => {
  assert.equal(isSocialCrawlerUserAgent('Mozilla/5.0 (compatible; Applebot/0.1; +http://www.apple.com/go/applebot)'), true);
});

test('extractPropertyIdFromPath matches /properties/{id} and /properties/{id}/', () => {
  assert.equal(extractPropertyIdFromPath('/properties/abc-123'), 'abc-123');
  assert.equal(extractPropertyIdFromPath('/properties/abc-123/'), 'abc-123');
});

test('extractPropertyIdFromPath returns null for anything else', () => {
  assert.equal(extractPropertyIdFromPath('/properties'), null);
  assert.equal(extractPropertyIdFromPath('/properties/abc/edit'), null);
  assert.equal(extractPropertyIdFromPath('/'), null);
  assert.equal(extractPropertyIdFromPath('/favorites'), null);
});

test('extractPropertyIdFromPath URL-decodes the id', () => {
  assert.equal(extractPropertyIdFromPath('/properties/abc%20def'), 'abc def');
});

test('sanitizeText strips HTML tags (content stays as inert text, matching PropertyMetaService.sanitize())', () => {
  // Strips the tag markers, not their text content — the same behavior as the Angular-side
  // sanitizer. This is still safe: once the markers are gone, "alert(1)" is plain text with no
  // surrounding <script> element, so it can never execute — it just renders as harmless text.
  assert.equal(sanitizeText('<script>alert(1)</script>شقة'), 'alert(1)شقة');
  assert.equal(sanitizeText('<b>شقة</b> رائعة'), 'شقة رائعة');
});

test('sanitizeText collapses whitespace and trims', () => {
  assert.equal(sanitizeText('  شقة   جميلة  '), 'شقة جميلة');
});

test('escapeHtml escapes the five HTML-significant characters', () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('buildSummary combines area, rooms, price and city', () => {
  const summary = buildSummary({
    area: 120,
    rooms: 3,
    purchasePrice: 75000,
    currencyCode: 'USD',
    city: 'طرطوس'
  });

  assert.match(summary, /120/);
  assert.match(summary, /3 غرف/);
  assert.match(summary, /75,000/);
  assert.match(summary, /طرطوس/);
});

test('buildSummary caps length at 160 characters', () => {
  const summary = buildSummary({ city: 'مدينة-'.repeat(60) });
  assert.ok(summary.length <= 160);
});

test('buildSummary returns an empty string when there is nothing structured to show', () => {
  assert.equal(buildSummary({}), '');
});

test('buildPropertyMetaHtml includes every required tag', () => {
  const html = buildPropertyMetaHtml({
    property: {
      title: 'شقة للبيع في طرطوس',
      city: 'طرطوس',
      area: 120,
      rooms: 3,
      purchasePrice: 75000,
      currencyCode: 'USD',
      mainImageUrl: 'https://res.cloudinary.com/demo/image/upload/cover.jpg'
    },
    canonicalUrl: 'https://hudhudnest.com/properties/p1',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png'
  });

  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /<title>شقة للبيع في طرطوس \| هدهد نيست<\/title>/);
  assert.match(html, /property="og:title" content="شقة للبيع في طرطوس \| هدهد نيست"/);
  assert.match(html, /property="og:description"/);
  assert.match(html, /property="og:image" content="https:\/\/res\.cloudinary\.com\/demo\/image\/upload\/c_fill,g_auto,w_1200,h_630,q_auto,f_jpg\/cover\.jpg"/);
  assert.match(html, /property="og:image:width" content="1200"/);
  assert.match(html, /property="og:image:height" content="630"/);
  assert.match(html, /property="og:image:alt" content="شقة للبيع في طرطوس"/);
  assert.match(html, /property="og:url" content="https:\/\/hudhudnest.com\/properties\/p1"/);
  assert.match(html, /property="og:type" content="website"/);
  assert.match(html, /property="og:site_name" content="هدهد نيست"/);
  assert.match(html, /property="og:locale" content="ar_SY"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /name="twitter:title"/);
  assert.match(html, /name="twitter:description"/);
  assert.match(html, /name="twitter:image"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/hudhudnest.com\/properties\/p1">/);
});

test('buildPropertyMetaHtml falls back to the branded placeholder image when the property has none', () => {
  const html = buildPropertyMetaHtml({
    property: { title: 'شقة' },
    canonicalUrl: 'https://hudhudnest.com/properties/p1',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png'
  });

  assert.match(html, /og:image" content="https:\/\/hudhudnest.com\/images\/og-default\.png"/);
});

test('buildPropertyMetaHtml escapes a title containing HTML/quote characters', () => {
  const html = buildPropertyMetaHtml({
    property: { title: `شقة "خاصة" <script>alert(1)</script>` },
    canonicalUrl: 'https://hudhudnest.com/properties/p1',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png'
  });

  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!html.includes('content="شقة "خاصة"'));
});

test('buildPropertyMetaHtml never emits an internal Angular route as the canonical/og:url value', () => {
  const html = buildPropertyMetaHtml({
    property: { title: 'شقة' },
    canonicalUrl: 'https://hudhudnest.com/properties/p1',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png'
  });

  assert.ok(!html.includes('og:url" content="https://hudhudnest.com/properties/p1#'));
});

test('buildListingJsonLd builds a RealEstateListing with Offer for a sale', () => {
  const json = buildListingJsonLd(
    {
      title: 'شقة للبيع في طرطوس',
      city: 'طرطوس',
      countryCode: 'SY',
      listingType: 'ForSale',
      status: 'Available',
      purchasePrice: 75000,
      currencyCode: 'USD'
    },
    'https://hudhudnest.com/properties/p1'
  );

  assert.equal(json['@context'], 'https://schema.org');
  assert.equal(json['@type'], 'RealEstateListing');
  assert.equal(json.name, 'شقة للبيع في طرطوس');
  assert.equal(json.url, 'https://hudhudnest.com/properties/p1');
  assert.equal(json.offers.price, 75000);
  assert.equal(json.offers.priceCurrency, 'USD');
  assert.equal(json.offers.businessFunction, 'http://purl.org/goodrelations/v1#Sell');
  assert.equal(json.offers.availability, 'https://schema.org/InStock');
  assert.deepEqual(json.address, { '@type': 'PostalAddress', addressLocality: 'طرطوس', addressCountry: 'SY' });
});

test('buildListingJsonLd maps rent/sold/reserved correctly and omits offers without a price', () => {
  const rent = buildListingJsonLd(
    { title: 'شقة', listingType: 'ForRent', status: 'Reserved', coldRent: 400, currencyCode: 'USD' },
    'https://hudhudnest.com/properties/p1'
  );
  assert.equal(rent.offers.businessFunction, 'http://purl.org/goodrelations/v1#LeaseOut');
  assert.equal(rent.offers.availability, 'https://schema.org/LimitedAvailability');

  const sold = buildListingJsonLd({ title: 'شقة', status: 'Sold' }, 'https://hudhudnest.com/properties/p1');
  assert.equal(sold.offers, undefined);
});

test('buildListingJsonLd never lets a sanitized field break out of the <script> tag', () => {
  const json = buildListingJsonLd(
    { title: '</script><script>alert(1)</script>شقة' },
    'https://hudhudnest.com/properties/p1'
  );
  assert.ok(!json.name.includes('<'));
});

test('buildPropertyMetaHtml embeds valid, escaped JSON-LD that JSON.parse can read back', () => {
  const html = buildPropertyMetaHtml({
    property: { title: 'شقة للبيع في طرطوس', purchasePrice: 75000, currencyCode: 'USD', listingType: 'ForSale' },
    canonicalUrl: 'https://hudhudnest.com/properties/p1',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png'
  });

  const match = /<script type="application\/ld\+json">(.*)<\/script>/.exec(html);
  assert.ok(match, 'expected a JSON-LD <script> tag in the output');

  const parsed = JSON.parse(match[1]);
  assert.equal(parsed['@type'], 'RealEstateListing');
  assert.equal(parsed.offers.price, 75000);
});

test('buildPropertyMetaHtml JSON-LD can never be broken out of by a literal "</script>" in the data', () => {
  const html = buildPropertyMetaHtml({
    property: { title: 'شقة', description: '</script><script>alert(1)</script>' },
    canonicalUrl: 'https://hudhudnest.com/properties/p1',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png'
  });

  // Exactly one <script type="application/ld+json"> tag's worth of '</script>' — the literal
  // closing tag injected via `description`, had it broken out, would add a second one.
  const scriptCloses = html.match(/<\/script>/g) ?? [];
  assert.equal(scriptCloses.length, 1);
});

test('buildNotFoundHtml never includes property-specific data and is marked noindex', () => {
  const html = buildNotFoundHtml();
  assert.match(html, /noindex/);
  assert.ok(!html.includes('og:title'));
});

// ── the sharer's language (QA Phase 16, D10) ───────────────────────────────

import { resolveShareLanguage, buildOfferMetaHtml } from './social-crawler.mjs';

test('resolveShareLanguage accepts ar/en/de/tr (also regional forms) and falls back to Arabic', () => {
  assert.equal(resolveShareLanguage('de'), 'de');
  assert.equal(resolveShareLanguage('EN-us'), 'en');
  assert.equal(resolveShareLanguage('ar'), 'ar');
  assert.equal(resolveShareLanguage('tr'), 'tr');
  assert.equal(resolveShareLanguage('TR-tr'), 'tr');
  assert.equal(resolveShareLanguage('fr'), 'ar');
  assert.equal(resolveShareLanguage(null), 'ar');
  assert.equal(resolveShareLanguage(undefined), 'ar');
});

const sample = { title: 'Wohnung', rooms: 3, area: 85, areaUnit: 'SquareMeter', city: 'Damascus', purchasePrice: 90000, currencyCode: 'USD' };
const ctx = { canonicalUrl: 'https://hudhudnest.com/properties/p1', fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png' };

test('buildPropertyMetaHtml without a language keeps the original Arabic document', () => {
  const html = buildPropertyMetaHtml({ property: sample, ...ctx });
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /og:locale" content="ar_SY"/);
  assert.match(html, /og:site_name" content="هدهد نيست"/);
  assert.match(html, /85 م² • 3 غرف/);
});

test('buildPropertyMetaHtml in German: lang, locale, site name and summary words are German/Latin', () => {
  const html = buildPropertyMetaHtml({ property: sample, ...ctx, lang: 'de' });
  assert.match(html, /<html lang="de" dir="ltr">/);
  assert.match(html, /og:locale" content="de_DE"/);
  assert.match(html, /og:site_name" content="HudhudNest"/);
  assert.match(html, /<title>Wohnung \| HudhudNest<\/title>/);
  assert.match(html, /85 m² • 3 Zimmer/);
  assert.doesNotMatch(html, /[؀-ۿ]/);
});

test('buildPropertyMetaHtml in Turkish: lang, locale, summary words are Turkish and no Arabic text leaks', () => {
  const html = buildPropertyMetaHtml({ property: { ...sample, title: 'İstanbul Şişli dairesi', city: 'Şam' }, ...ctx, lang: 'tr' });
  assert.match(html, /<html lang="tr" dir="ltr">/);
  assert.match(html, /og:locale" content="tr_TR"/);
  assert.match(html, /og:site_name" content="HudhudNest"/);
  assert.match(html, /<title>İstanbul Şişli dairesi \| HudhudNest<\/title>/);
  assert.match(html, /85 m² • 3 oda/);
  assert.match(html, /rel="canonical" href="https:\/\/hudhudnest.com\/properties\/p1"/);
  assert.doesNotMatch(html, /[؀-ۿ]/);
});

test('buildPropertyMetaHtml in English uses "rooms" and en_US, and keeps the canonical URL untouched', () => {
  const html = buildPropertyMetaHtml({ property: sample, ...ctx, lang: 'en' });
  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.match(html, /og:locale" content="en_US"/);
  assert.match(html, /3 rooms/);
  assert.match(html, /rel="canonical" href="https:\/\/hudhudnest.com\/properties\/p1"/);
  assert.doesNotMatch(html, /lang=en/);
});

test('buildPropertyMetaHtml uses a translated fallback title when the property has none', () => {
  assert.match(buildPropertyMetaHtml({ property: { ...sample, title: '' }, ...ctx, lang: 'en' }), /Property details \| HudhudNest/);
});

test('buildOfferMetaHtml describes the discount in the preview language', () => {
  const offer = { name: 'Spring', discountType: 'Percentage', discountValue: 20 };
  assert.match(buildOfferMetaHtml({ offer, ...ctx, lang: 'de' }), /20 % Rabatt/);
  assert.match(buildOfferMetaHtml({ offer, ...ctx, lang: 'en' }), /20% off/);
  assert.match(buildOfferMetaHtml({ offer, ...ctx }), /خصم 20%/);
  assert.match(buildOfferMetaHtml({ offer: { ...offer, discountType: 'FreeMonths', discountValue: 1 }, ...ctx, lang: 'de' }), /1 Monat gratis/);
});

test('buildOfferMetaHtml in Turkish describes the discount in Turkish', () => {
  const offer = { name: 'Bahar', discountType: 'Percentage', discountValue: 20 };
  assert.match(buildOfferMetaHtml({ offer, ...ctx, lang: 'tr' }), /%20 indirim/);
  assert.match(buildOfferMetaHtml({ offer: { ...offer, discountType: 'FreeMonths', discountValue: 1 }, ...ctx, lang: 'tr' }), /1 ay ücretsiz/);
  assert.match(buildOfferMetaHtml({ offer: { ...offer, discountType: 'FreeMonths', discountValue: 3 }, ...ctx, lang: 'tr' }), /3 ay ücretsiz/);
});

test('buildNotFoundHtml in Turkish is translated and still noindex', () => {
  const html = buildNotFoundHtml('tr');
  assert.match(html, /<html lang="tr" dir="ltr">/);
  assert.match(html, /İlan yayında değil \| HudhudNest/);
  assert.match(html, /noindex/);
});

test('buildNotFoundHtml is translated and still noindex', () => {
  const html = buildNotFoundHtml('de');
  assert.match(html, /<html lang="de" dir="ltr">/);
  assert.match(html, /Anzeige nicht verfügbar \| HudhudNest/);
  assert.match(html, /noindex/);
  assert.match(buildNotFoundHtml(), /الإعلان غير متاح \| هدهد نيست/);
});

// ── Share-links audit 2026-11-18: preview images, richer summary, more unfurlers ─────────────

test('cloudinaryPreviewUrl resizes a plain upload (with or without a version) to a 1200x630 JPEG', () => {
  assert.equal(
    cloudinaryPreviewUrl('https://res.cloudinary.com/hn/image/upload/v1712345678/hudhudnest/properties/a.png'),
    'https://res.cloudinary.com/hn/image/upload/c_fill,g_auto,w_1200,h_630,q_auto,f_jpg/v1712345678/hudhudnest/properties/a.png'
  );
  assert.equal(
    cloudinaryPreviewUrl('https://res.cloudinary.com/hn/image/upload/v1/logos/x.webp', 'pad'),
    'https://res.cloudinary.com/hn/image/upload/c_pad,b_white,w_1200,h_630,q_auto,f_jpg/v1/logos/x.webp'
  );
});

test('cloudinaryPreviewUrl leaves other hosts, http, videos and already-transformed URLs alone', () => {
  assert.equal(cloudinaryPreviewUrl('https://example.com/image/upload/a.jpg'), null);
  assert.equal(cloudinaryPreviewUrl('http://res.cloudinary.com/hn/image/upload/a.jpg'), null);
  assert.equal(cloudinaryPreviewUrl('https://res.cloudinary.com/hn/video/upload/a.mp4'), null);
  assert.equal(cloudinaryPreviewUrl('https://res.cloudinary.com/hn/image/upload/w_400,c_limit/a.jpg'), null);
  assert.equal(cloudinaryPreviewUrl(undefined), null);
});

test('an image on another host is used as is, without a size it might contradict', () => {
  const html = buildPropertyMetaHtml({
    property: { title: 'شقة', mainImageUrl: 'https://cdn.example.com/a.jpg' },
    canonicalUrl: 'https://hudhudnest.com/properties/p1',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png'
  });
  assert.match(html, /og:image" content="https:\/\/cdn\.example\.com\/a\.jpg"/);
  assert.doesNotMatch(html, /og:image:width/);
});

test('the default image declares its real 1200x630 size', () => {
  const html = buildPropertyMetaHtml({
    property: { title: 'شقة' },
    canonicalUrl: 'https://hudhudnest.com/properties/p1',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png'
  });
  assert.match(html, /og:image:width" content="1200"/);
});

test('buildSummary says sale or rent first, marks rent as monthly and adds the region', () => {
  assert.equal(
    buildSummary({ listingType: 'ForRent', area: 90, coldRent: 300, currencyCode: 'USD', city: 'اللاذقية', region: 'اللاذقية' }),
    'للإيجار • 90 م² • 300 USD شهريًا • اللاذقية'
  );
  assert.equal(
    buildSummary({ listingType: 'ForSale', purchasePrice: 50000, currencyCode: 'USD', city: 'Jableh', region: 'Latakia' }, 'en'),
    'For sale • 50,000 USD • Jableh, Latakia'
  );
  assert.equal(buildSummary({ listingType: 'ForRent', warmRent: 400, currencyCode: 'EUR' }, 'de'), 'Zu vermieten • 400 EUR/Monat');
  assert.equal(buildSummary({ listingType: 'ForSale', city: 'Halep' }, 'tr'), 'Satılık • Halep');
});

test('a listing for rent and sale shows the sale price without a monthly suffix', () => {
  assert.equal(
    buildSummary({ listingType: 'ForRentAndSale', purchasePrice: 90000, coldRent: 500, currencyCode: 'USD' }, 'en'),
    '90,000 USD'
  );
});

test('the office preview pads a logo, crops a cover and leads with the city', () => {
  const withLogo = buildOfficeMetaHtml({
    agency: { name: 'مكتب النور', city: 'حمص', logoUrl: 'https://res.cloudinary.com/hn/image/upload/v1/l.png' },
    canonicalUrl: 'https://hudhudnest.com/offices/alnoor',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png'
  });
  assert.match(withLogo, /upload\/c_pad,b_white,w_1200,h_630,q_auto,f_jpg\/v1\/l\.png/);
  assert.match(withLogo, /og:description" content="حمص • مكتب النور: مكتب عقاري/);

  const withCover = buildOfficeMetaHtml({
    agency: {
      name: 'Al Noor',
      coverImageUrl: 'https://res.cloudinary.com/hn/image/upload/v1/c.jpg',
      logoUrl: 'https://res.cloudinary.com/hn/image/upload/v1/l.png'
    },
    canonicalUrl: 'https://hudhudnest.com/offices/alnoor',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png',
    lang: 'en'
  });
  assert.match(withCover, /upload\/c_fill,g_auto,w_1200,h_630,q_auto,f_jpg\/v1\/c\.jpg/);
  assert.match(withCover, /og:image:alt" content="Al Noor"/);
});

test('Viber, Snapchat, Bluesky and Mastodon fetchers get the pre-rendered preview', () => {
  assert.equal(isSocialCrawlerUserAgent('Viber/22.4 CFNetwork'), true);
  assert.equal(isSocialCrawlerUserAgent('Mozilla/5.0 (compatible; Snapchat/1.0)'), true);
  assert.equal(isSocialCrawlerUserAgent('Bluesky Cardyb/1.1'), true);
  assert.equal(isSocialCrawlerUserAgent('http.rb/5.1 (Mastodon/4.2.0; +https://social.example/)'), true);
});

test('buildListingJsonLd never carries a street address and reads the API photo list (imageUrls)', () => {
  const ld = buildListingJsonLd(
    { title: 'T', city: 'دمشق', countryCode: 'SY', street: 'SECRET STREET 12', imageUrls: ['https://res.cloudinary.com/x/a.jpg'] },
    'https://hudhudnest.com/properties/p1'
  );
  assert.equal(ld.address.streetAddress, undefined);
  assert.ok(!JSON.stringify(ld).includes('SECRET STREET'));
  assert.deepEqual(ld.image, ['https://res.cloudinary.com/x/a.jpg']);
});

// Watermark work (2026-12-17): signed, watermarked photos come from the API; the edge only chooses between them.
const signedPhoto = (w, id) =>
  `https://res.cloudinary.com/demo/image/authenticated/s--My1MBfjq--/t_wm_v1_w${w}/f_auto,q_auto/v1766000000/${id}.jpg`;

test('buildPropertyMetaHtml prefers the page-size version of the main photo and never rewrites a signed URL', () => {
  const html = buildPropertyMetaHtml({
    property: {
      id: 'p1', title: 'Flat', city: 'Berlin',
      mainImageUrl: signedPhoto(800, 'a/one'),
      imageUrls: [signedPhoto(1280, 'a/one'), signedPhoto(1280, 'a/two')]
    },
    canonicalUrl: 'https://hudhudnest.com/properties/p1',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png',
    lang: 'en'
  });
  assert.ok(html.includes(`<meta property="og:image" content="${signedPhoto(1280, 'a/one')}">`));
  assert.ok(!html.includes('w_1200,h_630'), 'a signed URL must not get a client transformation (it would break the signature)');
});

test('buildPropertyMetaHtml keeps the card-size main photo when the page-size list does not hold it', () => {
  const html = buildPropertyMetaHtml({
    property: { id: 'p2', title: 'Flat', city: 'Berlin', mainImageUrl: signedPhoto(800, 'a/one'), imageUrls: [signedPhoto(1280, 'a/two')] },
    canonicalUrl: 'https://hudhudnest.com/properties/p2',
    fallbackImageUrl: 'https://hudhudnest.com/images/og-default.png',
    lang: 'en'
  });
  assert.ok(html.includes(`<meta property="og:image" content="${signedPhoto(800, 'a/one')}">`));
});
