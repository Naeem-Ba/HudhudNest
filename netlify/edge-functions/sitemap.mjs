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
// SCALE: reads four public lists (properties, short-stay listings, investment projects, offices) page by page at
// the backend's own page size, each against the server's own totalCount.
// COMPLETE OR NOT AT ALL: a 200 sitemap is either freshly and completely read, or an earlier complete one kept in
// the memory of this edge isolate (<= 24 h, best effort, `x-sitemap-stale`); when neither exists the answer is
// 503 + Retry-After, never a sitemap built from the lists that happened to work. A crawler reads a URL missing
// from a 200 sitemap as "removed". All the logic and its tests are in ./lib/sitemap.mjs (createSitemapService).
//
// VERIFICATION NOTE (documented, not hidden): same caveat as social-crawler-meta.mjs -- the
// pure logic (pagination, XML building, the Production gate) is covered by real, executable
// tests (./lib/sitemap.test.mjs, `node --test netlify/edge-functions/lib`), but the Deno/Netlify
// runtime glue itself (Netlify.env.get, real edge routing) could not be exercised end-to-end in
// this sandbox (no Deno/Netlify CLI available). Verify with `netlify dev` or a deploy preview --
// `curl https://<preview-url>/sitemap.xml` -- and validate the result before relying on it in
// production.
// =============================================================

import { createSitemapService } from './lib/sitemap.mjs';

// One service per isolate: its memory is the "last complete sitemap" cushion described above.
const serveSitemap = createSitemapService();

export default request =>
  serveSitemap({ request, getEnv: key => Netlify.env.get(key) });

export const config = {
  path: '/sitemap.xml'
};
