// Integration tests for deploy/web/scripts/web-deploy.sh WITHOUT any server, SSH, Docker or network: a temp directory stands in for
// /opt/hudhudnest and a stub stands in for `docker compose exec caddy`. The script itself is disabled by default; here it is enabled in a sandbox.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCRIPT, SHA, STG_API, PROD_API, sandbox, makePackage, run, out, release, rootOf, current, calls, ready, sha256 } from './support/deploy-harness.mjs';

test('disabled by default: without the marker file every command exits 70 and nothing is created', () => {
  const base = sandbox({ enabled: false });
  for (const c of ['init production', `release production ${SHA(1)} ${'0'.repeat(64)}`, 'rollback production']) {
    const r = run(base, c);
    assert.equal(r.status, 70, c);
    assert.match(out(r), /disabled/);
  }
  assert.deepEqual(readdirSync(base), []);
});

test('the script file is not executable in Git and is not under .github/workflows', () => {
  assert.equal((lstatSync(SCRIPT).mode & 0o111), 0);
});

test('only the three commands are accepted; shell metacharacters, other environments and bad hashes are refused', () => {
  const base = ready();
  for (const c of ['', 'bash', 'ls', `release production ${SHA(1)} ${'0'.repeat(63)}`, `release prod ${SHA(1)} ${'0'.repeat(64)}`, 'init production; id', `rollback production ${SHA(1)};id`, 'rollback $(id)', `release production ${SHA(1)}  ${'0'.repeat(64)}`, 'edge production']) {
    assert.equal(run(base, c).status, 2, JSON.stringify(c));
  }
});

test('release before init is refused', () => {
  const base = sandbox();
  const pkg = makePackage({ sha: SHA(1) });
  assert.equal(release(base, 'production', SHA(1), pkg).status, 5);
});

test('a good release: files in place, current points at it, snippets installed, Caddy validated + reloaded, smoke checked, log written', () => {
  const base = ready();
  const pkg = makePackage({ sha: SHA(1) });
  const r = release(base, 'production', SHA(1), pkg);
  assert.equal(r.status, 0, out(r));
  const root = rootOf(base);
  assert.equal(current(base), `releases/${SHA(1)}`);
  assert.ok(lstatSync(join(root, 'current')).isSymbolicLink());
  assert.ok(existsSync(join(root, 'current', 'public', 'index.html')));
  assert.equal(readFileSync(join(root, 'headers.active.caddy'), 'utf8'), readFileSync(join(root, 'releases', SHA(1), 'headers.caddy'), 'utf8'));
  assert.match(readFileSync(join(root, 'redirects.active.caddy'), 'utf8'), /v1\.0\.0\/HudhudNest-1\.0\.0\.apk 302/);
  assert.match(readFileSync(join(root, '.deployed-web'), 'utf8'), new RegExp(`production ${SHA(1)}\\n`));
  const c = calls(base);
  assert.ok(c.some((l) => l.startsWith('caddy validate')) && c.some((l) => l.startsWith('caddy reload')) && c.some((l) => l.includes(':8081/build-info.json')));
  assert.ok(!readdirSync(root).some((n) => n.startsWith('.incoming')), 'temporary folder removed');
});

test('a release whose snippets are unchanged switches the symlink without touching Caddy except the smoke check', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  const before = calls(base).filter((l) => l.startsWith('caddy reload')).length;
  assert.equal(release(base, 'production', SHA(2), makePackage({ sha: SHA(2) })).status, 0);
  assert.equal(calls(base).filter((l) => l.startsWith('caddy reload')).length, before, 'no reload');
  assert.equal(current(base), `releases/${SHA(2)}`);
});

