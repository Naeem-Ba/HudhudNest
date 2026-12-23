// Runs the repository's own Caddy snippets + the real edge service + a mock API on loopback and checks the behaviour the migration promises.
// Needs a Caddy 2.10.x binary (CADDY_BIN or `caddy` on PATH); without one every test here is skipped, and says so.
// No network, no server, no secret: the "API" is deploy/web/tests/support/mock-api.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { caddyAvailable, startStack } from './support/stack.mjs';
import { request, rawValues } from './support/http.mjs';

const skip = caddyAvailable() ? false : 'no Caddy binary (set CADDY_BIN)';
const ID = '11111111-1111-4111-8111-111111111111';
const FB = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
const GB = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
const CHROME = 'Mozilla/5.0 Chrome/130';
let s;
const get = (path, opts) => request(s.ports.pub, 'GET', path, opts);
const apiLast = async (port) => JSON.parse((await request(port, 'GET', '/__last')).body);
const apiMode = (port, v) => request(port, 'GET', `/__mode?v=${v}`);

before(async () => { if (!skip) s = await startStack(); });
after(() => s?.stop());

test('auth proxy: cookies, CSRF header, body and Authorization reach the API untouched; two Set-Cookie headers stay separate', { skip }, async () => {
  const r = await request(s.ports.pub, 'POST', '/api/auth/login', { headers: { 'content-type': 'application/json', cookie: 'hn_session=1; refresh_token=abc', 'x-xsrf-token': 'tok', authorization: 'Bearer SECRET-TOKEN-VALUE' }, body: '{"email":"a@b.c"}' });
  assert.equal(r.status, 200);
  const cookies = rawValues(r, 'set-cookie');
  assert.equal(cookies.length, 2, JSON.stringify(cookies));
  assert.match(cookies[0], /^refresh_token=RT_TEST; Path=\/api\/auth; HttpOnly; Secure; SameSite=None; Partitioned; Expires=Wed, 30 Dec 2026 10:00:00 GMT$/);
  assert.ok(!/domain=/i.test(cookies[0]));
  assert.match(cookies[1], /^hn_session=1; Path=\/; Secure; SameSite=Lax/);
  const seen = await apiLast(s.ports.apiProd);
  assert.equal(seen.body, '{"email":"a@b.c"}');
  assert.ok(seen.headers.cookie.includes('refresh_token=abc'));
  assert.equal(seen.headers['x-xsrf-token'], 'tok');
  assert.equal(seen.headers.authorization, 'Bearer SECRET-TOKEN-VALUE');
});

test('forwarded headers: client-sent X-Forwarded-For, X-HN-Client-IP and X-HN-Edge-Secret never reach the API', { skip }, async () => {
  await request(s.ports.pub, 'POST', '/api/auth/login', { headers: { 'x-forwarded-for': '6.6.6.6', 'x-forwarded-host': 'evil.example', 'x-hn-client-ip': '7.7.7.7', 'x-hn-edge-secret': 'spoofed-spoofed-spoofed-spoofed-spoofed', 'content-type': 'application/json' }, body: '{}' });
  const seen = await apiLast(s.ports.apiProd);
  assert.equal(seen.headers['x-hn-client-ip'], undefined);
  assert.equal(seen.headers['x-hn-edge-secret'], undefined);
  assert.equal(seen.headers['x-forwarded-for'], '127.0.0.1', 'Caddy replaces a client-sent X-Forwarded-For with the real peer');
  assert.ok(!String(seen.headers['x-forwarded-host']).includes('evil.example'));
  assert.equal(typeof seen.headers['x-forwarded-proto'], 'string');
  assert.equal(seen.headers.host, '127.0.0.1', 'the API sees its own host name, not hudhudnest.com');
});

test('csrf-token and other /api/auth/* paths are proxied; any other /api/* path is a real 404, never the app shell', { skip }, async () => {
  const c = await get('/api/security/csrf-token');
  assert.equal(c.status, 200);
  assert.match(rawValues(c, 'set-cookie').join('|'), /Antiforgery/);
  assert.equal(c.headers['cache-control'], 'no-cache, no-store');
  assert.equal(c.headers['strict-transport-security'], undefined, 'the API sends its own HSTS; the proxy adds none');
  assert.equal(JSON.parse((await get('/api/auth/anything')).body).echo, '/api/auth/anything');
  assert.equal((await get('/api/other')).status, 404);
});

