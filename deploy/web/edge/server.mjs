// One small Node 22 process that runs the UNCHANGED Netlify edge functions
// (netlify/edge-functions/*.mjs + lib/*) behind Caddy. It provides the three things those files take from the Netlify runtime:
//   Netlify.env.get(name)   -> process.env
//   context.ip / context.geo -> client IP from Caddy's X-Forwarded-For (this port is never published) / local country database
//   context.next()          -> the static answer for the same path from Caddy's internal listener (same headers, redirects, SPA fallback)
// It logs method, path (no query), status and duration only: never headers, cookies, query strings or IP addresses.
// Its port is never published: only Caddy reaches it, and Caddy replaces any client-sent X-Forwarded-For with the real peer address.
import http from 'node:http';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';

const PORT = Number(process.env.PORT ?? 3000);
const EDGE_DIR = process.env.EDGE_DIR ?? '/app/edge-functions';
const STATIC_ORIGIN = (process.env.STATIC_ORIGIN ?? 'http://caddy:8081').replace(/\/+$/, '');
const SKIP = new Set((process.env.EDGE_SKIP ?? 'auth-proxy').split(',').filter(Boolean));
const GEO_DB = process.env.GEO_DB_PATH ?? '';
// Hosts the site is really served on. The edge functions build canonical URLs from the request host (as they do on Netlify,
// where only attached domains ever arrive), so anything else is replaced by the first entry instead of being believed.
const ALLOWED_HOSTS = (process.env.ALLOWED_HOSTS ?? 'hudhudnest.com,www.hudhudnest.com').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);

globalThis.Netlify = { env: { get: (name) => process.env[name] } };

let geoReader = null;
async function loadGeo() {
  if (!GEO_DB) return;
  try {
    const { default: maxmind } = await import('maxmind');
    geoReader = await maxmind.open(GEO_DB);
    console.log(JSON.stringify({ t: new Date().toISOString(), msg: 'geo database loaded' }));
  } catch (e) {
    console.log(JSON.stringify({ t: new Date().toISOString(), msg: 'geo database unavailable, /geo answers country:null', err: String(e?.message ?? e).slice(0, 120) }));
  }
}

function matcher(pattern) {
  if (pattern.endsWith('/*')) { const base = pattern.slice(0, -2); return (p) => p === base || p.startsWith(base + '/'); }
  return (p) => p === pattern;
}

const functions = [];
async function loadFunctions() {
  for (const file of readdirSync(EDGE_DIR).filter((f) => f.endsWith('.mjs')).sort()) {
    const name = file.replace(/\.mjs$/, '');
    if (SKIP.has(name)) continue;
    const mod = await import(pathToFileURL(join(EDGE_DIR, file)).href);
    const paths = [].concat(mod.config?.path ?? []);
    functions.push({ name, handler: mod.default, matches: paths.map(matcher), onError: mod.config?.onError });
  }
  console.log(JSON.stringify({ t: new Date().toISOString(), msg: 'edge functions loaded', functions: functions.map((f) => f.name) }));
}

const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection']);
function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return xff.length ? xff[xff.length - 1] : req.socket.remoteAddress;
}
function toRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] ?? 'https').split(',')[0].trim();
  const asked = String(req.headers.host ?? '').trim().toLowerCase();
  const host = ALLOWED_HOSTS.includes(asked) ? asked : ALLOWED_HOSTS[0];
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined && !HOP.has(k)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  return new Request(`${proto}://${host}${req.url}`, { method: req.method, headers, body: hasBody ? Readable.toWeb(req) : undefined, duplex: hasBody ? 'half' : undefined });
}
function makeContext(req, url) {
  const ip = clientIp(req);
  const context = {
    ip,
    next: async () => {
      const headers = { 'accept-encoding': 'identity' };
      for (const h of ['accept', 'accept-language', 'user-agent']) if (req.headers[h]) headers[h] = String(req.headers[h]);
      return fetch(STATIC_ORIGIN + url.pathname + url.search, { method: req.method === 'HEAD' ? 'HEAD' : 'GET', headers, redirect: 'manual', signal: AbortSignal.timeout(10000) });
    }
  };
  if (geoReader && url.pathname === '/geo') {
    try { const code = geoReader.get(ip)?.country?.iso_code; if (code) context.geo = { country: { code } }; } catch { /* unknown address: no country */ }
  }
  return context;
}
async function send(res, response, method) {
  const headers = {};
  for (const [k, v] of response.headers) if (!HOP.has(k) && k !== 'set-cookie') headers[k] = v;
  const cookies = response.headers.getSetCookie?.() ?? [];
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(response.status, response.statusText || undefined, headers);
  if (method === 'HEAD' || !response.body) return res.end();
  Readable.fromWeb(response.body).on('error', () => res.destroy()).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, 'http://x');
  let status = 0;
  try {
    if (url.pathname === '/__health') { status = 200; res.writeHead(200, { 'content-type': 'text/plain' }); return void res.end('ok'); }
    const fn = functions.find((f) => f.matches.some((m) => m(url.pathname)));
    const context = makeContext(req, url);
    let response;
    if (!fn) response = await context.next();
    else {
      try { response = await fn.handler(toRequest(req), context); }
      catch {
        // An unexpected exception inside a function (T04-08). Netlify answers 500 unless the function declares onError 'bypass' (download-latest does).
        // Listing pages (social-crawler-meta) deliberately fail open to the normal app, like the edge-container-down case in Caddy; /geo and
        // /sitemap.xml must not be answered with the HTML shell (an extension-less /geo would otherwise look like a 200).
        if (fn.onError === 'bypass' || fn.name === 'social-crawler-meta') response = await context.next();
        else response = new Response('Bad gateway', { status: 502, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
      }
      if (response === undefined) response = await context.next();
    }
    status = response.status;
    await send(res, response, req.method);
  } catch {
    status = 502; if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' }); res.end('Bad gateway');
  } finally {
    console.log(JSON.stringify({ t: new Date().toISOString(), m: req.method, p: url.pathname, s: status, ms: Date.now() - started }));
  }
});
server.headersTimeout = 10000; server.requestTimeout = 30000; server.keepAliveTimeout = 5000;
await Promise.all([loadFunctions(), loadGeo()]);
server.listen(PORT, process.env.BIND ?? '0.0.0.0', () => console.log(JSON.stringify({ t: new Date().toISOString(), msg: 'edge ready', port: PORT })));
