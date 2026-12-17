// =============================================================
// netlify/edge-functions/sitemap.mjs
//
// Serves a real, dynamic /sitemap.xml listing every currently-published property plus the
// site's static public pages, so Google/Bing have an efficient discovery path instead of
// relying solely on internal links and crawl budget.
//
// WHY AN EDGE FUNCTION (not a static file, not a build-time-generated one): this app is a pure
// client-side SPA with no server (see social-crawler-meta.mjs's header for why), and property
// listings change far more often than deploys happen -- a sitemap baked in at build time would
// go stale (new listings missing, sold/expired ones still listed) between deploys. Running at
// the edge keeps it live without needing a backend endpoint change: it reuses the same public,
// already-filtered GET /api/properties the Angular app itself calls, which already returns only
// published, unexpired listings (see PropertyRepository.ApplyFilter on the backend) -- this
// function trusts that same rule rather than re-implementing "is this property public" here.
//
// PRODUCTION-ONLY: a sitemap actively helps crawlers find content, which is exactly what a
// Staging/preview/local deploy must never do (see generate-robots.mjs's identical policy for
// robots.txt). SITE_URL is the same Netlify environment variable already configured per branch
// for the Angular build (tools/generate-env.mjs) -- no new variable to manage -- and this
// function only ever serves the real sitemap when it equals the one real production origin, or
// when the request itself was made to the production hostname (so a missing or build-only-scoped
// SITE_URL can no longer silently blank the sitemap).
//
// SCALE: paginates three public lists (properties, short-stay listings, investment projects) at the
// backend's own max page size (100), each with a 50,000-URL hard cap, and the file as a whole is cut at
// the sitemap protocol's own per-file limit of 50,000 URLs -- see fetchAllPublishedProperties in
// ./lib/sitemap.mjs.
// A backend outage mid-fetch degrades to whatever pages were already gathered (the answer is then cached for
// 5 minutes and carries x-sitemap-degraded); only when ALL four lists fail does it answer 503 + Retry-After.
//
// VERIFICATION NOTE (documented, not hidden): same caveat as social-crawler-meta.mjs -- the
// pure logic (pagination, XML building, the Production gate) is covered by real, executable
// tests (./lib/sitemap.test.mjs, `node --test netlify/edge-functions/lib`), but the Deno/Netlify
// runtime glue itself (Netlify.env.get, real edge routing) could not be exercised end-to-end in
// this sandbox (no Deno/Netlify CLI available). Verify with `netlify dev` or a deploy preview --
// `curl https://<preview-url>/sitemap.xml` -- and validate the result before relying on it in
// production.
// =============================================================

import {
  PRODUCTION_SITE_URL,
  isProductionSiteUrl,
  isProductionRequestUrl,
  buildSitemapXml,
  buildEmptySitemapXml,
  buildStaticUrlEntries,
  buildPropertyUrlEntries,
  buildShortStayUrlEntries,
  buildInvestmentUrlEntries,
  buildOfficeUrlEntries,
  OFFICE_DIRECTORY_PAGE_SIZE,
  fetchAllPublishedProperties
} from './lib/sitemap.mjs';

const DEFAULT_API_BASE_URL = 'https://api.hudhudnest.com/api';
// Per request, so the worst case of one source is (pages x 8 s); the four sources run in parallel.
const SOURCE_TIMEOUT_MS = 8000;

export default async (request) => {
  const configuredSiteUrl = (Netlify.env.get('SITE_URL') || '').replace(/\/+$/, '');
  // Production if SITE_URL says so OR the request really hit the production host -- see
  // isProductionRequestUrl for why SITE_URL alone is not a reliable signal at runtime.
  const isProduction =
    isProductionSiteUrl(configuredSiteUrl) || (request ? isProductionRequestUrl(request.url) : false);
  const siteUrl = isProduction ? PRODUCTION_SITE_URL : configuredSiteUrl;

  if (!isProduction) {
    return new Response(buildEmptySitemapXml(), {
      status: 200,
      headers: {
        'content-type': 'application/xml; charset=utf-8',
        'x-robots-tag': 'noindex',
        'cache-control': 'public, max-age=3600'
      }
    });
  }

  const apiBaseUrl = (Netlify.env.get('API_URL') || DEFAULT_API_BASE_URL).replace(/\/+$/, '');

  // Each list is fetched independently: if one endpoint is down or rate-limited the others still
  // make it into the sitemap (fetchAllPublishedProperties keeps whatever pages it already has).
  // Every request has its own timeout (S-08): a hung API must not hang the sitemap until the platform kills it.
  const failedSources = [];
  const fetchList = (name, path, options) =>
    fetchAllPublishedProperties(async (page, pageSize) => {
      const response = await fetch(`${apiBaseUrl}${path}?page=${page}&pageSize=${pageSize}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS)
      });
      if (!response.ok) {
        throw new Error(`${path} page ${page} responded ${response.status}`);
      }
      return response.json();
    }, {
      ...options,
      onError: () => {
        if (!failedSources.includes(name)) failedSources.push(name);
      }
    });

  const [properties, shortStayListings, investmentProjects, offices] = await Promise.all([
    fetchList('properties', '/properties'),
    fetchList('short-stay', '/short-stay/listings'),
    fetchList('investments', '/investments/projects'),
    // The directory refuses a page larger than its own maximum, so it is walked at that size.
    fetchList('offices', '/agencies', { pageSize: OFFICE_DIRECTORY_PAGE_SIZE, maxPages: 1000 })
  ]);

  // Nothing at all could be read: the API is down. There is no durable "last known good" copy to serve (and a
  // made-up one would be worse), so say so honestly. A 503 tells crawlers to come back; a static-pages-only 200
  // cached for an hour would tell them the listings are gone.
  if (failedSources.length === 4) {
    return new Response('Sitemap temporarily unavailable', {
      status: 503,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'retry-after': '300',
        'cache-control': 'no-store'
      }
    });
  }

  const xml = buildSitemapXml([
    ...buildStaticUrlEntries(siteUrl),
    ...buildPropertyUrlEntries(siteUrl, properties),
    ...buildShortStayUrlEntries(siteUrl, shortStayListings),
    ...buildInvestmentUrlEntries(siteUrl, investmentProjects),
    ...buildOfficeUrlEntries(siteUrl, offices)
  ]);

  const degraded = failedSources.length > 0;
  return new Response(xml, {
    status: 200,
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      // A healthy answer: an hour is plenty fresh for a sitemap -- crawlers re-fetch it on their own schedule
      // anyway -- and keeps a burst of crawler hits from repeatedly re-walking every page of the backend's
      // listing. A degraded one (some list failed) is valid but incomplete, so it is cached only briefly and says
      // which lists are missing.
      'cache-control': degraded ? 'public, max-age=300' : 'public, max-age=3600',
      ...(degraded ? { 'x-sitemap-degraded': failedSources.join(',') } : {})
    }
  });
};

export const config = {
  path: '/sitemap.xml'
};
