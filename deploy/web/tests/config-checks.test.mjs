// Static checks on what T03 ships: Compose isolation, Caddy file hygiene, `caddy validate` of the real site files and of the merge with the API repo's
// Caddyfile, draft workflow safety, and "no secret, no database, no generated file in Git". Needs no server.
// Compose checks need `docker compose` (config only, no daemon); Caddy checks need a Caddy binary. Each is skipped, and says so, without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { caddyAvailable } from './support/stack.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = join(here, '..', '..', '..');
const WEB = join(REPO, 'deploy', 'web');
const read = (...p) => readFileSync(join(WEB, ...p), 'utf8');
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const webFiles = () => walk(WEB).map((f) => relative(REPO, f));
const code = (text) => text.replace(/^\s*#.*$/gm, '');

const composeAvailable = spawnSync('docker', ['compose', 'version']).status === 0;
const caddyOk = caddyAvailable();
const API_DEPLOY = join(REPO, '..', 'HudhudNestApi', 'deploy');

function composeConfig() {
  const dir = mkdtempSync(join(tmpdir(), 'hn-compose-'));
  // A stand-in for the API repo's deploy/docker-compose.yml: only what the override relies on (a caddy on the `edge` network with the frontend mount).
  writeFileSync(join(dir, 'docker-compose.yml'), `services:\n  caddy:\n    image: caddy:2.10.2-alpine\n    ports: ["80:80","443:443"]\n    volumes: ["./Caddyfile:/etc/caddy/Caddyfile:ro","./frontend:/srv/frontend:ro"]\n    networks: [edge]\n  api:\n    image: x\n    networks: [edge]\nnetworks:\n  edge: {}\n`);
  writeFileSync(join(dir, 'docker-compose.web.yml'), read('compose', 'docker-compose.web.yml'));
  const out = execFileSync('docker', ['compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.web.yml', 'config', '--format', 'json'], { cwd: dir, env: { ...process.env, EDGE_IMAGE: `ghcr.io/o/web-edge@sha256:${'a'.repeat(64)}` }, encoding: 'utf8' });
  return JSON.parse(out);
}

test('compose: the edge containers publish no port, drop every capability, run read-only without new privileges', { skip: !composeAvailable && 'no docker compose' }, () => {
  const { services } = composeConfig();
  for (const name of ['edge', 'edge-staging']) {
    const s = services[name];
    assert.equal(s.ports, undefined, `${name} must not publish a port`);
    assert.deepEqual(s.cap_drop, ['ALL']);
    assert.equal(s.read_only, true);
    assert.ok(s.security_opt.includes('no-new-privileges:true'));
    assert.ok(s.mem_limit && s.pids_limit);
    assert.match(s.image, /@sha256:[0-9a-f]{64}$/, 'the image is referenced by digest');
    assert.equal(s.volumes.filter((v) => v.type === 'bind').every((v) => v.read_only === true), true, 'bind mounts are read-only');
    assert.equal(s.privileged, undefined);
    assert.equal(s.network_mode, undefined);
  }
  assert.deepEqual(Object.keys(services.caddy.ports ?? []).length, 2, 'only Caddy publishes ports, and the override adds none');
});

test('compose: Staging and production are isolated: the Staging edge is on the staging network only, has its own origin, API and env file', { skip: !composeAvailable && 'no docker compose' }, () => {
  const { services } = composeConfig();
  assert.deepEqual(Object.keys(services.edge.networks), ['edge']);
  assert.deepEqual(Object.keys(services['edge-staging'].networks), ['staging']);
  assert.deepEqual(Object.keys(services.caddy.networks).sort(), ['edge', 'staging'], 'Caddy is the only service on both');
  assert.ok(!Object.keys(services.api.networks).includes('staging'));
  assert.equal(services.edge.environment.STATIC_ORIGIN, 'http://caddy:8081');
  assert.equal(services['edge-staging'].environment.STATIC_ORIGIN, 'http://caddy:8082');
  assert.match(services.edge.environment.API_URL, /^https:\/\/api\.hudhudnest\.com\//);
  assert.match(services['edge-staging'].environment.API_URL, /^https:\/\/staging-api\.hudhudnest\.com\//);
  const compose = read('compose', 'docker-compose.web.yml');
  assert.ok(compose.includes('path: ./edge.env') && compose.includes('path: ./edge-staging.env'), 'each edge has its own optional env file');
  for (const name of ['edge', 'edge-staging']) {
    assert.equal(services[name].environment.SEO_SNAPSHOT, undefined, 'the SEO snapshot stays off by default');
    assert.ok(!Object.keys(services[name].environment).some((k) => /SECRET|TOKEN|PASSWORD|KEY/i.test(k)), 'no secret in the compose file');
  }
});

test('compose: the override merges with the real API compose file when the sibling repository is present', { skip: (!composeAvailable || !existsSync(join(API_DEPLOY, 'docker-compose.yml'))) && 'no docker compose or no sibling HudhudNestApi checkout' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'hn-compose-real-'));
  writeFileSync(join(dir, 'docker-compose.yml'), readFileSync(join(API_DEPLOY, 'docker-compose.yml')));
  writeFileSync(join(dir, 'docker-compose.web.yml'), read('compose', 'docker-compose.web.yml'));
  writeFileSync(join(dir, 'api.env'), '');
  const out = execFileSync('docker', ['compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.web.yml', 'config', '--format', 'json'], { cwd: dir, env: { ...process.env, API_IMAGE: 'a', MIGRATOR_IMAGE: 'b', API_DOMAINS: 'x', EDGE_IMAGE: `ghcr.io/o/e@sha256:${'a'.repeat(64)}` }, encoding: 'utf8' });
  const { services } = JSON.parse(out);
  assert.ok(services.edge && services['edge-staging'] && services.api && services.caddy);
  assert.ok(!Object.keys(services.api.networks).includes('staging'), 'the API container is not reachable from the Staging network');
});

test('compose: EDGE_IMAGE is required (no floating default image)', { skip: !composeAvailable && 'no docker compose' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'hn-compose-'));
  writeFileSync(join(dir, 'docker-compose.yml'), 'services:\n  caddy:\n    image: x\n');
  writeFileSync(join(dir, 'docker-compose.web.yml'), read('compose', 'docker-compose.web.yml'));
  const env = { ...process.env }; delete env.EDGE_IMAGE;
  const r = spawnSync('docker', ['compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.web.yml', 'config'], { cwd: dir, env, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /EDGE_IMAGE/);
});

