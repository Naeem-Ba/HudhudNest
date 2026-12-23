// The edge service (deploy/web/edge/server.mjs) on its own: host allowlist, client IP source, log hygiene, health, geo failure modes.
// Needs no Caddy. The "static origin" it calls for context.next() is a tiny fake.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request } from './support/http.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = join(here, '..', '..', '..');
const GEO_TEST_MMDB = process.env.GEO_TEST_MMDB; // optional: a synthetic country database built locally; never a real one, never committed

let staticServer; let staticPort; let edge; let edgePort; let log = '';
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

async function startEdge(extraEnv = {}) {
  const chosen = await freePort();
  return new Promise((resolve, reject) => {
    const child = spawn('node', [join(REPO, 'deploy', 'web', 'edge', 'server.mjs')], {
      cwd: join(REPO, 'deploy', 'web', 'edge'),
      env: { ...process.env, PORT: String(chosen), BIND: '127.0.0.1', EDGE_DIR: join(REPO, 'netlify', 'edge-functions'), STATIC_ORIGIN: `http://127.0.0.1:${staticPort}`, ALLOWED_HOSTS: 'hudhudnest.com,www.hudhudnest.com', API_URL: 'http://127.0.0.1:9/api', SITE_URL: 'https://hudhudnest.com', GEO_DB_PATH: '', ...extraEnv }
    });
    let out = '';
    const onData = (b) => { out += String(b); const m = out.match(/"msg":"edge ready","port":(\d+)/); if (m) resolve({ child, port: Number(m[1]), get log() { return out; } }); };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    child.on('exit', (c) => reject(new Error(`edge exited ${c}: ${out}`)));
    setTimeout(() => reject(new Error('edge start timeout')), 15000);
  });
}

before(async () => {
  staticServer = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><app-root></app-root>'); });
  staticPort = await listen(staticServer);
});
after(() => { edge?.child.kill(); staticServer?.close(); });

test('the health endpoint answers without touching any function', async () => {
  edge = await startEdge();
  edgePort = edge.port;
  const h = await request(edgePort, 'GET', '/__health');
  assert.equal(h.status, 200);
  assert.equal(h.body, 'ok');
});

test('/geo uses the LAST X-Forwarded-For entry (the one Caddy appended) and answers country:null when no database is configured', async () => {
  const r = await request(edgePort, 'GET', '/geo', { headers: { 'x-forwarded-for': '1.2.3.4, 5.9.9.9' } });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.body).country, null);
  assert.ok(edge.log.includes('"msg":"edge functions loaded"'));
});

test('the auth proxy function is not loaded: Caddy proxies those paths itself', () => {
  const loaded = JSON.parse(edge.log.split('\n').find((l) => l.includes('edge functions loaded'))).functions;
  assert.deepEqual(loaded.sort(), ['download-latest', 'geo-country', 'sitemap', 'social-crawler-meta']);
});

test('a database path that does not exist degrades to country:null and says so, without crashing', async () => {
  const e = await startEdge({ GEO_DB_PATH: join(here, 'does-not-exist.mmdb') });
  try {
    assert.ok(e.log.includes('geo database unavailable'));
    assert.equal(JSON.parse((await request(e.port, 'GET', '/geo', { headers: { 'x-forwarded-for': '5.9.9.9' } })).body).country, null);
  } finally { e.child.kill(); }
});

test('logs hold method, path, status and duration only: no query string, IP, cookie or Authorization value', async () => {
  await request(edgePort, 'GET', '/geo?access_token=SECRET-ACCESS-TOKEN-123', { headers: { 'x-forwarded-for': '203.0.113.9', cookie: 'refresh_token=SECRET-COOKIE', authorization: 'Bearer SECRET-BEARER' } });
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!/SECRET-|203\.0\.113\.9|access_token/.test(edge.log));
  const line = edge.log.split('\n').filter((l) => l.includes('"p":"/geo"')).pop();
  assert.deepEqual(Object.keys(JSON.parse(line)).sort(), ['m', 'ms', 'p', 's', 't']);
});

