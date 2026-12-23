# Web frontend on the VPS (draft, nothing applied)

Status: **local implementation only (T03)**. Nothing in this folder is installed, enabled or deployed anywhere. Netlify still serves
`hudhudnest.com`. Applying any of it needs the owner's separate approval (see "What needs separate approval").

## Context, decision, rejected alternative, rollback (ENGINEERING_STANDARDS: architecture note)

- **Context.** Netlify Free is credit-limited (deploys, not traffic, drain it). The API already runs on the VPS behind Caddy. The site needs
  five Netlify edge functions: the auth proxy, `/geo`, `/sitemap.xml`, social-crawler meta (+ the dormant SEO snapshot) and `/download`.
- **Decision.** The existing Caddy serves the static Angular build from release folders (`current` symlink). `/api/auth*` and
  `/api/security/csrf-token` become a plain `reverse_proxy` (this replaces the auth-proxy function). The other four functions run **unchanged**
  inside **one** small Node 22 container (`edge/`) through a thin adapter. No CDN, no Nginx/Traefik, no SSR, no new paid service.
- **Rejected.** Rewriting the functions as Caddy config (logic duplication, loses 188 existing tests); a CDN (not needed until the Syria/Turkey
  latency check, G-PERF, says so); `file_server precompressed` for Brotli (Caddy 2.10.2 answers 206 to a plain GET with it).