test('Caddy files: no access log, no precompressed/brotli, no trusted proxies, no catch-all site, named hosts only, no old domain', () => {
  const files = ['web.snippets.caddy', 'web.production.caddy', 'web.staging.caddy'].map((f) => [f, code(read('caddy', f))]);
  for (const [name, text] of files) {
    assert.ok(!/^\s*log\b/m.test(text), `${name}: a web site must not write an access log (a log block would need the access_token filter)`);
    assert.ok(!/precompressed/.test(text), `${name}: precompressed answers 206 in Caddy 2.10.2`);
    assert.ok(!/\bencode\b[^\n]*\bbr\b/.test(text), `${name}: no brotli`);
    assert.ok(!/trusted_proxies|client_ip_headers/.test(text), `${name}: no proxy trust is configured; Caddy must replace X-Forwarded-For`);
    assert.ok(!/^\s*(:80|:443|https?:\/\/:\d+|\*)\s*\{/m.test(text.replace(/^http:\/\/:808[12] \{/gm, '')), `${name}: no catch-all site address`);
  }
  const prod = files.find(([n]) => n === 'web.production.caddy')[1];
  const sites = [...prod.matchAll(/^([^\s#}][^\n{]*)\{/gm)].map((m) => m[1].trim());
  assert.deepEqual(sites, ['hudhudnest.com', 'www.hudhudnest.com', 'http://:8081']);
  assert.match(prod, /www\.hudhudnest\.com \{\s+header Strict-Transport-Security "max-age=31536000"\s+redir https:\/\/hudhudnest\.com\{uri\} 301/);
  const snippets = files.find(([n]) => n === 'web.snippets.caddy')[1];
  assert.match(snippets, /request_header -X-HN-Client-IP/);
  assert.match(snippets, /request_header -X-HN-Edge-Secret/);
  assert.match(snippets, /encode zstd gzip/);
  assert.ok(!/\/_headers|\/_redirects/.test(snippets.replace(/@meta path \/_headers \/_redirects/, '')), 'the Netlify control files are only ever mentioned to be hidden');
});

test('the internal listeners and the edge port are not published anywhere', () => {
  const compose = code(read('compose', 'docker-compose.web.yml'));
  assert.ok(!/^\s*ports:/m.test(compose));
  assert.ok(!/808[12]:|3000:/.test(compose));
});

const CADDY_SKIP = !caddyOk && 'no Caddy binary (set CADDY_BIN)';
function caddyValidate(caddyfile, dir) {
  // API_DOMAINS is what the API site block of the API repo's Caddyfile takes from the server's .env
  return spawnSync(process.env.CADDY_BIN || 'caddy', ['validate', '--config', caddyfile, '--adapter', 'caddyfile'], { encoding: 'utf8', env: { ...process.env, API_DOMAINS: 'api.example.test', XDG_DATA_HOME: join(dir, 'data'), XDG_CONFIG_HOME: join(dir, 'cfg') } });
}
function stageWeb(dir) {
  // copy the real files with the container paths pointed into a temp tree, create empty placeholders (what `init` does)
  mkdirSync(join(dir, 'web'), { recursive: true });
  for (const env of ['frontend', 'frontend-staging']) {
    mkdirSync(join(dir, env), { recursive: true });
    writeFileSync(join(dir, env, 'headers.active.caddy'), '# placeholder\n');
    writeFileSync(join(dir, env, 'redirects.active.caddy'), '# placeholder\n');
  }
  for (const f of ['web.snippets.caddy', 'web.production.caddy', 'web.staging.caddy']) {
    writeFileSync(join(dir, 'web', f), read('caddy', f).replaceAll('/srv/frontend-staging', join(dir, 'frontend-staging')).replaceAll('/srv/frontend', join(dir, 'frontend')));
  }
}

test('caddy validate: the production and Staging site files are valid (placeholder snippets, as right after `init`)', { skip: CADDY_SKIP }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'hn-caddy-')); stageWeb(dir);
  const cf = join(dir, 'Caddyfile');
  writeFileSync(cf, `import ${dir}/web/web.snippets.caddy\nimport ${dir}/web/web.staging.caddy\nimport ${dir}/web/web.production.caddy\n`);
  const r = caddyValidate(cf, dir);
  assert.equal(r.status, 0, r.stderr);
});

test('caddy validate: Staging alone is valid (the first thing to import)', { skip: CADDY_SKIP }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'hn-caddy-')); stageWeb(dir);
  const cf = join(dir, 'Caddyfile');
  writeFileSync(cf, `import ${dir}/web/web.snippets.caddy\nimport ${dir}/web/web.staging.caddy\n`);
  assert.equal(caddyValidate(cf, dir).status, 0);
});

test('caddy validate: the API repo Caddyfile plus the web imports is valid, and its access_token filter is still the only log block', { skip: (CADDY_SKIP || !existsSync(join(API_DEPLOY, 'Caddyfile'))) && (CADDY_SKIP || 'no sibling HudhudNestApi checkout') }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'hn-caddy-')); stageWeb(dir);
  const api = readFileSync(join(API_DEPLOY, 'Caddyfile'), 'utf8');
  const merged = `${api}\nimport ${dir}/web/web.snippets.caddy\nimport ${dir}/web/web.staging.caddy\nimport ${dir}/web/web.production.caddy\n`;
  const cf = join(dir, 'Caddyfile'); writeFileSync(cf, merged);
  const r = caddyValidate(cf, dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(api, /request>uri query[\s\S]*replace access_token REDACTED/, 'the API site keeps the SignalR access_token redaction');
});