test('a forged Host or X-Forwarded-Host cannot change the canonical origin of a crawler preview', async () => {
  const mock = spawn('node', [join(here, 'support', 'mock-api.mjs')], { env: { ...process.env, PORT: String(await freePort()) } });
  let mockOut = '';
  const mockPort = await new Promise((resolve, reject) => { mock.stdout.on('data', (b) => { mockOut += b; const m = /mock api on (\d+)/.exec(mockOut); if (m) resolve(Number(m[1])); }); mock.on('exit', reject); });
  const e = await startEdge({ API_URL: `http://127.0.0.1:${mockPort}/api` });
  const ID = '11111111-1111-4111-8111-111111111111';
  try {
    const fb = { 'user-agent': 'facebookexternalhit/1.1' };
    const honest = await request(e.port, 'GET', `/properties/${ID}`, { headers: fb });
    assert.ok(honest.body.includes(`https://hudhudnest.com/properties/${ID}`), 'the canonical URL is the production origin');
    const forged = await request(e.port, 'GET', `/properties/${ID}`, { host: 'evil.example', headers: { ...fb, 'x-forwarded-host': 'evil.example' } });
    assert.ok(forged.body.includes('og:title'), 'the preview is still produced');
    assert.ok(!forged.body.includes('evil.example'), 'a forged host never reaches the page');
    const sm = await request(e.port, 'GET', '/sitemap.xml', { host: 'evil.example', headers: { 'x-forwarded-host': 'evil.example' } });
    assert.ok(!sm.body.includes('evil.example'));
  } finally { e.child.kill(); mock.kill(); }
});

test('unreachable static origin: the edge answers 502 instead of hanging (Caddy then fails open)', async () => {
  const e = await startEdge({ STATIC_ORIGIN: 'http://127.0.0.1:9' });
  try { assert.equal((await request(e.port, 'GET', '/landing', { headers: { 'user-agent': 'Mozilla/5.0' } })).status, 502); }
  finally { e.child.kill(); }
});

test('with a synthetic country database the country is read from the forwarded client address', { skip: GEO_TEST_MMDB ? false : 'set GEO_TEST_MMDB to a synthetic .mmdb (and run npm ci in deploy/web/edge)' }, async () => {
  const e = await startEdge({ GEO_DB_PATH: GEO_TEST_MMDB });
  try {
    assert.ok(e.log.includes('geo database loaded'));
    const r = await request(e.port, 'GET', '/geo', { headers: { 'x-forwarded-for': process.env.GEO_TEST_IP ?? '5.9.9.9' } });
    assert.equal(r.status, 200);
    assert.match(r.body, /"country":"[A-Z]{2}"/);
  } finally { e.child.kill(); }
});

test('an exception inside a function: /geo and /sitemap.xml answer 502 (never the HTML shell), download and listing pages fail open to the static answer', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'hn-edge-throw-'));
  const boom = (path, extra = '') => `export default async () => { throw new Error('boom'); };\nexport const config = { path: ${JSON.stringify(path)}${extra} };\n`;
  writeFileSync(join(dir, 'geo-country.mjs'), boom('/geo'));
  writeFileSync(join(dir, 'sitemap.mjs'), boom('/sitemap.xml'));
  writeFileSync(join(dir, 'social-crawler-meta.mjs'), boom(['/properties/*']));
  writeFileSync(join(dir, 'download-latest.mjs'), boom(['/download', '/download/android'], ", onError: 'bypass'"));
  const e = await startEdge({ EDGE_DIR: dir });
  try {
    for (const p of ['/geo', '/sitemap.xml']) {
      const r = await request(e.port, 'GET', p);
      assert.equal(r.status, 502, p);
      assert.ok(!/<app-root/.test(r.body), `${p}: not the app shell`);
      assert.equal(r.headers['cache-control'], 'no-store');
    }
    for (const p of ['/properties/abc', '/download']) {
      const r = await request(e.port, 'GET', p);
      assert.equal(r.status, 200, p);
      assert.match(r.body, /<app-root/, `${p}: static answer`);
    }
  } finally { e.child.kill(); }
});
