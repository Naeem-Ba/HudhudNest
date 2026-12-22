// =============================================================
// netlify/edge-functions/lib/listing-snapshot.mjs
//
// SEO audit 2026-12-15 (S-04): the "edge snapshot". The app is a pure client-side SPA, so a crawler that does not
// run JavaScript (or runs it late) sees an empty <app-root> and the same generic <title> for every listing.
// This file turns ONE public API record into a small block of real HTML (H1, summary, description, photos,
// breadcrumb) plus the matching <head> tags and JSON-LD, and injects it into the normal SPA shell.
// The block is a fixed, visible layer in FRONT of an untouched <app-root>; the app draws underneath and lifts it
// (src/app/core/services/seo-snapshot-handoff.service.ts), so nothing about the running app changes.
//
// RULES THIS FILE ENFORCES (each one has a test in ./listing-snapshot.test.mjs):
//   1. ALLOWLIST ONLY. Every output field is read by name below. Nothing is copied by spreading or iterating the
//      API object, so a field added to the API later can never reach the HTML by accident. In particular the
//      snapshot never reads: coordinates, street, owner/user ids, owner names, e-mail, phone, licence number,
//      prices of investment returns, drafts or flags.
//   2. SAME HTML FOR EVERYONE. Nothing here looks at the User-Agent, cookies or IP: the function receives data and a
//      language, and returns the same bytes for a crawler and for a visitor (no cloaking).
//   3. ESCAPE EVERYTHING. Text goes through sanitizeText + escapeHtml; URLs must be https; JSON-LD is serialised with
//      "<" escaped so a value can never close the script element.
//   4. FAIL SAFE. Anything unexpected returns null and the caller serves the unmodified SPA shell.
//
// Plain JavaScript, no Deno/Node-specific API, so the same file runs in the edge function and under `node --test`.
// =============================================================

import { escapeHtml, sanitizeText, resolveShareLanguage, buildSummary } from './social-crawler.mjs';
import { addClientIdentityHeaders } from './auth-proxy.mjs';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MAX_TITLE_LENGTH = 200;
export const MAX_DESCRIPTION_LENGTH = 2000;
export const MAX_META_DESCRIPTION_LENGTH = 160;
export const MAX_IMAGES = 6;

const LABELS = {
  ar: { dir: 'rtl', locale: 'ar_SY', site: 'هدهد نيست', home: 'الرئيسية', properties: 'العقارات', offices: 'المكاتب العقارية', shortStay: 'الإقامات القصيرة', investments: 'الاستثمار', photo: 'صورة' },
  en: { dir: 'ltr', locale: 'en_US', site: 'HudhudNest', home: 'Home', properties: 'Properties', offices: 'Real estate offices', shortStay: 'Short stays', investments: 'Investments', photo: 'Photo' },
  de: { dir: 'ltr', locale: 'de_DE', site: 'HudhudNest', home: 'Startseite', properties: 'Immobilien', offices: 'Immobilienbüros', shortStay: 'Kurzzeitmiete', investments: 'Investitionen', photo: 'Foto' },
  tr: { dir: 'ltr', locale: 'tr_TR', site: 'HudhudNest', home: 'Ana sayfa', properties: 'Mülkler', offices: 'Emlak ofisleri', shortStay: 'Kısa süreli konaklama', investments: 'Yatırımlar', photo: 'Fotoğraf' }
};

