// The single list of URL paths that must never appear in a search result, and the two static
// artifacts derived from it: robots.txt `Disallow:` lines (tools/generate-robots.mjs) and an
// `X-Robots-Tag: noindex` response header per path (public/_headers, also written by that script).
//
// Why both: `Disallow` stops a well-behaved crawler FETCHING the URL, but it does not stop the URL
// being listed (URL only, no snippet) if something links to it -- and this app links to
// /auth/login from the navbar on every page. `noindex` is the directive that actually keeps a URL
// out of the index; a crawler only sees it if it can fetch the URL, so the header is the second
// layer for any crawler/path that ends up fetching one regardless (and a static header needs no
// JavaScript, unlike the per-page <meta name="robots"> the SPA can add at runtime).

// Every route in app.routes.ts that sits behind AuthGuard/AdminGuard/ProviderGuard, or that is
// otherwise not meant for a search result (auth flows, checkout). Keep in sync with
// app.routes.ts -- there is no single source of truth to derive this from automatically, since
// route guard membership isn't itself data the build can introspect.
//
// A path WITHOUT a trailing slash is a prefix in robots.txt (so '/messages' covers the inbox
// itself AND '/messages/:propertyId'); the SEO audit of 2026-10-03 found '/messages/' left the
// inbox URL itself unprotected, and /analytics, /language and /offline missing entirely.
export const PRIVATE_PATHS = [
  '/my-listings',
  '/my-agency',
  '/property-form',
  '/properties/edit/',
  '/favorites',
  '/saved-searches',
  '/notifications',
  '/visits',
  '/my-services',
  '/my-reports',
  '/my-requests',
  '/request/track',
  '/checkout/',
  '/payments',
  '/profile',
  '/settings',
  '/messages',
  '/analytics',
  '/admin/',
  '/admin-mfa',
  '/provider/',
  '/short-stay/bookings',
  '/short-stay/manage',
  '/investments/watchlist',
  '/search-requests',
  '/referrals',
  '/login',
  '/auth/',
  '/language',
  '/offline',
  '/not-authorized',
  // Never linked to directly (only reached via the '**' wildcard's client-side redirect) --
  // listed for the same reason as /not-authorized: a non-JS crawler fetching it raw sees no
  // per-page noindex meta tag (that's set by NotFoundPage at runtime), so robots.txt is its only
  // defense. This does NOT block crawling of the arbitrary dead URLs that redirect here --
  // Disallow matches the literal path a crawler requests, not the client-side destination a
  // redirect lands on.
  '/not-found',
  // Public profile pages show a person's name, photo and join date. They are public by design
  // (reachable from a listing), but are thin and personal -- not something to put in a search
  // index until the owner decides otherwise.
  '/users/',
  '/newsletter/',
  // One's own valuation request and the offices' answers; the request form itself (/valuation) stays public.
  // Listed here for robots.txt only: see PATHS_WITHOUT_HEADER for why no header is generated for it.
  '/valuation/'
];

/**
 * Paths in PRIVATE_PATHS that get a robots.txt `Disallow` but NO `X-Robots-Tag` header.
 *
 * '/valuation/': the personal result pages (/valuation/:id) sit behind AuthGuard (a visitor is sent to /auth/login),
 * are disallowed in robots.txt and set noindex themselves, while the request form (/valuation) is a public page that
 * may be indexed. A header rule `/valuation/*` cannot protect the subtree only: on Netlify a trailing `/*` also matches
 * the bare path (measured 2026-12-23: /valuation, /users and /newsletter all answered with the header), and a
 * `/valuation/:id` rule cannot be tried on a Deploy Preview (every non-Production build is noindex site-wide) and would be
 * copied as a literal path by the planned Caddy config. So the subtree is protected by the three layers above, not here.
 */
export const PATHS_WITHOUT_HEADER = ['/valuation/'];

/** Netlify `_headers` path patterns for one robots-style path: a prefix without a trailing slash
 *  needs both the exact path and everything below it; one with a trailing slash is just the
 *  subtree. */
export function headerPatternsFor(path) {
  return path.endsWith('/') ? [`${path}*`] : [path, `${path}/*`];
}

/**
 * @param paths the private paths (see PRIVATE_PATHS)
 * @param options.blockAll true for every deploy context except Production (SEO audit S-17, 2026-12-15): robots.txt
 *   `Disallow: /` alone does not keep a Staging / preview URL out of an index once something links to it, and a
 *   crawler that ignores robots.txt never sees it. A site-wide noindex header is the layer that does.
 */
export function buildHeadersFile(paths = PRIVATE_PATHS, { blockAll = false, csp = null } = {}) {
  const blocks = paths.filter(path => !PATHS_WITHOUT_HEADER.includes(path)).flatMap(headerPatternsFor).map(pattern => `${pattern}\n  X-Robots-Tag: noindex, nofollow\n`);
  if (blockAll) {
    blocks.unshift('/*\n  X-Robots-Tag: noindex, nofollow\n');
  }
  if (csp) {
    // Site-wide, per deploy context (see tools/lib/csp.mjs). Kept out of netlify.toml: Netlify merges both sources, so a
    // second copy there would still send the production policy (and its report-uri) from a preview.
    blocks.unshift(`/*\n  Content-Security-Policy-Report-Only: ${csp}\n`);
  }

  return (
    '# Generated by tools/generate-robots.mjs at build time from tools/lib/private-paths.mjs --\n' +
    '# edits here do not persist past the next build. Change PRIVATE_PATHS in that file instead.\n' +
    '# Static noindex for pages that must never be indexed; applies in every deploy context\n' +
    '# (these paths are private everywhere, unlike robots.txt/sitemap which differ per context).\n' +
    (blockAll ? '# NON-PRODUCTION build: the whole site is noindex (the first block below).\n' : '') +
    '\n' +
    blocks.join('\n')
  );
}
