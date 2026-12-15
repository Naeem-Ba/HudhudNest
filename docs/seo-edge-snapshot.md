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