test('draft workflow: not under .github/workflows, manual only, one concurrency group per target, an Environment for each target, no EDGE_PROXY_SECRET', () => {
  assert.ok(!existsSync(join(REPO, '.github', 'workflows', 'web-release.yml')), 'must not be enabled');
  assert.ok(existsSync(join(WEB, 'workflow-drafts', 'web-release.yml.draft')));
  const text = read('workflow-drafts', 'web-release.yml.draft');
  const body = code(text);
  assert.match(body, /on:\s*\n\s+workflow_dispatch:/);
  assert.ok(!/^\s+(push|pull_request|pull_request_target|schedule|workflow_run|release):/m.test(body), 'no automatic trigger');
  assert.match(body, /concurrency:\s*\n\s+group: web-release-\$\{\{ inputs\.target \}\}\s*\n\s+cancel-in-progress: false/);
  assert.match(body, /vps-web-production/);
  assert.match(body, /vps-web-staging/);
  assert.ok(!/EDGE_PROXY_SECRET/.test(body), 'no edge proxy secret in GitHub');
  const secrets = [...new Set([...body.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]))].sort();
  assert.deepEqual(secrets, ['GITHUB_TOKEN', 'VPS_HOST', 'VPS_KNOWN_HOSTS', 'VPS_WEB_SSH_KEY']);
  assert.match(body, /merge-base --is-ancestor/);
  assert.match(body, /--expect vps-staging/);
  assert.match(body, /org\.opencontainers\.image\.revision/);
  assert.match(body, /@sha256:/);
  assert.ok(!/ref: release|git push|gh api -X (POST|PUT|PATCH|DELETE)/.test(body), 'it never moves `release` and never writes to GitHub');
});

