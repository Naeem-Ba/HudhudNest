// Starts the real moving parts on loopback ports for the Caddy/edge tests: mock API (production + Staging), the edge service
// (production + Staging instance), and a Caddy built from the repository's own snippets. Nothing here touches the network or a server.
// Caddy is found through CADDY_BIN (or `caddy` on PATH); without it the Caddy tests are skipped and say so.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeSite } from './fixture-site.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const REPO = join(here, '..', '..', '..', '..');
export const SNIPPETS = join(REPO, 'deploy', 'web', 'caddy', 'web.snippets.caddy');
const CADDY = process.env.CADDY_BIN || 'caddy';

export function caddyAvailable() {
  return spawnSync(CADDY, ['version'], { encoding: 'utf8' }).status === 0;
}

const freePort = () => new Promise((resolve) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

function waitFor(child, pattern, ms = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${pattern}`)), ms);
    const onData = (buf) => { if (pattern.test(String(buf))) { clearTimeout(timer); resolve(); } };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`exited ${code} before ${pattern}`)); });
  });
}

export const LOG_FILTER = join(REPO, 'deploy', 'web', 'caddy', 'global-log-filter.caddy');

// logFilter: put deploy/web/caddy/global-log-filter.caddy into the global options block, as the README asks for the real Caddyfile.
export async function startStack({ geoDb = '', logFilter = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hn-web-'));
  const ports = {};
  for (const k of ['pub', 'intProd', 'intStg', 'edgeProd', 'edgeStg', 'apiProd', 'apiStg']) ports[k] = await freePort();
  const prod = join(dir, 'frontend');
  const stg = join(dir, 'frontend-staging');
  writeSite(prod, { sha: 'a'.repeat(40), production: true });
  writeSite(stg, { sha: 'b'.repeat(40), production: false, apiUrl: 'https://staging-api.hudhudnest.com/api' });
  const caddyfile = join(dir, 'Caddyfile');
  const site = (root) => `${root}/current/public ${root}/headers.active.caddy ${root}/redirects.active.caddy`;
  const filter = logFilter ? readFileSync(LOG_FILTER, 'utf8').split('\n').filter((l) => !l.startsWith('#')).join('\n') : '';
  writeFileSync(caddyfile, `{
	auto_https off
	admin off
${filter}
}
import ${SNIPPETS}
http://hudhudnest.com:${ports.pub} {
	import hn_site ${site(prod)} 127.0.0.1:${ports.edgeProd} 127.0.0.1:${ports.apiProd}
}
http://www.hudhudnest.com:${ports.pub} {
	redir https://hudhudnest.com{uri} 301
}
http://staging.hudhudnest.com:${ports.pub} {
	header X-Robots-Tag "noindex, nofollow"
	import hn_site ${site(stg)} 127.0.0.1:${ports.edgeStg} 127.0.0.1:${ports.apiStg}
}
http://127.0.0.1:${ports.intProd} {
	import hn_internal ${site(prod)}
}
http://127.0.0.1:${ports.intStg} {
	import hn_internal ${site(stg)}
}
`);
  const children = {};
  const logs = { caddy: '', edgeProd: '', edgeStg: '', apiProd: '', apiStg: '' };
  const track = (name, child) => { children[name] = child; for (const s of [child.stdout, child.stderr]) s.on('data', (b) => { logs[name] += String(b); }); return child; };

  for (const [name, port] of [['apiProd', ports.apiProd], ['apiStg', ports.apiStg]]) {
    const c = track(name, spawn('node', [join(here, 'mock-api.mjs')], { env: { ...process.env, PORT: String(port) } }));
    await waitFor(c, /mock api on/);
  }
  const edgeEnv = (name) => ({
    ...process.env, PORT: String(ports[name]), BIND: '127.0.0.1', EDGE_DIR: join(REPO, 'netlify', 'edge-functions'),
    STATIC_ORIGIN: `http://127.0.0.1:${name === 'edgeProd' ? ports.intProd : ports.intStg}`,
    ALLOWED_HOSTS: name === 'edgeProd' ? 'hudhudnest.com,www.hudhudnest.com' : 'staging.hudhudnest.com',
    API_URL: `http://127.0.0.1:${name === 'edgeProd' ? ports.apiProd : ports.apiStg}/api`,
    SITE_URL: name === 'edgeProd' ? 'https://hudhudnest.com' : 'https://staging.hudhudnest.com',
    DOWNLOAD_ALWAYS_LATEST: 'false', GEO_DB_PATH: geoDb
  });
  for (const name of ['edgeProd', 'edgeStg']) {
    const c = track(name, spawn('node', [join(REPO, 'deploy', 'web', 'edge', 'server.mjs')], { env: edgeEnv(name), cwd: join(REPO, 'deploy', 'web', 'edge') }));
    await waitFor(c, /edge ready/);
  }
  const caddy = track('caddy', spawn(CADDY, ['run', '--config', caddyfile, '--adapter', 'caddyfile'], { env: { ...process.env, XDG_DATA_HOME: join(dir, 'data'), XDG_CONFIG_HOME: join(dir, 'cfg') } }));
  await waitFor(caddy, /serving initial configuration/);

  return {
    ports, dir, logs, children, prod, stg,
    stop(only) {
      for (const [name, c] of Object.entries(children)) if (!only || only === name) c.kill('SIGTERM');
      if (!only) rmSync(dir, { recursive: true, force: true });
    }
  };
}
