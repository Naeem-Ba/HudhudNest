# Edge snapshot (SEO audit S-04)

`netlify/edge-functions/social-crawler-meta.mjs` can put a record's real content into the SPA shell before Angular boots,
for `/properties/:id`, `/offices/:slug`, `/short-stay/:id` and `/investments/:id`. Pure logic: `lib/listing-snapshot.mjs`.

**It is OFF.** Set `SEO_SNAPSHOT=on` in the Netlify environment (per context) to enable it; unset or any other value = off.
Turning it off again is the rollback; no deploy of code is needed.

What it does: GET the public API record (2 s timeout) -> allowlisted fields -> `<title>`, description, canonical, og tags, JSON-LD
and an H1/summary/description/photos/breadcrumb block inside `<app-root>` (Angular replaces it on boot).
What it never does: read the User-Agent (same bytes for everyone), copy unknown fields, print coordinates, street, ids, owner names,
e-mail, phone, licence number, or investment amounts/returns. A timeout, 4xx other than 404, 5xx or an unexpected shell serves the
normal SPA; an API 404 serves the SPA with a real 404 status.

Check on a Deploy Preview before enabling in Production:
1. `curl -s https://<preview>/properties/<id> | grep -c 'data-snapshot="property"'` -> 1, and `x-seo-snapshot: property` in `curl -sI`.
2. The same request with `-A "Googlebot/2.1"` returns the identical body (`diff`).
3. `curl -s -o /dev/null -w '%{http_code}' https://<preview>/properties/00000000-0000-0000-0000-000000000000` -> 404.
4. Open the page in a browser: the app renders normally; no console errors; Lighthouse/LCP not worse than before.
5. Watch API 429s. With `EDGE_PROXY_SECRET` set (the same secret the auth proxy uses, equal to the API's `EdgeProxy__SharedSecret`) the snapshot call carries the visitor's address, so the public-read limiter counts each visitor separately. Without the secret the limiter sees only Netlify's addresses and one busy minute can exhaust the shared bucket (the page then simply falls back to the normal app shell).

## Release-readiness review (2026-12-21)

Proven locally (production build + the real edge entrypoint + synthetic API, `node --test`, headless Chromium): with the snapshot on, the page
has exactly one RealEstateListing, one BreadcrumbList and one canonical after Angular boots, no console errors, and leaving the page removes the
listing JSON-LD. Not provable locally: Netlify routing, `context.next()` on the CDN, CDN caching of edge responses, `EDGE_PROXY_SECRET` against a real API.

Behaviour worth knowing before the first Deploy Preview:
- The function already runs for every request under `/properties/*`, `/offices/*`, `/short-stay/*`, `/investments/*` (and `/landing`); the snapshot only adds
  one API GET per detail-page view, for visitors and bots alike. A property GET is served from the API's 60 s output cache; the other three were not checked.
- Nothing is cached by the function: every answer is as fresh as the API (at most about a minute for a property). The response carries no ETag/Last-Modified of the shell.
- Failure policy: API timeout (2 s), 4xx other than 404, 429, 5xx, redirects, malformed or wrongly typed fields, or an unexpected shell all serve the normal app with 200.
  Only a definitive API 404 gives a 404 (with the app's own not-found page). An unforeseen exception in the snapshot path also falls back to the normal app.
- Without `EDGE_PROXY_SECRET` (32+ characters, equal to the API's `EdgeProxy__SharedSecret`) every snapshot call comes from Netlify's addresses and shares the API's
  120 requests/minute `public-read` bucket; over that the snapshot silently disappears (429 falls back to the normal app). The secret is optional, not enforced.
- A visitor sees the snapshot's plain, unstyled block for the moment before Angular boots (instead of an empty page). Check it on a throttled phone on the Preview.

## Deploy Preview setup (2026-12-22)

The snapshot is switched on only in the Netlify "Deploy Previews" context so it can be tested before Production sees it:

- `SEO_SNAPSHOT=on` is set for Deploy Previews only. Production and Branch deploys stay empty, so a `main` branch deploy runs without the snapshot and can be used as the comparison baseline.
- `API_URL` for Deploy Previews points to the Staging API (never Production).
- `EDGE_PROXY_SECRET` for Deploy Previews, if set, equals the Staging API's `EdgeProxy__SharedSecret`.
- Check a preview with `<preview-url>/build-info.json`: `netlifyContext` is `deploy-preview` and `apiUrl` is the Staging API.
- Production stays off until the preview results are reviewed and approved separately.