test('no secret, key, country database, generated snippet, real env file or node_modules is part of deploy/web', () => {
  const files = webFiles();
  assert.deepEqual(files.filter((f) => /\.(mmdb|mmdb\.gz|pem|key|p12)$/i.test(f) || /(^|\/)\.env($|\.)/.test(f) || /\.active\.caddy$/.test(f) || /headers\.generated/.test(f)), []);
  for (const f of files.filter((x) => !x.startsWith('deploy/web/tests/'))) {
    const text = readFileSync(join(REPO, f), 'utf8');
    assert.ok(!/BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{20,}|sk_live_|AKIA[0-9A-Z]{16}/.test(text), `${f} looks like it holds a credential`);
  }
  for (const f of files.filter((x) => /\.env\.example$/.test(x))) {
    const assigned = readFileSync(join(REPO, f), 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l.trim()));
    assert.deepEqual(assigned, [], `${f}: example files carry names only, as comments`);
  }
});

test('the Dockerfile copies only the edge service and the unchanged functions; the build context excludes everything else', () => {
  const df = read('edge', 'Dockerfile');
  assert.match(df, /USER node/);
  assert.match(df, /HEALTHCHECK/);
  assert.match(df, /org\.opencontainers\.image\.revision/);
  assert.match(df, /ARG NODE_IMAGE=node:22/);
  assert.ok(!/EXPOSE\s+(?!3000)/.test(df));
  const copies = [...df.matchAll(/^COPY (?:--from=\w+ )?(\S+)/gm)].map((m) => m[1]);
  assert.deepEqual(copies.sort(), ['/app/node_modules', 'deploy/web/edge/package.json', 'deploy/web/edge/server.mjs', 'netlify/edge-functions/*.mjs', 'netlify/edge-functions/lib/'].sort());
  assert.match(read('edge', 'Dockerfile.dockerignore'), /^\*$/m);
  const pkg = JSON.parse(read('edge', 'package.json'));
  assert.deepEqual(pkg.dependencies, { maxmind: '5.1.1' }, 'one dependency, pinned exactly');
  assert.ok(existsSync(join(WEB, 'edge', 'package-lock.json')));
});