- **Rollback.** Netlify stays in place and DNS stays at Netlify DNS until the owner switches records, so rolling back a cutover is a DNS change
  (Netlify's certificate renews only while DNS points at Netlify; the earlier plan puts the safe window at about 2027-01-20). Rolling back a *release*
  on the VPS is `rollback` in `scripts/web-deploy.sh` (a symlink switch).

## Layout

| Path | What it is |
|---|---|
| `edge/` | `server.mjs` adapter (Netlify runtime → Node), `package.json` + lock (one dependency, `maxmind` 5.1.1), `Dockerfile`, `Dockerfile.dockerignore` |
| `caddy/web.snippets.caddy` | shared snippets: `hn_headers`, `hn_static`, `hn_site`, `hn_internal` |
| `caddy/web.staging.caddy`, `caddy/web.production.caddy` | the site blocks. **Staging first**; production only after the owner approves the cutover |
| `compose/docker-compose.web.yml` | Compose **override** (second `-f` file) with `edge` and `edge-staging`; `edge.env.example` / `edge-staging.env.example` list names only |
| `scripts/web-deploy.sh` | forced-command deploy script, **disabled by default** (needs `/opt/hudhudnest/.web-deploy-enabled`), mode 0644 |
| `workflow-drafts/web-release.yml.draft` | a workflow draft that GitHub never reads (not under `.github/workflows`) |
| `tests/` | `npm run test:web-deploy` (Caddy tests need `CADDY_BIN`) |
| `../../tools/generate-caddy-headers.mjs` | turns the build's own `_headers`/`_redirects` into `headers.caddy` + `redirects.caddy` |

## How the headers stay in one place

`tools/generate-robots.mjs` already writes `public/_headers` from `tools/lib/csp.mjs` and `tools/lib/private-paths.mjs`, per deploy context.
`node tools/generate-caddy-headers.mjs dist/HudhudNest/browser/_headers dist/HudhudNest/browser/_redirects <dir>` converts that file (CSP
report-only, the noindex path list, the site-wide noindex of a non-production build) and the generated `/download/android` rule. It refuses any rule it
does not know, and `web-deploy.sh` re-checks the line shapes before Caddy reads a release. The fixed security/cache headers that Netlify takes from
`netlify.toml` are written once in `web.snippets.caddy` (`hn_headers`) and compared with `netlify.toml` by a test. The generated files travel **with the
release** (`releases/<sha>/headers.caddy`); they are never committed. When a release changes them, `web-deploy.sh` runs `caddy validate` and `caddy reload`
(never a restart) and restores the previous release if either fails.

## Using it later (owner-approved steps, in this order; none was done)

1. Merge into the API repo's `deploy/Caddyfile` **without editing the API site block**: add at the end `import /etc/caddy/web/web.snippets.caddy` and
   `import /etc/caddy/web/web.staging.caddy`. Imports must come **after** the global options block; the file's own `{$API_DOMAINS}` block and its
   `access_token` log filter stay untouched (a test validates the merge against the sibling checkout). Compose mounts the folder at `/etc/caddy/web`.
   **Also add the body of `caddy/global-log-filter.caddy` inside the global options block** (T04-07): the site-level filter only covers ACCESS lines,
   while Caddy's ERROR lines (an unhandled failure, for example the API container down during a deploy) go to the default logger with the full URI and
   the visitor's address. `tests/caddy-log-redaction.test.mjs` shows both the leak without the block and the redaction with it. The same gap exists today
   for the API site (a SignalR `?access_token=` request that fails is logged in full), so the block is worth applying to the API repo's Caddyfile even
   if the web move never happens; it is a change in the API repository and needs its own approval.
2. `docker compose -f docker-compose.yml -f docker-compose.web.yml config` first; Caddy then needs one recreate to see the new mounts and the `staging` network.
3. `init staging`, a Staging release (a **production-configuration** build with `CONTEXT=branch-deploy BRANCH=staging API_URL=https://staging-api.hudhudnest.com/api`,
   because a `staging` build skips the same-origin `/api` proxy), then the Staging tests. Production later, with `web.production.caddy`.
4. The sites write **no access log** (no IPs, no query strings); do not add a `log` block to them. Error answers cannot themselves fail (a release without
   `404.html` is refused by the deploy script, and the last-resort answer is a plain 404), so the unhandled-error path stays closed even before step 1.

## The deploy script, in one place (`scripts/web-deploy.sh`)

Commands: `init`, `release`, `rollback`, `recover` (per environment). Guarantees, each covered by `tests/deploy-script*.test.mjs`:

- The package is measured (compressed size, decompressed size, entry count) and listed **before** anything is unpacked; every check reads a file, never a
  pipe into `grep -q` (T04-01/02). A release must contain `public/index.html`, `404.html` and `build-info.json` whose commit, branch and API URL match the target.
- A `.pending` marker (previous release + its snippets) exists from just before the first switch until the new release has passed its smoke check. Any
  failure, TERM/HUP/INT/PIPE or SSH drop restores the previous release; after SIGKILL or a crash the next command restores it first (T04-03).
- Only releases that passed their smoke check are written to `.deployed-web`. Pruning keeps the live release and the newest five healthy ones and removes
  everything else, failed or interrupted releases included; rollback never targets a release it just rolled back from (T04-04).

Known limits, accepted for the first stage (T04-10, T04-11): the smoke check reads the internal static listener only, so after the first Staging
release and after every production release the owner checks the public site, `/api/auth` and the edge routes by hand (see the cutover plan); Caddy's
metrics port stays reachable from the `staging` network (public content and counters only; it can be bound to loopback later).

## Edge service

- Runs `netlify/edge-functions/{geo-country,sitemap,social-crawler-meta,download-latest}.mjs` unchanged; `auth-proxy` is not loaded.
- Node 22, non-root (`USER node`), read-only filesystem, `cap_drop: ALL`, `no-new-privileges`, memory/pids limits, internal healthcheck, port **not published**.
- Logs: method, path (no query), status, duration. Never IPs, cookies, Authorization or query strings (tested).
- Client IP comes from the last `X-Forwarded-For` entry, which Caddy sets to the real peer (no `trusted_proxies`, so a client-sent value is replaced).
  Host comes from an allow-list (`ALLOWED_HOSTS`); anything else is treated as the first entry, so a forged Host cannot reach a canonical URL.
- Failure modes (from the Netlify behaviour): edge down → listing pages serve the normal app (200), `/download` keeps its static page and redirect,
  `/sitemap.xml` answers 503 + `Retry-After: 300`, `/geo` answers 502 (the app treats it as "unknown country").

### `/geo` country database (decision pending, nothing adopted)

`GEO_DB_PATH` (default `/geo/country.mmdb`, mounted read-only from `./geo`) is supplied **by the owner later**; no database file is in Git and the container works
without one (`/geo` then answers `{"country":null}`, the documented fallback). The earlier recommendation, DB-IP Lite (CC BY 4.0), **requires an attribution link**.
Where that link would go (for example the privacy policy's third-party section or the site footer) and whether to accept the licence is a **legal/owner decision still open**;
this repository contains no legal text for it. Until it is decided, do not download or mount any database.

## Intentional differences from Netlify (kept from T02, plus T03 findings)

Missing `.well-known/*`, unknown `/api/*` and static-extension files answer 404 instead of the app shell; manifest and JS MIME types differ slightly; gzip/zstd instead of
Brotli (owner decision); `/api/auth*` now also forwards `Origin`/`User-Agent`; an API failure is relayed as the API's own 5xx instead of Netlify's JSON 502; `www` → apex 301 is done by
Caddy. Not yet verified: TLS issuance on the real host, Google sign-in, Safari/WebView flows, whether Caddy sees the real visitor IP behind Docker, the real country database, G-PERF.

## What needs separate approval (none done)

Pushing or opening a PR; creating the GitHub Environments/secrets/deploy key; any change on the VPS (compose, Caddy, folders, `.web-deploy-enabled`); DNS; the country database and its
attribution; the external changes listed in `docs/development/old-domain-retirement-2026-12.md`.
