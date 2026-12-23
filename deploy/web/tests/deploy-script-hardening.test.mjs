// Regression tests for the T04 findings in deploy/web/scripts/web-deploy.sh (T04-01 .. T04-05). Each one was reproduced against the script as it was
// at commit c7df45f before the fix; set WEB_DEPLOY_SCRIPT=<old copy> to watch the relevant tests fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import {
  SCRIPT, SHA, sandbox, makePackage, run, out, release, rootOf, current, ready, startAsync, waitForFile, healthyLog, releasesOn,
  existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, rmSync, join, sha256
} from './support/deploy-harness.mjs';

const MANY = 19000; // below MAX_FILES (20000) but far past the 64 KiB pipe buffer that made `grep -q` pipelines lose (T04-01)

function manyFiles(dir, n = MANY) {
  mkdirSync(join(dir, 'public', 'many'), { recursive: true });
  for (let i = 0; i < n; i += 1) writeFileSync(join(dir, 'public', 'many', `f${String(i).padStart(6, '0')}.txt`), 'x');
}

// ---------------------------------------------------------------- T04-01
test('T04-01: a link as the FIRST entry of a package with 19000 files is refused (the SIGPIPE bypass)', () => {
  const base = ready();
  const pkg = makePackage({ sha: SHA(1), tarArgs: ['--sort=name'], mutate: (d) => { manyFiles(d); execFileSync('ln', ['-s', '/etc/passwd', join(d, 'public', '0-first-link')]); } });
  const r = release(base, 'production', SHA(1), pkg);
  assert.equal(r.status, 4, out(r));
  assert.match(out(r), /links or special files/);
  assert.ok(!existsSync(join(rootOf(base), 'current')) && !existsSync(join(rootOf(base), 'releases', SHA(1))));
});

