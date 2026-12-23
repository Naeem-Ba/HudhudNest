// T04-07: error lines that Caddy writes for unhandled failures carry the full request URI and the visitor address. These tests run the real
// Caddy with the repository's snippets against a dead API and a broken release and read what Caddy actually logs.
// Needs a Caddy 2.10.x binary (CADDY_BIN); without one they are skipped and say so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { caddyAvailable, startStack } from './support/stack.mjs';
import { request } from './support/http.mjs';

const skip = caddyAvailable() ? false : 'no Caddy binary (set CADDY_BIN)';
const SECRETS = /SECRET-ACCESS-TOKEN|SECRET-BEARER|SECRET-COOKIE|203\.0\.113\.9/;
const headers = { authorization: 'Bearer SECRET-BEARER', cookie: 'refresh_token=SECRET-COOKIE', 'x-forwarded-for': '203.0.113.9' };
const settle = (ms = 700) => new Promise((r) => setTimeout(r, ms));
const errorLines = (log) => log.split('\n').filter((l) => /"level":"error"/.test(l));

async function failEverything(s, { removeNotFoundPage }) {
  s.stop('apiProd'); s.stop('edgeProd'); await settle(800);
  if (removeNotFoundPage) rmSync(`${s.prod}/current/public/404.html`, { force: true });
  const statuses = {};
  for (const p of ['/geo', '/api/auth/refresh', '/notfound-file.js', '/api/properties', '/sitemap.xml']) {
    statuses[p] = (await request(s.ports.pub, 'GET', `${p}?access_token=SECRET-ACCESS-TOKEN&k=v`, { headers })).status;
  }
  await settle();
  return statuses;
}

test('dead API and dead edge with a healthy release: nothing is logged with the request, and answers stay 5xx/404 as designed', { skip }, async () => {
  const s = await startStack();
  try {
    const st = await failEverything(s, { removeNotFoundPage: false });
    assert.deepEqual(st, { '/geo': 502, '/api/auth/refresh': 502, '/notfound-file.js': 404, '/api/properties': 404, '/sitemap.xml': 503 });
    assert.ok(!SECRETS.test(s.logs.caddy), 'no secret or address in the Caddy log');
    assert.equal(errorLines(s.logs.caddy).filter((l) => l.includes('"request"')).length, 0, 'no ERROR line carries a request');
  } finally { s.stop(); }
});

test('a release WITHOUT 404.html still answers a plain 404 (no second error), and the log stays clean', { skip }, async () => {
  const s = await startStack();
  try {
    const st = await failEverything(s, { removeNotFoundPage: true });
    assert.equal(st['/notfound-file.js'], 404);
    assert.equal(st['/api/properties'], 404);
    assert.ok(!SECRETS.test(s.logs.caddy), 'no secret or address in the Caddy log');
    assert.equal(errorLines(s.logs.caddy).filter((l) => l.includes('"request"')).length, 0);
  } finally { s.stop(); }
});

test('the default-logger filter holds for errors nothing handles (a site that has no handle_errors): token redacted, no address', { skip }, async () => {
  // Regression guard for the global block text itself: a bare reverse proxy to a dead upstream is the simplest unhandled error.
  const { spawn } = await import('node:child_process');
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { LOG_FILTER } = await import('./support/stack.mjs');
  const filter = readFileSync(LOG_FILTER, 'utf8').split('\n').filter((l) => !l.startsWith('#')).join('\n');
  const run = async (withFilter) => {
    const dir = mkdtempSync(join(tmpdir(), 'hn-log-'));
    const port = 20000 + Math.floor(Math.random() * 20000);
    writeFileSync(join(dir, 'Caddyfile'), `{\n\tauto_https off\n\tadmin off\n${withFilter ? filter : ''}\n}\nhttp://127.0.0.1:${port} {\n\treverse_proxy 127.0.0.1:1\n}\n`);
    const c = spawn(process.env.CADDY_BIN || 'caddy', ['run', '--config', join(dir, 'Caddyfile'), '--adapter', 'caddyfile'], { env: { ...process.env, XDG_DATA_HOME: join(dir, 'd'), XDG_CONFIG_HOME: join(dir, 'c') } });
    let log = ''; c.stdout.on('data', (b) => { log += b; }); c.stderr.on('data', (b) => { log += b; });
    await settle(1500);
    await fetch(`http://127.0.0.1:${port}/notificationHub?id=1&access_token=SECRET-ACCESS-TOKEN`, { headers: { authorization: 'Bearer SECRET-BEARER' } });
    await settle(500); c.kill('SIGTERM');
    return log;
  };
  const without = await run(false);
  assert.match(without, /SECRET-ACCESS-TOKEN/, 'baseline: without the filter the unhandled error line carries the token (this is the T04-07 leak)');
  const withIt = await run(true);
  assert.ok(!/SECRET-ACCESS-TOKEN/.test(withIt), 'with the filter the token is gone');
  assert.match(withIt, /access_token=REDACTED/);
  assert.ok(!/"remote_ip"|"client_ip"|"remote_port"/.test(withIt), 'visitor address removed');
});

test('T04-09: error answers (502 from a dead upstream, 503 sitemap, 404 page, plain-404 fallback) carry HSTS like normal answers', { skip }, async () => {
  const s = await startStack();
  try {
    s.stop('apiProd'); s.stop('edgeProd'); await settle(800);
    const seen = {};
    for (const p of ['/geo', '/sitemap.xml', '/notfound-file.js', '/api/auth/x']) seen[p] = await request(s.ports.pub, 'GET', p);
    assert.deepEqual(Object.values(seen).map((r) => r.status), [502, 503, 404, 502]);
    for (const [p, r] of Object.entries(seen)) assert.equal(r.headers['strict-transport-security'], 'max-age=31536000', `${p} (${r.status})`);
    rmSync(`${s.prod}/current/public/404.html`, { force: true });
    const plain = await request(s.ports.pub, 'GET', '/missing.js');
    assert.equal(plain.status, 404);
    assert.equal(plain.headers['strict-transport-security'], 'max-age=31536000', 'plain-404 fallback');
  } finally { s.stop(); }
});