/** "/properties/<guid>" -> { kind, key }; anything else (including /short-stay/bookings, /properties/edit/x) -> null. */
export function parseSnapshotRoute(pathname) {
  const match = /^\/(properties|short-stay|investments|offices)\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  let key;
  try {
    key = decodeURIComponent(match[2]);
  } catch {
    return null;
  }
  const [, section] = match;
  if (section === 'offices') {
    // Office slugs are free-form (possibly Arabic); keep them to a sane, markup-free shape.
    // "." and ".." are path segments, not slugs: fetch() would fold them into a different API URL.
    return key && key.length <= 120 && key !== '.' && key !== '..' && !/[<>"'\\\s%/]/.test(key) ? { kind: 'office', key } : null;
  }
  if (!GUID.test(key)) return null;
  // Lower case: the app and the sitemap name a record by the id the API returns (lower case), and the canonical is built from this key.
  return { kind: section === 'properties' ? 'property' : section === 'short-stay' ? 'short-stay' : 'investment', key: key.toLowerCase() };
}

/** The public API URL of one record, given the API base (no trailing slash). */
export function snapshotApiUrl(apiBaseUrl, route) {
  const key = encodeURIComponent(route.key);
  switch (route.kind) {
    case 'property': return `${apiBaseUrl}/properties/${key}`;
    case 'short-stay': return `${apiBaseUrl}/short-stay/listings/${key}`;
    case 'investment': return `${apiBaseUrl}/investments/projects/${key}`;
    case 'office': return `${apiBaseUrl}/agencies/${key}`;
    default: return null;
  }
}

/**
 * Headers of the API call. The visitor's address travels with the shared secret the auth proxy already uses
 * (X-HN-Client-IP / X-HN-Edge-Secret), so the API's per-IP rate limit counts each visitor on his own instead of
 * putting every page view of the site into the one bucket of the edge node's address. Without a secret nothing
 * extra is sent and the call is exactly what it was.
 */
export function snapshotRequestHeaders(clientIp, edgeSecret) {
  return addClientIdentityHeaders(new Headers({ accept: 'application/json' }), clientIp, edgeSecret);
}

/** The kill switch: the snapshot is off unless SEO_SNAPSHOT is exactly "on" (dark launch, see social-crawler-meta.mjs). */
export function isSnapshotEnabled(value) {
  return String(value ?? '').trim().toLowerCase() === 'on';
}

function clip(text, max) {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function cleanText(value, max) {
  // Text fields are strings in the API contract; anything else (a number, an object, an array) is a malformed record and
  // must not be printed as "123" or "[object Object]".
  return typeof value === 'string' ? clip(sanitizeText(value), max) : '';
}

function httpsUrl(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(trimmed) ? trimmed : null;
}

function imageList(candidates) {
  const seen = new Set();
  const urls = [];
  for (const candidate of candidates) {
    const url = httpsUrl(candidate);
    if (url && !seen.has(url)) {
      seen.add(url);
      urls.push(url);
      if (urls.length >= MAX_IMAGES) break;
    }
  }
  return urls;
}

function breadcrumb(canonicalOrigin, labels, section, sectionPath, current) {
  const items = [{ name: labels.home, url: `${canonicalOrigin}/` }];
  if (section) items.push({ name: section, url: `${canonicalOrigin}${sectionPath}` });
  items.push({ name: current, url: null });
  return items;
}

function breadcrumbJsonLd(items, currentUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url ?? currentUrl
    }))
  };
}

/**
 * The listing JSON-LD, built from the allowlist. Unlike the older buildListingJsonLd it has NO street address and no
 * coordinates: city/country only, which is also what the page shows for an approximate location.
 */
function propertyJsonLd(property, canonicalUrl, title, description, images) {
  const price = property.purchasePrice ?? property.coldRent ?? property.warmRent;
  const offers = price != null && property.currencyCode
    ? {
        '@type': 'Offer',
        price,
        priceCurrency: String(property.currencyCode).trim().slice(0, 3),
        ...(property.listingType === 'ForSale' ? { businessFunction: 'http://purl.org/goodrelations/v1#Sell' } : {}),
        ...(property.listingType === 'ForRent' ? { businessFunction: 'http://purl.org/goodrelations/v1#LeaseOut' } : {})
      }
    : null;
  const city = cleanText(property.city, 120);
  const country = typeof property.countryCode === 'string' && /^[A-Za-z]{2}$/.test(property.countryCode) ? property.countryCode.toUpperCase() : null;
  const address = city || country
    ? { '@type': 'PostalAddress', ...(city ? { addressLocality: city } : {}), ...(country ? { addressCountry: country } : {}) }
    : null;
  return {
    '@context': 'https://schema.org',
    '@type': 'RealEstateListing',
    name: title,
    url: canonicalUrl,
    ...(description ? { description } : {}),
    ...(images.length ? { image: images } : {}),
    ...(address ? { address } : {}),
    ...(offers ? { offers } : {})
  };
}

/**
 * One snapshot from one public API record, or null when the record has no usable title.
 * @returns {{ lang, dir, locale, title, description, canonicalUrl, image, h1, bodyHtml, jsonLd: object[] } | null}
 */