test('T04-01: 19000 files outside public/ are refused (the second SIGPIPE hole)', () => {
  const base = ready();
  const pkg = makePackage({ sha: SHA(1), tarArgs: ['--sort=name'], mutate: (d) => {
    mkdirSync(join(d, 'extra'));
    for (let i = 0; i < MANY; i += 1) writeFileSync(join(d, 'extra', `e${String(i).padStart(6, '0')}.txt`), 'x');
  } });
  const r = release(base, 'production', SHA(1), pkg);
  assert.equal(r.status, 4, out(r));
  assert.match(out(r), /outside public\//);
});

test('T04-01: a 225 KB headers.caddy full of smuggled directives is refused (it used to be released and installed)', () => {
  const base = ready();
  const bad = `${'reverse_proxy evil.example:80\n'.repeat(7500)}`;
  const pkg = makePackage({ sha: SHA(1), mutate: (d) => writeFileSync(join(d, 'headers.caddy'), `# generated\n${bad}`) });
  assert.ok(bad.length > 200000);
  const r = release(base, 'production', SHA(1), pkg);
  assert.equal(r.status, 4, out(r));
  assert.match(out(r), /headers\.caddy contains a line outside the allowed shapes/);
  assert.ok(!existsSync(join(rootOf(base), 'headers.active.caddy')) || !/reverse_proxy/.test(readFileSync(join(rootOf(base), 'headers.active.caddy'), 'utf8')));
});

test('T04-01: a big redirects.caddy with a foreign redirect is refused', () => {
  const base = ready();
  const bad = 'redir /download/android https://evil.example/x.apk 302\n'.repeat(5000);
  const r = release(base, 'production', SHA(1), makePackage({ sha: SHA(1), mutate: (d) => writeFileSync(join(d, 'redirects.caddy'), bad) }));
  assert.equal(r.status, 4, out(r));
  assert.match(out(r), /redirects\.caddy contains a line/);
});

test('T04-01: no security check in the script is a pipeline ending in grep -q', () => {
  const code = readFileSync(SCRIPT, 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.ok(!/\|\s*grep\s+-[A-Za-z]*q/.test(code), 'a pipe into grep -q is a SIGPIPE hole under pipefail');
  assert.ok(!/\|\s*grep\b.*\|\s*grep\b/.test(code), 'no grep | grep chains');
});

test('T04-01: a good big package (19000 plain files) is still accepted', () => {
  const base = ready();
  const r = release(base, 'production', SHA(1), makePackage({ sha: SHA(1), mutate: (d) => manyFiles(d) }));
  assert.equal(r.status, 0, out(r));
  assert.equal(current(base), `releases/${SHA(1)}`);
});

// ---------------------------------------------------------------- T04-02
test('T04-02: a decompression bomb is refused BEFORE anything is unpacked (cap lowered to 5 MB in test mode only)', () => {
  const base = ready();
  const pkg = makePackage({ sha: SHA(1), mutate: (d) => writeFileSync(join(d, 'public', 'zeros.bin'), Buffer.alloc(30_000_000)) });
  assert.ok(pkg.length < 100_000, `the bomb must be tiny on the wire (${pkg.length} bytes)`);
  const r = release(base, 'production', SHA(1), pkg, { HN_MAX_UNPACKED_BYTES: '5000000' });
  assert.equal(r.status, 4, out(r));
  assert.match(out(r), /unpacked package larger than 5000000 bytes/);
  assert.ok(!/too large/.test(out(r)), 'refused by the pre-unpack measurement, not by the after-the-fact disk check');
  assert.ok(!existsSync(join(rootOf(base), 'releases', SHA(1))));
  assert.ok(!readdirSync(rootOf(base)).some((n) => n.startsWith('.incoming')));
});

test('T04-02: the production caps are the documented ones', () => {
  const text = readFileSync(SCRIPT, 'utf8');
  assert.match(text, /^MAX_UNPACKED_BYTES=409600000\b/m);
  assert.match(text, /^MAX_BYTES=200000000; MAX_FILES=20000$/m);
});

test('T04-02: a release just under the cap is accepted', () => {
  const base = ready();
  const pkg = makePackage({ sha: SHA(1), mutate: (d) => writeFileSync(join(d, 'public', 'zeros.bin'), Buffer.alloc(3_000_000)) });
  assert.equal(release(base, 'production', SHA(1), pkg, { HN_MAX_UNPACKED_BYTES: '5000000' }).status, 0);
});

// ---------------------------------------------------------------- T04-03
async function hangingRelease(base, n) {
  const pkg = makePackage({ sha: SHA(n), redirects: '/download/android /download 302!\n' });   // different snippets: Caddy is validated + reloaded too
  const job = startAsync(base, `release production ${SHA(n)} ${sha256(pkg)}`, { input: pkg, env: { STUB_HANG: 'smoke' } });
  await waitForFile(join(base, '.hanging'));            // the new release is live and unproven right now
  assert.equal(readlinkNow(base), `releases/${SHA(n)}`);
  rmSync(join(base, '.hanging'), { force: true });
  return job;
}
const readlinkNow = (base) => current(base);
const redirectsOf = (base) => readFileSync(join(rootOf(base), 'redirects.active.caddy'), 'utf8');

test('T04-03: SIGTERM (or an SSH drop) after the switch puts the previous release and its snippets back', async () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  const job = await hangingRelease(base, 2);
  job.killGroup('SIGTERM');
  const end = await job.exited;
  assert.equal(end.code, 143, end.log);
  assert.equal(current(base), `releases/${SHA(1)}`);
  assert.match(redirectsOf(base), /v1\.0\.0\/HudhudNest-1\.0\.0\.apk/, 'previous snippets restored');
  assert.ok(!existsSync(join(rootOf(base), '.pending')), 'marker cleared');
  assert.ok(!healthyLog(base).join('\n').includes(SHA(2)), 'never logged as healthy');
  assert.ok(!existsSync(join(rootOf(base), 'releases', SHA(2))), 'the unproven release folder does not stay behind');
});

test('T04-03: SIGKILL cannot be trapped: the marker stays, and the NEXT command (recover, release or rollback) restores the previous release first', async () => {
  for (const next of ['recover', 'release', 'rollback']) {
    const base = ready();
    assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
    const job = await hangingRelease(base, 2);
    job.killGroup('SIGKILL');
    assert.equal((await job.exited).signal, 'SIGKILL');
    assert.equal(current(base), `releases/${SHA(2)}`, 'unproven release is live right after the kill (the window being closed)');
    assert.ok(existsSync(join(rootOf(base), '.pending')), 'marker present');
    let r;
    if (next === 'recover') r = run(base, 'recover production');
    if (next === 'release') r = release(base, 'production', SHA(3), makePackage({ sha: SHA(3) }));
    if (next === 'rollback') r = run(base, 'rollback production');
    assert.ok(!existsSync(join(rootOf(base), '.pending')), `${next}: marker cleared (${out(r)})`);
    assert.match(out(r), /restoring/);
    if (next === 'recover') { assert.equal(r.status, 0); assert.equal(current(base), `releases/${SHA(1)}`); assert.match(redirectsOf(base), /v1\.0\.0/); }
    if (next === 'release') { assert.equal(r.status, 0, out(r)); assert.equal(current(base), `releases/${SHA(3)}`); }
    if (next === 'rollback') { assert.notEqual(r.status, 0, 'only one healthy release exists, nothing to go back to'); assert.equal(current(base), `releases/${SHA(1)}`); }
    assert.ok(!healthyLog(base).join('\n').includes(SHA(2)), `${next}: the killed release is not healthy`);
    assert.ok(!readdirSync(rootOf(base)).some((n) => n.startsWith('.incoming')), `${next}: leftovers swept`);
  }
});

test('T04-03: the very first release killed after the switch leaves nothing live after recovery', async () => {
  const base = ready();
  const pkg = makePackage({ sha: SHA(1) });
  const job = startAsync(base, `release production ${SHA(1)} ${sha256(pkg)}`, { input: pkg, env: { STUB_HANG: 'smoke' } });
  await waitForFile(join(base, '.hanging'));
  job.killGroup('SIGKILL'); await job.exited;
  assert.ok(existsSync(join(rootOf(base), 'current')));
  assert.equal(run(base, 'recover production').status, 0);
  assert.ok(!existsSync(join(rootOf(base), 'current')), 'nothing was live before, nothing is live now');
});

test('T04-03: an unreadable marker is never guessed at: the command refuses and leaves the state alone', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  const p = join(rootOf(base), '.pending'); mkdirSync(p); writeFileSync(join(p, 'state'), 'prev=not-a-sha\n');
  const r = release(base, 'production', SHA(2), makePackage({ sha: SHA(2) }));
  assert.notEqual(r.status, 0);
  assert.equal(current(base), `releases/${SHA(1)}`);
  assert.ok(existsSync(p), 'marker kept for a human');
});

