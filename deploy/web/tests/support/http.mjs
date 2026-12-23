import http from 'node:http';

/** Raw HTTP request to 127.0.0.1:<port> with an explicit Host header. Resolves with status, headers, rawHeaders and body (Buffer). */
export function request(port, method, path, { host = 'hudhudnest.com', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: { host, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, raw: res.rawHeaders, buf, body: buf.toString('utf8') });
      });
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

export const rawValues = (res, name) => res.raw.reduce((acc, v, i, a) => (i % 2 === 0 && v.toLowerCase() === name.toLowerCase() ? [...acc, a[i + 1]] : acc), []);