export function buildSnapshot(kind, data, { canonicalUrl, canonicalOrigin, lang = 'ar' } = {}) {
  if (!data || typeof data !== 'object' || !canonicalUrl || !canonicalOrigin) return null;
  const language = resolveShareLanguage(lang);
  const labels = LABELS[language];

  let title;
  let summary = '';
  let description = '';
  let images = [];
  let sectionLabel = null;
  let sectionPath = null;
  let extra = null;

  switch (kind) {
    case 'property':
      title = cleanText(data.title, MAX_TITLE_LENGTH);
      summary = buildSummary(data, language);
      description = cleanText(data.description, MAX_DESCRIPTION_LENGTH);
      images = imageList([data.mainImageUrl, ...(Array.isArray(data.imageUrls) ? data.imageUrls : [])]);
      sectionLabel = labels.properties;
      sectionPath = '/properties';
      break;
    case 'short-stay': {
      title = cleanText(data.title, MAX_TITLE_LENGTH);
      summary = cleanText(data.city, 120);
      description = cleanText(data.description, MAX_DESCRIPTION_LENGTH);
      images = imageList(Array.isArray(data.photoUrls) ? data.photoUrls : []);
      sectionLabel = labels.shortStay;
      sectionPath = '/short-stay';
      break;
    }
    case 'investment':
      // No amounts, returns, terms or risk: this is a regulated-sounding offer; the snapshot only names and describes it.
      title = cleanText(data.title, MAX_TITLE_LENGTH);
      summary = cleanText(data.propertyCity, 120);
      description = cleanText(data.shortDescription || data.description, MAX_DESCRIPTION_LENGTH);
      images = imageList([data.propertyMainImageUrl]);
      sectionLabel = labels.investments;
      sectionPath = '/investments';
      break;
    case 'office': {
      title = cleanText(data.name, MAX_TITLE_LENGTH);
      const city = cleanText(data.city, 120);
      summary = city;
      description = cleanText(data.description, MAX_DESCRIPTION_LENGTH);
      images = imageList([data.coverImageUrl, data.logoUrl]);
      sectionLabel = labels.offices;
      sectionPath = '/offices';
      extra = { city };
      break;
    }
    default:
      return null;
  }

  if (!title) return null;

  const metaDescription = clip(description || summary || title, MAX_META_DESCRIPTION_LENGTH);
  const crumbs = breadcrumb(canonicalOrigin, labels, sectionLabel, sectionPath, title);
  const jsonLd = [];
  if (kind === 'property') {
    jsonLd.push(propertyJsonLd(data, canonicalUrl, title, description, images));
  } else if (kind === 'office') {
    const country = typeof data.countryCode === 'string' && /^[A-Za-z]{2}$/.test(data.countryCode) ? data.countryCode.toUpperCase() : null;
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'RealEstateAgent',
      name: title,
      url: canonicalUrl,
      ...(description ? { description } : {}),
      ...(images.length ? { image: images[0] } : {}),
      ...(extra.city || country
        ? { address: { '@type': 'PostalAddress', ...(extra.city ? { addressLocality: extra.city } : {}), ...(country ? { addressCountry: country } : {}) } }
        : {})
    });
  }
  jsonLd.push(breadcrumbJsonLd(crumbs, canonicalUrl));

  const crumbHtml = crumbs
    .map(item => (item.url ? `<li style="${STYLE.crumb}"><a href="${escapeHtml(item.url)}" style="${STYLE.link}">${escapeHtml(item.name)}</a></li>` : `<li style="${STYLE.crumb}">${escapeHtml(item.name)}</li>`))
    .join('');
  const imageHtml = images
    .map((url, index) => `<li style="${STYLE.photo}"><img src="${escapeHtml(url)}" alt="${escapeHtml(`${title} — ${labels.photo} ${index + 1}`)}" loading="lazy" style="${STYLE.img}"></li>`)
    .join('');

  // A fixed, full-viewport layer BEFORE <app-root> (see injectSnapshot), not content inside it: Angular empties <app-root> as
  // soon as it boots, which left a white frame and a layout shift on slow phones. The app now renders underneath and
  // SeoSnapshotHandoffService lifts the layer once the routed page has drawn. Visible to everyone, never chosen by user agent.
  const bodyHtml =
    `<div id="seo-snapshot" data-snapshot="${kind}" data-path="${escapeHtml(snapshotPath(canonicalUrl))}" style="${STYLE.layer}">` +
    `<main style="${STYLE.main}">` +
    `<nav aria-label="breadcrumb" style="${STYLE.nav}"><ol style="${STYLE.crumbs}">${crumbHtml}</ol></nav>` +
    `<h1 style="${STYLE.h1}">${escapeHtml(title)}</h1>` +
    (summary ? `<p style="${STYLE.p}">${escapeHtml(summary)}</p>` : '') +
    (description ? `<p style="${STYLE.p}">${escapeHtml(description)}</p>` : '') +
    (imageHtml ? `<ul style="${STYLE.photos}">${imageHtml}</ul>` : '') +
    `</main></div>`;

  return {
    lang: language,
    dir: labels.dir,
    locale: labels.locale,
    siteName: labels.site,
    title,
    description: metaDescription,
    canonicalUrl,
    image: images[0] ?? null,
    h1: title,
    bodyHtml,
    jsonLd
  };
}