// ---------------------------------------------------------------- T04-04
test('T04-04: failed releases never evict healthy ones; rollback still has its targets', () => {
  const base = ready();
  for (let i = 1; i <= 5; i += 1) assert.equal(release(base, 'production', SHA(i), makePackage({ sha: SHA(i) })).status, 0);
  for (let i = 6; i <= 9; i += 1) assert.equal(release(base, 'production', SHA(i), makePackage({ sha: SHA(i) }), { STUB_FAIL: 'smoke' }).status, 1);
  assert.deepEqual(releasesOn(base), [1, 2, 3, 4, 5].map(SHA).sort(), 'the four failed releases left no folder and evicted nobody');
  assert.equal(release(base, 'production', SHA(10), makePackage({ sha: SHA(10) })).status, 0);
  assert.deepEqual(releasesOn(base), [10, 5, 4, 3, 2].map(SHA).sort(), 'live + 4 newest healthy (5 healthy slots in total)');
  const r = run(base, 'rollback production');
  assert.equal(r.status, 0, out(r));
  assert.equal(current(base), `releases/${SHA(5)}`);
});

test('T04-04: an unproven folder left by a kill is pruned by the next good release, healthy ones are kept', () => {
  const base = ready();
  for (let i = 1; i <= 3; i += 1) assert.equal(release(base, 'production', SHA(i), makePackage({ sha: SHA(i) })).status, 0);
  mkdirSync(join(rootOf(base), 'releases', SHA(77)));                     // an orphan: not in the healthy log
  assert.equal(release(base, 'production', SHA(4), makePackage({ sha: SHA(4) })).status, 0);
  assert.deepEqual(releasesOn(base), [1, 2, 3, 4].map(SHA).sort());
});

