// Shared harness for the web-deploy.sh tests: a temp directory stands in for /opt/hudhudnest, a stub stands in for `docker compose exec caddy`.
// WEB_DEPLOY_SCRIPT may point at another copy of the script (used to prove that the regression tests fail on the pre-fix script).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildCaddyHeadersSnippet, buildCaddyRedirectsSnippet } from '../../../../tools/lib/caddy-headers.mjs';
import { headersFileFor } from './fixture-site.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const SCRIPT = process.env.WEB_DEPLOY_SCRIPT || join(here, '..', '..', 'scripts', 'web-deploy.sh');
const STUB = join(here, 'stub-exec.sh');
export const SHA = (n) => String(n).padStart(2, '0').repeat(20);
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export const PROD_API = 'https://api.hudhudnest.com/api';
export const STG_API = 'https://staging-api.hudhudnest.com/api';
export const REDIRECTS = '/download/android   https://github.com/Naeem-Ba/HudhudNest-Releases/releases/download/v1.0.0/HudhudNest-1.0.0.apk   302!\n';

export function sandbox({ enabled = true } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'hn-deploy-'));
  if (enabled) writeFileSync(join(base, '.web-deploy-enabled'), '');
  return base;
}

/** Builds a release package (tar.gz Buffer). `mutate(dir)` may change the staged tree before it is packed; `tarArgs` extends the tar command. */
export function makePackage({ sha, env = 'production', apiUrl = env === 'production' ? null : STG_API, branch = env === 'production' ? 'release' : 'staging', commit = sha, production = env === 'production', mutate, tarArgs = [], redirects = REDIRECTS }) {
  const dir = mkdtempSync(join(tmpdir(), 'hn-pkg-'));
  mkdirSync(join(dir, 'public'), { recursive: true });
  writeFileSync(join(dir, 'public', 'index.html'), '<!doctype html><app-root></app-root>');
  writeFileSync(join(dir, 'public', '404.html'), '<!doctype html><title>404</title>');
  writeFileSync(join(dir, 'public', 'build-info.json'), JSON.stringify({ schema: 1, environment: 'production', apiUrl, branch, commit, builtAt: 'x' }, null, 2));
  writeFileSync(join(dir, 'headers.caddy'), buildCaddyHeadersSnippet(headersFileFor({ production, apiUrl: apiUrl ?? undefined })));
  writeFileSync(join(dir, 'redirects.caddy'), buildCaddyRedirectsSnippet(redirects));
  mutate?.(dir);
  const out = join(dir, '..', `pkg-${Math.random().toString(16).slice(2)}.tgz`);
  const r = spawnSync('tar', ['-czf', out, ...tarArgs, '-C', dir, ...readdirSync(dir)]);
  assert.equal(r.status, 0, String(r.stderr));
  const buf = readFileSync(out);
  rmSync(dir, { recursive: true, force: true }); rmSync(out, { force: true });
  return buf;
}

export function run(base, command, { input, env = {} } = {}) {
  return spawnSync('bash', [SCRIPT], { input, encoding: 'buffer', env: { PATH: process.env.PATH, HN_TEST_MODE: '1', HN_BASE: base, HN_EXEC: STUB, SSH_ORIGINAL_COMMAND: command, ...env } });
}
export const out = (r) => `${r.stdout}${r.stderr}`;
export const release = (base, env, sha, pkg, extraEnv) => run(base, `release ${env} ${sha} ${sha256(pkg)}`, { input: pkg, env: extraEnv });
export const rootOf = (base, env = 'production') => join(base, env === 'production' ? 'frontend' : 'frontend-staging');
export const current = (base, env = 'production') => readlinkSync(join(rootOf(base, env), 'current'));
export const calls = (base) => (existsSync(join(base, '.stub-calls')) ? readFileSync(join(base, '.stub-calls'), 'utf8').trim().split('\n') : []);
export function ready(env = 'production') { const base = sandbox(); assert.equal(run(base, `init ${env}`).status, 0); return base; }


/** Starts the script without waiting (own process group, so a test can kill script and stub together like sshd does). */
export function startAsync(base, command, { input, env = {} } = {}) {
  const child = spawn('bash', [SCRIPT], { detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HN_TEST_MODE: '1', HN_BASE: base, HN_EXEC: STUB, SSH_ORIGINAL_COMMAND: command, ...env } });
  let log = ''; child.stdout.on('data', (b) => { log += b; }); child.stderr.on('data', (b) => { log += b; });
  child.stdin.on('error', () => {}); child.stdin.end(input);
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal, get log() { return log; } })));
  return { child, exited, killGroup: (sig) => process.kill(-child.pid, sig) };
}
export async function waitForFile(path, ms = 15000) {
  const t = Date.now();
  while (!existsSync(path)) { if (Date.now() - t > ms) throw new Error(`timeout waiting for ${path}`); await new Promise((r) => setTimeout(r, 50)); }
}
export const healthyLog = (base, env = 'production') => (existsSync(join(rootOf(base, env), '.deployed-web')) ? readFileSync(join(rootOf(base, env), '.deployed-web'), 'utf8').trim().split('\n') : []);
export const releasesOn = (base, env = 'production') => readdirSync(join(rootOf(base, env), 'releases')).sort();
export { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, rmSync, join };
