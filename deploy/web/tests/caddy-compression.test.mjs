// Compression and Range behaviour of the repository's Caddy snippets on the real Caddy 2.10.x (CADDY_BIN). The first migration draft used
// `precompressed`, which answered a plain GET with 206 on Caddy 2.10.2; these tests pin the behaviour that replaced it (`encode zstd gzip`).
// A real Chromium (when one is installed) loads the page and its script through the same Caddy, negotiating the encoding itself.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { existsSync } from 'node:fs';
import { caddyAvailable, startStack } from './support/stack.mjs';
import { request } from './support/http.mjs';

const skip = caddyAvailable() ? false : 'no Caddy binary (set CADDY_BIN)';
const JS = '/main-AB12cd34.js';
let s; let original;
const get = (path, headers = {}, method = 'GET') => request(s.ports.pub, method, path, { headers });
before(async () => { if (!skip) { s = await startStack(); original = (await get(JS, { 'accept-encoding': 'identity' })).buf; } });
after(() => s?.stop());

test('200: identity, gzip and zstd bodies decode to the same bytes; Content-Length matches the bytes sent; the ETag differs per encoding; Vary is set', { skip }, async () => {
  const id = await get(JS, { 'accept-encoding': 'identity' });
  assert.equal(id.status, 200);
  assert.equal(id.headers['content-encoding'], undefined);
  assert.equal(Number(id.headers['content-length']), id.buf.length);
  const gz = await get(JS, { 'accept-encoding': 'gzip' });
  const zs = await get(JS, { 'accept-encoding': 'zstd' });
  for (const r of [gz, zs]) { assert.equal(r.status, 200); assert.equal(Number(r.headers['content-length']), r.buf.length); assert.match(r.headers.vary, /Accept-Encoding/i); }
  assert.deepEqual(zlib.gunzipSync(gz.buf), original);
  if (typeof zlib.zstdDecompressSync === 'function') assert.deepEqual(zlib.zstdDecompressSync(zs.buf), original); // Node >= 22.15; older Node only checks the header
  assert.equal(new Set([id.headers.etag, gz.headers.etag, zs.headers.etag]).size, 3, 'each representation has its own ETag');
  assert.ok(gz.buf.length < id.buf.length && zs.buf.length < id.buf.length);
});

test('a browser-style Accept-Encoding (gzip, deflate, br, zstd) never gets brotli and never gets 206', { skip }, async () => {
  const r = await get(JS, { 'accept-encoding': 'gzip, deflate, br, zstd' });
  assert.equal(r.status, 200);
  assert.ok(['zstd', 'gzip'].includes(r.headers['content-encoding']), r.headers['content-encoding']);
  assert.equal(r.headers['content-range'], undefined);
});

test('Range: always 206 with identity bytes, a correct Content-Range and Content-Length, even when the client also accepts gzip', { skip }, async () => {
  for (const [range, from, to] of [['bytes=0-99', 0, 99], ['bytes=10-19', 10, 19], ['bytes=-50', original.length - 50, original.length - 1], [`bytes=${original.length - 5}-`, original.length - 5, original.length - 1]]) {
    for (const ae of ['identity', 'gzip', 'gzip, deflate, br, zstd']) {
      const r = await get(JS, { 'accept-encoding': ae, range });
      assert.equal(r.status, 206, `${range} / ${ae}`);
      assert.equal(r.headers['content-range'], `bytes ${from}-${to}/${original.length}`);
      assert.equal(Number(r.headers['content-length']), to - from + 1);
      assert.equal(r.headers['content-encoding'], undefined, 'a partial answer is never compressed');
      assert.deepEqual(r.buf, original.subarray(from, to + 1));
    }
  }
});

test('Range edge cases: beyond the end is 416 with the total size; If-Range with the current ETag honours the range', { skip }, async () => {
  const beyond = await get(JS, { 'accept-encoding': 'identity', range: 'bytes=999999-' });
  assert.equal(beyond.status, 416);
  assert.equal(beyond.headers['content-range'], `bytes */${original.length}`);
  const etag = (await get(JS, { 'accept-encoding': 'identity' })).headers.etag;
  const ok = await get(JS, { 'accept-encoding': 'identity', range: 'bytes=0-9', 'if-range': etag });
  assert.equal(ok.status, 206);
  const stale = await get(JS, { 'accept-encoding': 'identity', range: 'bytes=0-9', 'if-range': '"something-else"' });
  assert.equal(stale.status, 200, 'a stale validator falls back to the whole file');
  assert.deepEqual(stale.buf, original);
});

test('conditional requests: 304 by ETag and by date, without a body', { skip }, async () => {
  const first = await get(JS, { 'accept-encoding': 'identity' });
  const byTag = await get(JS, { 'accept-encoding': 'identity', 'if-none-match': first.headers.etag });
  assert.equal(byTag.status, 304); assert.equal(byTag.buf.length, 0);
  const byDate = await get(JS, { 'accept-encoding': 'identity', 'if-modified-since': first.headers['last-modified'] });
  assert.equal(byDate.status, 304);
});

test('HEAD: 200 and no body (Caddy 2.10.2 reports the Content-Length of an empty gzip body for HEAD + gzip: known, harmless, not relied on)', { skip }, async () => {
  const h = await get(JS, { 'accept-encoding': 'gzip' }, 'HEAD');
  assert.equal(h.status, 200); assert.equal(h.buf.length, 0);
  const plain = await get(JS, { 'accept-encoding': 'identity' }, 'HEAD');
  assert.equal(Number(plain.headers['content-length']), original.length, 'identity HEAD reports the true length');
});

test('a real Chromium loads the page and runs its script through Caddy with the encoding it negotiates itself', { skip }, async (t) => {
  let chromium;
  try { ({ chromium } = await import('playwright')); } catch { return t.skip('playwright is not installed'); }
  const exe = ['/opt/pw-browsers/chromium', process.env.CHROME_PATH].find((p) => p && existsSync(p));
  let browser;
  try { browser = await chromium.launch({ headless: true, executablePath: exe, args: [`--host-resolver-rules=MAP hudhudnest.com 127.0.0.1`, '--no-sandbox'] }); }
  catch (e) { return t.skip(`no Chromium to launch: ${String(e.message).split('\n')[0]}`); }
  try {
    const page = await browser.newPage();
    const logs = []; page.on('console', (m) => logs.push(m.text()));
    let jsHeaders;
    page.on('response', (r) => { if (r.url().endsWith(JS)) jsHeaders = { status: r.status(), headers: r.headers() }; });
    await page.goto(`http://hudhudnest.com:${s.ports.pub}/`, { waitUntil: 'load' });
    assert.ok(logs.includes('app'), `the script ran (console: ${JSON.stringify(logs)})`);
    assert.equal(jsHeaders.status, 200);
    assert.ok(['zstd', 'gzip'].includes(jsHeaders.headers['content-encoding']), `negotiated ${jsHeaders.headers['content-encoding']}`);
    const missing = await page.goto(`http://hudhudnest.com:${s.ports.pub}/missing-chunk-12345.js`);
    assert.equal(missing.status(), 404, 'a missing asset is a real 404, not the app shell');
    const route = await page.goto(`http://hudhudnest.com:${s.ports.pub}/properties/some-route`);
    assert.equal(route.status(), 200, 'a deep link answers the app shell (SPA fallback)');
  } finally { await browser.close(); }
});