test('T04-04: a second rollback does not flip back to the release that was just rolled back from', () => {
  const base = ready();
  for (let i = 1; i <= 3; i += 1) assert.equal(release(base, 'production', SHA(i), makePackage({ sha: SHA(i) })).status, 0);
  assert.equal(run(base, 'rollback production').status, 0);
  assert.equal(current(base), `releases/${SHA(2)}`);
  assert.equal(run(base, 'rollback production').status, 0);
  assert.equal(current(base), `releases/${SHA(1)}`, 'goes further back, not to the bad release 3');
  const r = run(base, 'rollback production');
  assert.notEqual(r.status, 0, out(r));
  assert.equal(current(base), `releases/${SHA(1)}`);
  assert.equal(run(base, `rollback production ${SHA(3)}`).status, 0, 'an explicit choice of a once-healthy release is still allowed');
});

// ---------------------------------------------------------------- T04-05 and the 404.html requirement
test('T04-05: leftovers of killed runs are swept; rollback with nothing live says so', () => {
  const base = ready();
  mkdirSync(join(rootOf(base), '.incoming.OLD123')); writeFileSync(join(rootOf(base), '.incoming.OLD123', 'release.tar.gz'), 'x');
  const r = run(base, 'rollback production');
  assert.equal(r.status, 1);
  assert.match(out(r), /nothing is live/);
  assert.ok(!existsSync(join(rootOf(base), '.incoming.OLD123')), 'swept');
});

test('a release without 404.html is refused (the honest-404 page is part of every release)', () => {
  const base = ready();
  const r = release(base, 'production', SHA(1), makePackage({ sha: SHA(1), mutate: (d) => rmSync(join(d, 'public', '404.html')) }));
  assert.equal(r.status, 4, out(r));
  assert.match(out(r), /not a frontend release/);
});

test('every accepted command is documented in the header and refused when malformed (recover included)', () => {
  const base = ready();
  for (const c of ['recover', 'recover prod', 'recover production now', 'recover production;id']) assert.equal(run(base, c).status, 2, c);
  assert.equal(run(base, 'recover production').status, 0);
  assert.match(readFileSync(SCRIPT, 'utf8'), /recover <staging\|production>/);
});