// Every layout-affecting property of the layer is INLINE and in absolute units. The app's global stylesheet and web fonts
// arrive a second or two after the HTML on a slow phone; any element that relied on them (h1/p/ul margins, rem sizes, the
// webfont) was restyled while visible and jumped (Deploy Preview of PR #411: CLS ~0.26, a 26 px jump of the photo and a 34 px
// shift of the breadcrumb at ~2.3 s). Inline styles beat the app's element selectors, px does not follow `html{font-size}`,
// and the font stack names no web font, so nothing about the layer can change when the app's CSS loads.
const FONT = "font-family:system-ui,-apple-system,'Segoe UI','Noto Sans Arabic','Noto Naskh Arabic',Tahoma,Arial,sans-serif";
const STYLE = {
  layer: `position:fixed;inset:0;z-index:2147483000;overflow:auto;box-sizing:border-box;margin:0;padding:0;background:#fff;color:#111;${FONT};font-size:16px;line-height:28px;font-weight:400;-webkit-text-size-adjust:100%`,
  main: 'display:block;box-sizing:border-box;max-width:960px;margin:0 auto;padding:16px',
  nav: 'display:block;margin:0 0 8px;padding:0',
  crumbs: 'display:flex;flex-wrap:wrap;gap:12px;list-style:none;margin:0;padding:0;font-size:14px;line-height:22px',
  crumb: 'display:block;margin:0;padding:0',
  link: 'color:#0b57d0;font:inherit;text-decoration:underline',
  h1: 'display:block;margin:0 0 12px;padding:0;font-size:24px;line-height:34px;font-weight:700',
  p: 'display:block;margin:0 0 12px;padding:0;font-size:16px;line-height:28px;font-weight:400',
  photos: 'display:block;list-style:none;margin:0;padding:0',
  photo: 'display:block;margin:0 0 12px;padding:0',
  img: 'display:block;box-sizing:border-box;width:100%;max-width:100%;height:auto;aspect-ratio:4/3;object-fit:cover;margin:0;padding:0;border:0;background:#eee'
};

/** The path part of the canonical URL: what the app's router must land on for the snapshot to describe the page it draws. */
function snapshotPath(canonicalUrl) {
  try {
    return new URL(canonicalUrl).pathname;
  } catch {
    return '';
  }
}

function setTag(html, pattern, tag) {
  return pattern.test(html) ? html.replace(pattern, () => tag) : html.replace('</head>', () => `${tag}\n</head>`);
}

/**
 * Puts a snapshot into the SPA shell: the head tags it owns are replaced (or added), the JSON-LD is appended, and the
 * body goes in a fixed layer in front of <app-root>. Returns null when the shell does not look like the app shell, so the caller serves it as is.
 */
export function injectSnapshot(shellHtml, snapshot) {
  if (typeof shellHtml !== 'string' || !snapshot) return null;
  if (!shellHtml.includes('<app-root></app-root>') || !shellHtml.includes('</head>')) return null;

  const t = escapeHtml(`${snapshot.title} | ${snapshot.siteName}`);
  const d = escapeHtml(snapshot.description);
  const u = escapeHtml(snapshot.canonicalUrl);
  let html = shellHtml;

  html = html.replace(/<html[^>]*>/, () => `<html lang="${snapshot.lang}" dir="${snapshot.dir}">`);
  html = setTag(html, /<title>[\s\S]*?<\/title>/, `<title>${t}</title>`);
  html = setTag(html, /<meta\s+name="description"[^>]*>/, `<meta name="description" content="${d}">`);
  html = setTag(html, /<meta\s+property="og:title"[^>]*>/, `<meta property="og:title" content="${t}">`);
  html = setTag(html, /<meta\s+property="og:description"[^>]*>/, `<meta property="og:description" content="${d}">`);
  html = setTag(html, /<meta\s+property="og:site_name"[^>]*>/, `<meta property="og:site_name" content="${escapeHtml(snapshot.siteName)}">`);
  if (snapshot.image) {
    html = setTag(html, /<meta\s+property="og:image"[^>]*>/, `<meta property="og:image" content="${escapeHtml(snapshot.image)}">`);
  }
  html = setTag(html, /<link\s+rel="canonical"[^>]*>/, `<link rel="canonical" href="${u}">`);
  html = setTag(html, /<meta\s+property="og:url"[^>]*>/, `<meta property="og:url" content="${u}">`);
  html = setTag(html, /<meta\s+property="og:locale"[^>]*>/, `<meta property="og:locale" content="${snapshot.locale}">`);

  const jsonLdTags = snapshot.jsonLd
    .map(entry => `<script type="application/ld+json" data-snapshot="1">${JSON.stringify(entry).replace(/</g, '\\u003c')}</script>`)
    .join('\n');
  html = html.replace('</head>', () => `${jsonLdTags}\n</head>`);
  // <app-root> stays EMPTY and untouched: Angular boots into it and draws underneath the layer.
  html = html.replace('<app-root></app-root>', () => `${snapshot.bodyHtml}<app-root></app-root>`);
  return html;
}