test('API down: the failure is relayed as an error status (never a 200 shell)', { skip }, async () => {
  await apiMode(s.ports.apiProd, 'down');
  try { assert.ok([502, 503].includes((await request(s.ports.pub, 'POST', '/api/auth/login', { body: '{}' })).status)); }
  finally { await apiMode(s.ports.apiProd, 'ok'); }
});

test('static: shell, hashed asset, honest 404s, no Netlify control files, no Server header', { skip }, async () => {
  const shell = await get('/properties');
  assert.equal(shell.status, 200);
  assert.match(shell.body, /<app-root/);
  assert.equal(shell.headers['cache-control'], 'public,max-age=0,must-revalidate');
  assert.equal(shell.headers['x-frame-options'], 'DENY');
  assert.equal(shell.headers['x-content-type-options'], 'nosniff');
  assert.equal(shell.headers.server, undefined);
  const asset = await get('/main-AB12cd34.js');
  assert.equal(asset.headers['cache-control'], 'public,max-age=31536000,immutable');
  for (const p of ['/missing.js', '/missing.png', '/.well-known/nothing.json', '/llms.txt', '/feed.xml', '/_headers', '/_redirects', '/api/unknown']) {
    const r = await get(p);
    assert.equal(r.status, 404, p);
    assert.match(r.body, /not found/, `${p} serves the 404 page`);
  }
  for (const p of ['/..%2f..%2fetc%2fpasswd', '/%2e%2e/%2e%2e/etc/passwd', '/.git/config', '/.env', '/package.json']) {
    const r = await get(p);
    assert.ok([200, 400, 404].includes(r.status), `${p} -> ${r.status}`);
    assert.ok(!/root:x:|\[core\]|DATABASE_URL/.test(r.body), p);
  }
  assert.equal((await request(s.ports.pub, 'HEAD', '/robots.txt')).body, '');
});