// ---------------------------------------------------------------- the other failure modes the owner listed (all must leave the live release alone)
test('truncated upload, corrupted archive with a matching hash, missing index.html, broken or foreign metadata: refused, nothing changes', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  const good = current(base);
  const full = makePackage({ sha: SHA(2) });
  const truncated = full.subarray(0, Math.floor(full.length / 2));
  const flipped = Buffer.from(full); for (let i = 40; i < 80; i += 1) flipped[i] ^= 0xff;
  const cases = {
    'truncated upload (hash of the full package)': () => run(base, `release production ${SHA(2)} ${sha256(full)}`, { input: truncated }),
    'truncated upload (hash of what arrived)': () => run(base, `release production ${SHA(2)} ${sha256(truncated)}`, { input: truncated }),
    'corrupted archive, matching hash': () => run(base, `release production ${SHA(2)} ${sha256(flipped)}`, { input: flipped }),
    'no index.html': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), mutate: (d) => rmSync(join(d, 'public', 'index.html')) })),
    'no build-info.json': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), mutate: (d) => rmSync(join(d, 'public', 'build-info.json')) })),
    'build-info is not JSON': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), mutate: (d) => writeFileSync(join(d, 'public', 'build-info.json'), 'not json {') })),
    'build-info without the commit': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), mutate: (d) => writeFileSync(join(d, 'public', 'build-info.json'), '{"branch":"release"}') })),
    'snippets missing': () => release(base, 'production', SHA(2), makePackage({ sha: SHA(2), mutate: (d) => rmSync(join(d, 'redirects.caddy')) })),
    'empty input': () => run(base, `release production ${SHA(2)} ${sha256(Buffer.alloc(0))}`, { input: Buffer.alloc(0) })
  };
  for (const [name, fn] of Object.entries(cases)) {
    const r = fn();
    assert.notEqual(r.status, 0, `${name} must be refused (${out(r)})`);
    assert.equal(current(base), good, `${name}: current unchanged`);
    assert.ok(!existsSync(join(rootOf(base), 'releases', SHA(2))), `${name}: no release folder`);
    assert.ok(!existsSync(join(rootOf(base), '.pending')), `${name}: no pending marker (the switch never started)`);
    assert.ok(!readdirSync(rootOf(base)).some((n) => n.startsWith('.incoming')), `${name}: temporary folder removed`);
  }
  assert.deepEqual(healthyLog(base).length, 1);
});

test('a Caddy reload that fails once during a rollback restores the release that was live, and logs nothing as healthy', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  assert.equal(release(base, 'production', SHA(2), makePackage({ sha: SHA(2), redirects: '/download/android /download 302!\n' })).status, 0);
  const logBefore = healthyLog(base).length;
  const r = run(base, 'rollback production', { env: { STUB_FAIL: 'reload-once' } });
  assert.equal(r.status, 1, out(r));
  assert.equal(current(base), `releases/${SHA(2)}`);
  assert.match(readFileSync(join(rootOf(base), 'redirects.active.caddy'), 'utf8'), /redir \/download\/android \/download 302/);
  assert.equal(healthyLog(base).length, logBefore);
  assert.ok(!existsSync(join(rootOf(base), '.pending')), 'the restore succeeded, so the marker is gone');
});

test('Caddy down for good: the files are restored, the marker STAYS, and `recover` finishes the job once Caddy answers again', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  const r = release(base, 'production', SHA(2), makePackage({ sha: SHA(2), redirects: '/download/android /download 302!\n' }), { STUB_FAIL: 'reload' });
  assert.equal(r.status, 1, out(r));
  assert.equal(current(base), `releases/${SHA(1)}`, 'the link and snippet files are back on the previous release');
  assert.match(readFileSync(join(rootOf(base), 'redirects.active.caddy'), 'utf8'), /v1\.0\.0/);
  assert.ok(existsSync(join(rootOf(base), '.pending')), 'Caddy was never told: a human or the next run must finish it');
  assert.equal(run(base, 'recover production', { env: { STUB_FAIL: 'reload' } }).status, 6, 'still failing while Caddy is down');
  assert.equal(run(base, 'recover production').status, 0);
  assert.ok(!existsSync(join(rootOf(base), '.pending')));
});

test('the VPS-restart case: the on-disk state alone (current link + active snippets + log) is enough; nothing lives only in memory', () => {
  const base = ready();
  assert.equal(release(base, 'production', SHA(1), makePackage({ sha: SHA(1) })).status, 0);
  assert.equal(release(base, 'production', SHA(2), makePackage({ sha: SHA(2) })).status, 0);
  // a "restart" is a fresh process with the same folders: rollback and release work without any other state
  assert.equal(run(base, 'rollback production').status, 0);
  assert.equal(current(base), `releases/${SHA(1)}`);
  assert.equal(release(base, 'production', SHA(3), makePackage({ sha: SHA(3) })).status, 0);
});