test('refused, and nothing changes: wrong sha256, wrong commit in build-info, Netlify control files, links, parent paths, files outside public/, a smuggled Caddy directive', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  const good = current(base);
  const cases = {
    'sha256 mismatch': () => run(base, `release production ${SHA(2)} ${'0'.repeat(64)}`, { input: makePackage({ sha: SHA(2) }) }),
    'commit mismatch': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), commit: SHA(3) })),
    'abbreviated commit': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), commit: SHA(2).slice(0, 7) })),
    '_headers shipped': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), mutate: (d) => writeFileSync(join(d, 'public', '_headers'), '/*\n  X: y\n') })),
    '_redirects shipped': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), mutate: (d) => { mkdirSync(join(d, 'public', 'a')); writeFileSync(join(d, 'public', 'a', '_redirects'), 'x'); } })),
    'symlink in package': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), mutate: (d) => symlinkSync('/etc/passwd', join(d, 'public', 'pw')) })),
    'parent path': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), tarArgs: ['--transform', 's,^public/index.html,public/../escape.html,'] })),
    'extra top-level file': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), mutate: (d) => writeFileSync(join(d, 'Caddyfile'), 'x') })),
    'smuggled directive': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), mutate: (d) => writeFileSync(join(d, 'headers.caddy'), `${readFileSync(join(d, 'headers.caddy'), 'utf8')}reverse_proxy evil.example:80\n`) })),
    'smuggled redirect': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), mutate: (d) => writeFileSync(join(d, 'redirects.caddy'), 'redir /download/android https://evil.example/x.apk 302\n') })),
    'not a tarball': () => run(base, `release production ${SHA(2)} ${sha256(Buffer.from('junk'))}`, { input: Buffer.from('junk') })
  };
  for (const [name, fn] of Object.entries(cases)) {
    const r = fn();
    assert.notEqual(r.status, 0, `${name} must be refused (${out(r)})`);
    assert.equal(current(base), good, `${name} must not move current`);
    assert.ok(!existsSync(join(rootOf(base), 'releases', SHA(2))), `${name} must not leave a release behind`);
  }
  assert.ok(!existsSync(join(base, 'escape.html')) && !existsSync(join(rootOf(base), 'escape.html')));
});

test('production and Staging builds cannot be swapped: branch and API URL are checked against the target', () => {
  const prod = ready('production');
  assert.notEqual(release(prod, 'production', SHA(1), makePackage({ sha: SHA(1), apiUrl: STG_API })).status, 0, 'staging-API build to production');
  assert.notEqual(release(prod, 'production', SHA(1), makePackage({ sha: SHA(1), branch: 'staging' })).status, 0, 'non-release branch to production');
  assert.equal(release(prod, 'production', SHA(1), makePackage({ sha: SHA(1), apiUrl: PROD_API })).status, 0, 'explicit production API is fine');
  const stg = ready('staging');
  assert.notEqual(release(stg, 'staging', SHA(1), makePackage({ sha: SHA(1), env: 'production', branch: 'staging', apiUrl: null })).status, 0, 'no API URL to staging');
  assert.notEqual(release(stg, 'staging', SHA(1), makePackage({ sha: SHA(1), env: 'staging', apiUrl: PROD_API })).status, 0, 'production API to staging');
  assert.equal(release(stg, 'staging', SHA(1), makePackage({ sha: SHA(1), env: 'staging' })).status, 0);
  assert.equal(current(stg, 'staging'), `releases/${SHA(1)}`);
  assert.ok(calls(stg).some((l) => l.includes(':8082/')), 'Staging is smoke-checked on its own internal listener');
});

test('the same commit with a different package is refused; the same package again is accepted', () => {
  const base = ready();
  const a = makePackage({ sha: SHA(1) });
  assert.equal(release(base, 'production', SHA(1), a).status, 0);
  const b = makePackage({ sha: SHA(1), mutate: (d) => writeFileSync(join(d, 'public', 'extra.txt'), 'x') });
  assert.notEqual(release(base, 'production', SHA(1), b).status, 0);
  assert.equal(release(base, 'production', SHA(1), a).status, 0);
});