// There is no Docker daemon in CI-less environments, so the image's file layout is replayed from the Dockerfile's own COPY/RUN lines into a
// temp folder (read-only, only those files) and the service is started from it. This catches a missing file, which a Docker build alone would not.
test('the Dockerfile layout starts the service with only the copied files, read-only, and loads exactly the four functions', async () => {
  const { chmodSync, cpSync, rmSync, globSync } = await import('node:fs');
  const { spawn } = await import('node:child_process');
  const app = mkdtempSync(join(tmpdir(), 'hn-image-'));
  const final = read('edge', 'Dockerfile').split(/^FROM .*$/m).pop();
  for (const line of final.split('\n').map((l) => l.trim())) {
    let m;
    if ((m = /^COPY (?!--from)(\S+) (\S+)$/.exec(line))) {
      const dest = join(app, m[2]);
      if (m[1].includes('*')) {
        mkdirSync(dest, { recursive: true });
        for (const f of globSync(m[1], { cwd: REPO })) cpSync(join(REPO, f), join(dest, f.split('/').pop()));
      } else if (m[1].endsWith('/')) { cpSync(join(REPO, m[1]), dest, { recursive: true }); } else { cpSync(join(REPO, m[1]), dest); }
    } else if ((m = /^RUN rm -f (.+)$/.exec(line))) {
      for (const p of m[1].split(/\s+/)) for (const f of p.includes('*') ? globSync(p, { cwd: app }) : [p]) rmSync(join(app, f), { force: true });
    }
  }
  cpSync(join(WEB, 'edge', 'node_modules'), join(app, 'node_modules'), { recursive: true });
  const all = walk(app); for (const f of all) chmodSync(f, 0o444);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const child = spawn('node', ['server.mjs'], { cwd: app, env: { PATH: process.env.PATH, PORT: String(port), BIND: '127.0.0.1', EDGE_DIR: join(app, 'edge-functions'), EDGE_SKIP: 'auth-proxy', STATIC_ORIGIN: 'http://127.0.0.1:9', API_URL: 'http://127.0.0.1:9/api', SITE_URL: 'https://hudhudnest.com' } });
  let out = ''; child.stdout.on('data', (b) => { out += b; }); child.stderr.on('data', (b) => { out += b; });
  try {
    await new Promise((resolve, reject) => {
      const done = (fn, arg) => { clearTimeout(timer); clearInterval(poll); fn(arg); };
      const timer = setTimeout(() => done(reject, new Error(`service did not start:\n${out}`)), 10000);
      const poll = setInterval(() => { if (/edge ready/.test(out)) done(resolve); }, 50);
      child.on('exit', () => done(reject, new Error(`service exited:\n${out}`)));
    });
    const loaded = JSON.parse(out.split('\n').find((l) => l.includes('edge functions loaded'))).functions.sort();
    assert.deepEqual(loaded, ['download-latest', 'geo-country', 'sitemap', 'social-crawler-meta']);
    assert.ok(!existsSync(join(app, 'edge-functions', 'auth-proxy.mjs')) && !all.some((f) => f.endsWith('.test.mjs')));
  } finally { child.kill(); for (const f of all) chmodSync(f, 0o644); rmSync(app, { recursive: true, force: true }); }
});

test('hn_headers carries every static header that netlify.toml sets (so the VPS site does not silently differ from Netlify)', () => {
  const toml = readFileSync(join(REPO, 'netlify.toml'), 'utf8').replace(/\r\n/g, '\n');
  const blocks = toml.split('[[headers]]').slice(1)
    .map((b) => ({ path: /^\s*for = "([^"]+)"/m.exec(b)?.[1], values: [...b.matchAll(/^\s+([A-Za-z-]+) = "([^"]*)"/gm)].filter((m) => m[1] !== 'for').map((m) => [m[1], m[2]]) }))
    .filter((b) => b.path);
  assert.ok(blocks.length >= 9, 'netlify.toml header blocks were found');
  const caddy = code(read('caddy', 'web.snippets.caddy'));
  const norm = (v) => v.replace(/,\s+/g, ',');   // Netlify serves comma lists without the space; T02 compared the live responses
  const site = blocks.find((b) => b.path === '/*');
  for (const [name, value] of site.values) assert.ok(new RegExp(`${name} ${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')}|${name} "${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(caddy), `site-wide ${name} is not in hn_headers`);
  const hashedPrefixes = blocks.filter((b) => /^\/(main|chunk|polyfills|styles)-\*\.(js|css)$/.test(b.path)).map((b) => b.path.split('-')[0].slice(1)).sort();
  const regexp = /@hashed path_regexp hashed \^\/\(([^)]+)\)-/.exec(caddy)?.[1].split('|').sort();
  assert.deepEqual(regexp, hashedPrefixes, 'the hashed-asset prefixes match netlify.toml');
  for (const b of blocks.filter((x) => /^\/(main|chunk|polyfills|styles)-/.test(x.path) || x.path === '/media/*')) {
    assert.ok(caddy.includes(`"${norm(b.values.find(([k]) => k === 'Cache-Control')[1])}"`), `${b.path} cache value`);
  }
  assert.ok(caddy.includes(`@images Cache-Control "${norm(blocks.find((b) => b.path === '/images/*').values[0][1])}"`));
  for (const path of ['/.well-known/assetlinks.json', '/.well-known/apple-app-site-association']) {
    const b = blocks.find((x) => x.path === path);
    assert.ok(caddy.includes(path), path);
    assert.ok(caddy.includes(`header @wellknown Cache-Control "${norm(b.values.find(([k]) => k === 'Cache-Control')[1])}"`));
    assert.ok(caddy.includes(`header @wellknown Content-Type ${b.values.find(([k]) => k === 'Content-Type')[1]}`));
  }
});