test('compression: gzip and zstd are offered, brotli is not, and a plain GET is never answered 206', { skip }, async () => {
  const gz = await get('/main-AB12cd34.js', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(gz.status, 200);
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.match(zlib.gunzipSync(gz.buf).toString(), /console\.log/);
  const zs = await get('/main-AB12cd34.js', { headers: { 'accept-encoding': 'zstd' } });
  assert.equal(zs.status, 200);
  assert.equal(zs.headers['content-encoding'], 'zstd');
  const br = await get('/main-AB12cd34.js', { headers: { 'accept-encoding': 'br' } });
  assert.equal(br.status, 200);
  assert.equal(br.headers['content-encoding'], undefined, 'brotli is not offered (owner decision 11)');
  assert.equal((await get('/robots.txt')).status, 200);
  assert.equal((await get('/robots.txt', { headers: { range: 'bytes=0-9' } })).status, 206, 'only an explicit Range request is partial');
});

test('legacy redirects keep the query string, like Netlify', { skip }, async () => {
  const cases = [
    ['/home?x=1&y=2', '/?x=1&y=2'], ['/home', '/'], ['/wohnungen?q=1', '/properties?q=1'], ['/wohnungen', '/properties'],
    ['/wohnungen/abc?q=1', '/properties/abc?q=1'], ['/wohnungen/abc', '/properties/abc'], ['/agencies/a/b?z=1', '/offices/a/b?z=1'],
    ['/agencies', '/offices'], ['/imprint?x=1', '/impressum?x=1'], ['/imprint', '/impressum'], ['/datenschutz', '/privacy-policy?lang=de'],
    ['/download/releases', 'https://github.com/Naeem-Ba/HudhudNest-Releases/releases']
  ];
  for (const [from, to] of cases) {
    const r = await get(from);
    assert.equal(r.headers.location, to, from);
    assert.ok([301, 302].includes(r.status), from);
  }
  const www = await get('/properties?x=1', { host: 'www.hudhudnest.com' });
  assert.equal(www.status, 301);
  assert.equal(www.headers.location, 'https://hudhudnest.com/properties?x=1');
});

test('survey pages and the download page are served from their static files', { skip }, async () => {
  assert.match((await get('/survey/offices')).body, /offices survey/);
  assert.match((await get('/survey/users/')).body, /users survey/);
});

test('generated headers: CSP report-only once, security headers once, private paths noindex, public pages not', { skip }, async () => {
  const r = await get('/properties/edit/abc', { headers: { 'user-agent': CHROME } });
  assert.equal(r.headers['x-robots-tag'], 'noindex, nofollow');
  // Netlify answers the bare path of a trailing-/* rule with the header too (measured on the live site); so must Caddy
  for (const bare of ['/admin', '/provider', '/auth', '/checkout', '/users', '/newsletter', '/admin/users']) {
    assert.equal((await get(bare, { headers: { 'user-agent': CHROME } })).headers['x-robots-tag'], 'noindex, nofollow', bare);
  }
  assert.equal((await get('/valuation', { headers: { 'user-agent': CHROME } })).headers['x-robots-tag'], undefined, '/valuation is public by design');
  const home = await get('/properties', { headers: { 'user-agent': CHROME } });
  assert.equal(home.headers['x-robots-tag'], undefined, 'Production pages are indexable');
  assert.ok(home.headers['content-security-policy-report-only'].includes("default-src 'self'"));
  assert.equal(rawValues(home, 'content-security-policy-report-only').length, 1);
  assert.equal(rawValues(home, 'strict-transport-security').length, 1);
  assert.equal(home.headers['strict-transport-security'], 'max-age=31536000');
});

test('Staging: whole site noindex, its CSP names only the Staging API, and its auth proxy reaches only the Staging API', { skip }, async () => {
  const r = await get('/', { host: 'staging.hudhudnest.com' });
  assert.equal(r.status, 200);
  assert.equal(r.headers['x-robots-tag'], 'noindex, nofollow');
  const csp = r.headers['content-security-policy-report-only'];
  assert.ok(csp.includes('staging-api.hudhudnest.com') && !csp.includes('https://api.hudhudnest.com'));
  await request(s.ports.pub, 'GET', '/api/auth/probe-staging', { host: 'staging.hudhudnest.com' });
  assert.equal((await apiLast(s.ports.apiStg)).path, '/api/auth/probe-staging');
  await request(s.ports.pub, 'GET', '/api/auth/probe-prod');
  assert.equal((await apiLast(s.ports.apiProd)).path, '/api/auth/probe-prod');
  assert.notEqual((await apiLast(s.ports.apiStg)).path, '/api/auth/probe-prod', 'a production request never reaches the Staging API');
  const sm = await get('/sitemap.xml', { host: 'staging.hudhudnest.com' });
  assert.match(sm.headers['x-robots-tag'] ?? '', /noindex/);
  assert.ok(!sm.body.includes('/properties/'), 'Staging never advertises listings');
});

test('edge functions through Caddy: /geo, /sitemap.xml, crawler previews, normal visitors, missing listings', { skip }, async () => {
  const geo = await get('/geo', { headers: { 'x-forwarded-for': '5.9.9.9' } });
  assert.equal(geo.status, 200);
  assert.equal(geo.headers['cache-control'], 'private, no-store');
  assert.equal(geo.headers['access-control-allow-origin'], '*');
  assert.equal(geo.headers['x-content-type-options'], 'nosniff');
  assert.equal(JSON.parse(geo.body).country, null, 'no country database configured: documented fallback, and a spoofed X-Forwarded-For is not believed');
  assert.equal((await request(s.ports.pub, 'OPTIONS', '/geo', { headers: { origin: 'https://localhost', 'access-control-request-method': 'GET' } })).status, 204);
  const post = await request(s.ports.pub, 'POST', '/geo', { body: '{}' });
  assert.equal(post.status, 405);
  const sm = await get('/sitemap.xml');
  assert.equal(sm.status, 200);
  assert.match(sm.headers['content-type'], /application\/xml/);
  assert.ok(sm.body.includes(`/properties/${ID}`) && sm.body.includes('/offices/demo-office'));
  const prev = await get(`/properties/${ID}`, { headers: { 'user-agent': FB } });
  assert.equal(prev.status, 200);
  assert.ok(/og:title/.test(prev.body) && prev.body.includes(`https://hudhudnest.com/properties/${ID}`));
  const evil = await get(`/properties/${ID}`, { host: 'evil.example', headers: { 'user-agent': FB, 'x-forwarded-host': 'evil.example' } });
  assert.ok(!evil.body.includes('evil.example'), 'a forged Host cannot change the canonical origin');
  const human = await get(`/properties/${ID}`, { headers: { 'user-agent': CHROME } });
  assert.ok(human.status === 200 && /<app-root/.test(human.body) && !human.headers['x-seo-snapshot'], 'SEO snapshot stays off');
  assert.equal(rawValues(human, 'strict-transport-security').length, 1);
  const gone = await get('/properties/22222222-2222-4222-8222-222222222222', { headers: { 'user-agent': GB } });
  assert.equal(gone.status, 404);
  assert.equal((await get('/properties/22222222-2222-4222-8222-222222222222', { headers: { 'user-agent': CHROME } })).status, 200);
});

test('download: /download is the static page; /download/android redirects to the approved APK from the release snippet', { skip }, async () => {
  const page = await get('/download');
  assert.equal(page.status, 200);
  assert.match(page.body, /release:version/);
  const apk = await get('/download/android');
  assert.equal(apk.status, 302);
  assert.equal(apk.headers.location, 'https://github.com/Naeem-Ba/HudhudNest-Releases/releases/download/v9.9.9/HudhudNest-9.9.9.apk');
});

test('no web access log: visitor IPs, query strings and access_token values never reach Caddy or edge logs', { skip }, async () => {
  await get('/notificationHub?id=abc&access_token=SECRET-ACCESS-TOKEN-123', { headers: { authorization: 'Bearer SECRET-BEARER', cookie: 'refresh_token=SECRET-COOKIE', 'x-forwarded-for': '203.0.113.9' } });
  await get('/geo', { headers: { 'x-forwarded-for': '198.51.100.7' } });
  await request(s.ports.pub, 'GET', '/api/auth/x?access_token=SECRET-ACCESS-TOKEN-123', { headers: { authorization: 'Bearer SECRET-BEARER' } });
  await apiMode(s.ports.apiProd, 'down');
  try { await request(s.ports.pub, 'GET', '/api/auth/y?access_token=SECRET-ACCESS-TOKEN-123', { headers: { authorization: 'Bearer SECRET-BEARER', cookie: 'refresh_token=SECRET-COOKIE' } }); }
  finally { await apiMode(s.ports.apiProd, 'ok'); }
  await new Promise((r) => setTimeout(r, 300));
  for (const [name, text] of Object.entries(s.logs)) {
    assert.ok(!/SECRET-ACCESS-TOKEN-123|SECRET-BEARER|SECRET-COOKIE|203\.0\.113\.9|198\.51\.100\.7/.test(text), `${name} log leaked a secret or an address`);
  }
  assert.ok(!/"logger":"http\.log\.access/.test(s.logs.caddy), 'the web sites write no access log');
});

test('edge container down: listing pages fail open to the app, sitemap answers 503 + Retry-After, download keeps its static answers, other pages unaffected', { skip }, async () => {
  s.stop('edgeProd');
  await new Promise((r) => setTimeout(r, 500));
  const fo = await get(`/properties/${ID}`, { headers: { 'user-agent': FB } });
  assert.ok(fo.status === 200 && /<app-root/.test(fo.body) && fo.headers['content-security-policy-report-only']);
  const sm = await get('/sitemap.xml');
  assert.equal(sm.status, 503);
  assert.equal(sm.headers['retry-after'], '300');
  assert.equal((await get('/download')).status, 200);
  assert.match((await get('/download')).body, /release:version/);
  const apk = await get('/download/android');
  assert.equal(apk.status, 302, 'static redirect, like Netlify bypass');
  assert.match(apk.headers.location, /HudhudNest-9\.9\.9\.apk$/);
  assert.equal((await get('/offices')).status, 200);
  assert.equal((await get('/geo')).status, 502, 'the app treats any /geo failure as "country unknown"');
});
