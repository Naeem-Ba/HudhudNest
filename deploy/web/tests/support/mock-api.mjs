// Mock API for the local web-deploy tests (no real API, no secrets). Records the headers of the last request it saw so the tests can check
// what Caddy and the edge container forward. Started on a port the test chooses.
import http from 'node:http';
const PORT = Number(process.env.PORT ?? 0);
let last = null; let mode = 'ok';
const ID = '11111111-1111-4111-8111-111111111111';
const json = (res, status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers }); res.end(JSON.stringify(body)); };
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__last') return json(res, 200, last);
  if (url.pathname === '/__mode') { mode = url.searchParams.get('v') ?? 'ok'; return json(res, 200, { mode }); }
  const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
    last = { method: req.method, path: url.pathname, host: req.headers.host, headers: req.headers, body: Buffer.concat(chunks).toString('utf8').slice(0, 200) };
    if (mode === 'down') { res.writeHead(503); return res.end(); }
    const p = url.pathname;
    if (p === '/api/auth/login' && req.method === 'POST')
      return json(res, 200, { ok: true }, { 'set-cookie': [
        'refresh_token=RT_TEST; Path=/api/auth; HttpOnly; Secure; SameSite=None; Partitioned; Expires=Wed, 30 Dec 2026 10:00:00 GMT',
        'hn_session=1; Path=/; Secure; SameSite=Lax; Expires=Wed, 30 Dec 2026 10:00:00 GMT' ] });
    if (p === '/api/security/csrf-token') return json(res, 200, { token: 'T' }, { 'set-cookie': '.AspNetCore.Antiforgery.x=AF; Path=/; Secure; HttpOnly; SameSite=None', 'cache-control': 'no-cache, no-store' });
    if (p.startsWith('/api/auth/')) return json(res, 200, { echo: p });
    if (p === '/api/properties') return json(res, 200, { items: [{ id: ID, updatedAt: '2026-12-01T10:00:00Z' }], totalCount: 1 });
    if (p === `/api/properties/${ID}`) return json(res, 200, { id: ID, title: 'Test flat', description: 'A flat', city: 'Damascus', price: 1000, currency: 'USD', images: [] });
    if (p.startsWith('/api/properties/')) return json(res, 404, { message: 'not found' });
    if (p === '/api/short-stay/listings' || p === '/api/investments/projects') return json(res, 200, { items: [], totalCount: 0 });
    if (p === '/api/agencies') return json(res, 200, { items: [{ slug: 'demo-office' }], totalCount: 1 });
    if (p === '/api/offers/active') { res.writeHead(204); return res.end(); }
    json(res, 404, { message: 'not found' });
  });
}).listen(PORT, '127.0.0.1', function () { console.log(`mock api on ${this.address().port}`); });