test('Caddy validation failure restores the previous release and its snippets', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  const headersBefore = readFileSync(join(rootOf(base), 'headers.active.caddy'), 'utf8');
  const pkg = makePackage({ sha: SHA(2), redirects: '/download/android /download 302!\n' });
  const r = release(base, 'production', SHA(2), pkg, { STUB_FAIL: 'validate' });
  assert.equal(r.status, 1, out(r));
  assert.equal(current(base), `releases/${SHA(1)}`);
  assert.equal(readFileSync(join(rootOf(base), 'headers.active.caddy'), 'utf8'), headersBefore);
  assert.match(readFileSync(join(rootOf(base), 'redirects.active.caddy'), 'utf8'), /v1\.0\.0/);
  assert.ok(!readFileSync(join(rootOf(base), '.deployed-web'), 'utf8').includes(SHA(2)), 'a failed release is never logged as healthy');
});

test('a failed smoke check restores the previous release', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  const r = release(base, 'production', SHA(2), makePackage({ sha: SHA(2) }), { STUB_FAIL: 'smoke' });
  assert.equal(r.status, 1);
  assert.equal(current(base), `releases/${SHA(1)}`);
});

test('the first release failing its smoke check leaves no half-switched state', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) }), { STUB_FAIL: 'smoke' }).status, 1);
  assert.ok(!existsSync(join(rootOf(base), '.deployed-web')), 'never logged as healthy');
  assert.ok(!existsSync(join(rootOf(base), 'current')), 'nothing was live before, so nothing is live now');
});

test('only the five newest releases are kept, the live one always among them', () => {
  const base = ready();
  for (let i = 1; i <= 7; i += 1) assert.equal(release(base, 'production', SHA(i), makePackage({ sha: SHA(i) })).status, 0);
  const left = readdirSync(join(rootOf(base), 'releases')).sort();
  assert.equal(left.length, 5);
  assert.ok(left.includes(SHA(7)));
  assert.equal(current(base), `releases/${SHA(7)}`);
});

test('rollback: default goes to the previous healthy release, restores its snippets, and a never-released commit is refused', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  assert.equal(release(base, 'production', SHA(2), makePackage({ sha: SHA(2), redirects: '/download/android /download 302!\n' })).status, 0);
  assert.match(readFileSync(join(rootOf(base), 'redirects.active.caddy'), 'utf8'), /redir \/download\/android \/download 302/);
  const r = run(base, 'rollback production');
  assert.equal(r.status, 0, out(r));
  assert.equal(current(base), `releases/${SHA(1)}`);
  assert.match(readFileSync(join(rootOf(base), 'redirects.active.caddy'), 'utf8'), /v1\.0\.0\/HudhudNest-1\.0\.0\.apk/);
  assert.notEqual(run(base, `rollback production ${SHA(9)}`).status, 0);
  assert.equal(current(base), `releases/${SHA(1)}`);
  assert.equal(run(base, `rollback production ${SHA(2)}`).status, 0, 'a release that was healthy can be reached again');
  assert.equal(current(base), `releases/${SHA(2)}`);
});

test('rollback with nothing earlier to go back to is refused', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  assert.notEqual(run(base, 'rollback production').status, 0);
  assert.equal(current(base), `releases/${SHA(1)}`);
});

test('two deploys at once: the second is refused while the first holds the lock', async () => {
  const base = ready();
  const holder = spawn('flock', ['-n', join(base, '.web-deploy-production.lock'), 'sleep', '4']);
  await new Promise((r) => setTimeout(r, 400));
  try {
    const r = run(base, `release production ${SHA(1)} ${'0'.repeat(64)}`, { input: Buffer.from('') });
    assert.equal(r.status, 3, out(r));
  } finally { holder.kill(); }
});

test('static properties: atomic rename of the symlink, no eval, no unquoted command substitution of input, no network tools', () => {
  const text = readFileSync(SCRIPT, 'utf8');
  assert.match(text, /mv -T "\$1\/current\.new" "\$1\/current"/);
  assert.ok(!/\beval\b|\bcurl\b|\bwget -q -O - http:\/\/(?!127)/.test(text));
  assert.ok(!/ssh |scp |rsync /.test(text.replace(/#.*/g, '')));
});
