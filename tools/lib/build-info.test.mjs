import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { fetchLiveBuildInfo, main } from '../check-live-environment.mjs';
import { createBuildInfo, normalizeApiUrl, parseBuildInfo, resolveEnvironmentName, validateBuildInfo } from './build-info.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const stamp = join(root, 'tools', 'stamp-build-info.mjs');

const productionInfo = {
  schema: 1,
  environment: 'production',
  apiUrl: 'https://api.hudhudnest.com/api',
  netlifyContext: 'production',
  branch: 'main',
  commit: 'a60ca463dabd0b37e58debdb50f7eca577d71762',
  builtAt: '2026-10-05T08:30:00.000Z'
};

function fakeFetch(body, { status = 200 } = {}) {
  return async () => ({ ok: status >= 200 && status < 300, status, text: async () => body });
}

function capture() {
  const lines = [];
  return { lines, log: (line) => lines.push(line), error: (line) => lines.push(line) };
}

test('the real angular.json maps each build configuration to the right environment', () => {
  const angularJson = JSON.parse(readFileSync(join(root, 'angular.json'), 'utf8'));
  const read = (path) => readFileSync(join(root, path), 'utf8');
  assert.equal(resolveEnvironmentName(angularJson, 'production', read), 'production');
  assert.equal(resolveEnvironmentName(angularJson, 'staging', read), 'staging');
  assert.throws(() => resolveEnvironmentName(angularJson, 'nope', read), /no build configuration/);
});

test('stamp-build-info writes the marker for production and staging builds', () => {
  const dir = mkdtempSync(join(tmpdir(), 'build-info-'));
  try {
    const env = { ...process.env, CONTEXT: 'production', BRANCH: 'main', COMMIT_REF: 'abc1234def', API_URL: '' };
    execFileSync(process.execPath, [stamp, 'production', '--out', dir], { env, stdio: 'pipe' });
    const prod = parseBuildInfo(readFileSync(join(dir, 'build-info.json'), 'utf8'));
    assert.equal(prod.environment, 'production');
    assert.equal(prod.netlifyContext, 'production');
    assert.equal(prod.commit, 'abc1234def');
    assert.equal(prod.apiUrl, null);

    execFileSync(process.execPath, [stamp, 'staging', '--out', dir], {
      env: { ...env, CONTEXT: 'deploy-preview', API_URL: 'https://staging-api.hudhudnest.com/api' },
      stdio: 'pipe'
    });
    const staging = parseBuildInfo(readFileSync(join(dir, 'build-info.json'), 'utf8'));
    assert.equal(staging.environment, 'staging');
    assert.equal(staging.apiUrl, 'https://staging-api.hudhudnest.com/api');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('createBuildInfo leaves out what the build did not provide', () => {
  const info = createBuildInfo({ environment: 'production', env: {}, now: new Date('2026-10-05T00:00:00Z') });
  assert.deepEqual(info, {
    schema: 1,
    environment: 'production',
    apiUrl: null,
    netlifyContext: null,
    branch: null,
    commit: null,
    builtAt: '2026-10-05T00:00:00.000Z'
  });
});

test('a production marker with a production context is accepted', () => {
  assert.deepEqual(validateBuildInfo(productionInfo, { expectedEnvironment: 'production' }), []);
});

test('a Staging build live where production is expected is rejected (the 2026-10-05 incident)', () => {
  const staging = { ...productionInfo, environment: 'staging', apiUrl: 'https://staging-api.hudhudnest.com/api', netlifyContext: 'branch-deploy', branch: 'staging' };
  const problems = validateBuildInfo(staging, { expectedEnvironment: 'production' });
  assert.ok(problems.some((problem) => /"staging" build but "production" was expected/.test(problem)));
  assert.ok(problems.some((problem) => /points at Staging/.test(problem)));
  assert.ok(problems.some((problem) => /branch-deploy/.test(problem)));
});

test('a deploy preview published as production is rejected even if it claims production', () => {
  const problems = validateBuildInfo({ ...productionInfo, netlifyContext: 'deploy-preview', branch: 'claude/x' }, { expectedEnvironment: 'production' });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /deploy-preview/);
});

test('a missing marker is a failure, not a pass', () => {
  assert.equal(validateBuildInfo(null, { expectedEnvironment: 'production' }).length, 1);
});

test('a staging site must not be built against the Production API', () => {
  const info = { ...productionInfo, environment: 'staging', apiUrl: 'https://api.hudhudnest.com/api', netlifyContext: 'branch-deploy' };
  assert.equal(validateBuildInfo(info, { expectedEnvironment: 'staging' }).length, 1);
  assert.deepEqual(validateBuildInfo({ ...info, apiUrl: 'https://staging-api.hudhudnest.com/api' }, { expectedEnvironment: 'staging' }), []);
});

test('parseBuildInfo rejects the SPA fallback page and other documents', () => {
  assert.equal(parseBuildInfo('<!doctype html><html></html>'), null);
  assert.equal(parseBuildInfo('{"schema":2}'), null);
  assert.equal(parseBuildInfo('null'), null);
  assert.equal(parseBuildInfo(JSON.stringify(productionInfo)).environment, 'production');
});

test('the checker passes for production and fails for Staging, with distinct exit codes', async () => {
  const ok = capture();
  const original = globalThis.fetch;
  try {
    globalThis.fetch = fakeFetch(JSON.stringify(productionInfo));
    assert.equal(await main(['node', 'check'], ok), 0);
    assert.match(ok.lines[0], /OK https:\/\/hudhudnest\.com is a production build/);

    const bad = capture();
    globalThis.fetch = fakeFetch(JSON.stringify({ ...productionInfo, environment: 'staging' }));
    assert.equal(await main(['node', 'check', 'https://hudhudnest.com', '--expect', 'production'], bad), 1);
    assert.match(bad.lines[0], /FAIL/);

    const missing = capture();
    globalThis.fetch = fakeFetch('<!doctype html>');
    assert.equal(await main(['node', 'check'], missing), 1);

    const badArg = capture();
    assert.equal(await main(['node', 'check', '--expect', 'preview'], badArg), 2);
  } finally {
    globalThis.fetch = original;
  }
});

test('fetchLiveBuildInfo retries a transient failure and reports an unreachable site as an error', async () => {
  let calls = 0;
  const flaky = async () => {
    calls += 1;
    if (calls < 2) throw new Error('socket hang up');
    return { ok: true, status: 200, text: async () => JSON.stringify(productionInfo) };
  };
  const info = await fetchLiveBuildInfo('https://hudhudnest.com/', { fetchImpl: flaky, retryDelayMs: 0 });
  assert.equal(info.environment, 'production');
  assert.equal(calls, 2);

  const down = async () => ({ ok: false, status: 503, text: async () => '' });
  await assert.rejects(fetchLiveBuildInfo('https://hudhudnest.com', { fetchImpl: down, attempts: 2, retryDelayMs: 0 }), /could not reach/);
});

test('fetchLiveBuildInfo asks for a fresh copy', async () => {
  let requested;
  await fetchLiveBuildInfo('https://hudhudnest.com', {
    now: () => 42,
    fetchImpl: async (url) => {
      requested = url;
      return { ok: true, status: 200, text: async () => '{}' };
    }
  });
  assert.equal(requested, 'https://hudhudnest.com/build-info.json?cb=42');
});

test('expectedCommit: the live build must come from that commit (full or short sha)', () => {
  const info = { ...productionInfo, commit: 'ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12' };
  const check = (expectedCommit) => validateBuildInfo(info, { expectedEnvironment: 'production', expectedCommit });
  assert.deepEqual(check('ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12'), []);
  assert.deepEqual(check('ab12cd3'), []);
  assert.match(check('ffffffff')[0], /from commit ab12cd3, but ffffff/);
  assert.equal(check('ab12').length, 1, 'a sha shorter than 7 characters is never enough');
  assert.equal(validateBuildInfo({ ...info, commit: null }, { expectedEnvironment: 'production', expectedCommit: 'ab12cd3' }).length, 1);
  assert.deepEqual(validateBuildInfo(info, { expectedEnvironment: 'production' }), [], 'no expectation, no check');
});

test('the checker --commit flag compares the live commit and rejects a malformed sha', async () => {
  const original = globalThis.fetch;
  try {
    const commit = 'ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12';
    globalThis.fetch = fakeFetch(JSON.stringify({ ...productionInfo, commit }));
    assert.equal(await main(['node', 'check', '--commit', commit.slice(0, 10)], capture()), 0);

    const stale = capture();
    assert.equal(await main(['node', 'check', 'https://hudhudnest.com', '--commit', '1234567'], stale), 1);
    assert.match(stale.lines.join("\n"), /but 1234567 was expected/);

    assert.equal(await main(['node', 'check', '--commit', 'main'], capture()), 2);
  } finally {
    globalThis.fetch = original;
  }
});

// --- check:live --api: the API URL baked into the build must be exactly the expected one -----------------------

const STAGING_API = 'https://propertyapi-staging-api.onrender.com/api';
const stagingInfo = {
  ...productionInfo,
  environment: 'staging',
  apiUrl: STAGING_API,
  netlifyContext: 'branch-deploy',
  branch: 'staging'
};
const checkApi = (info, expectedApiUrl, expectedEnvironment = 'staging') =>
  validateBuildInfo(info, { expectedEnvironment, expectedApiUrl });

test('--api: the expected API URL equals the one in the build (scheme/host case, default port, trailing slash ignored)', () => {
  assert.deepEqual(checkApi(stagingInfo, STAGING_API), []);
  assert.deepEqual(checkApi(stagingInfo, `${STAGING_API}/`), []);
  assert.deepEqual(checkApi(stagingInfo, 'HTTPS://PropertyAPI-Staging-API.onrender.com:443/api//'), []);
  assert.deepEqual(checkApi({ ...stagingInfo, apiUrl: `${STAGING_API}/` }, STAGING_API), []);
});

test('--api: a different API host is rejected and both URLs are named', () => {
  const problems = checkApi({ ...stagingInfo, apiUrl: 'https://other-staging-api.onrender.com/api' }, STAGING_API);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /API_URL=https:\/\/other-staging-api\.onrender\.com\/api, but https:\/\/propertyapi-staging-api\.onrender\.com\/api was expected/);
});

test('--api: the Production API is rejected when Staging is expected, with and without --api', () => {
  const prodApi = 'https://api.hudhudnest.com/api';
  const info = { ...stagingInfo, apiUrl: prodApi };
  // Expecting the Production API on a Staging site is no escape hatch: the Production-host rule still fires.
  const sameAsExpected = checkApi(info, prodApi);
  assert.equal(sameAsExpected.length, 1);
  assert.match(sameAsExpected[0], /is the Production API/);
  // And a mismatch reports both problems.
  const mismatch = checkApi(info, STAGING_API);
  assert.equal(mismatch.length, 2);
  assert.ok(mismatch.some((problem) => /was expected/.test(problem)));
  assert.ok(mismatch.some((problem) => /is the Production API/.test(problem)));
});

test('--api: "staging" somewhere that is not the host never makes a different host acceptable', () => {
  const lookalikes = [
    'https://propertyapi-staging-api.onrender.com.evil.example/api',
    'https://evil.example/propertyapi-staging-api.onrender.com/api',
    'https://evil.example/api?host=propertyapi-staging-api.onrender.com',
    'https://staging.api.hudhudnest.com/api',
    'https://propertyapi-staging-api.onrender.com@evil.example/api',
    'https://evil.example:443/api#propertyapi-staging-api.onrender.com'
  ];
  for (const apiUrl of lookalikes) {
    const problems = checkApi({ ...stagingInfo, apiUrl }, STAGING_API);
    assert.ok(problems.length >= 1, `${apiUrl} must be rejected`);
  }
  // The same lookalikes are not accepted as the EXPECTED value either: a user-info/query/fragment URL is invalid.
  assert.match(checkApi(stagingInfo, lookalikes[2])[0], /expected API URL is not a valid/);
  assert.match(checkApi(stagingInfo, lookalikes[4])[0], /expected API URL is not a valid/);
});

test('--api: a different port is rejected', () => {
  assert.equal(checkApi({ ...stagingInfo, apiUrl: 'https://propertyapi-staging-api.onrender.com:8443/api' }, STAGING_API).length, 1);
  assert.equal(checkApi(stagingInfo, 'https://propertyapi-staging-api.onrender.com:8443/api').length, 1);
  assert.equal(checkApi({ ...stagingInfo, apiUrl: 'http://propertyapi-staging-api.onrender.com/api' }, STAGING_API).length, 1, 'scheme matters');
});

test('--api: a different path is rejected, including a missing /api and dot segments', () => {
  assert.equal(checkApi({ ...stagingInfo, apiUrl: 'https://propertyapi-staging-api.onrender.com' }, STAGING_API).length, 1);
  assert.equal(checkApi({ ...stagingInfo, apiUrl: 'https://propertyapi-staging-api.onrender.com/api/v2' }, STAGING_API).length, 1);
  assert.equal(checkApi({ ...stagingInfo, apiUrl: 'https://propertyapi-staging-api.onrender.com/API' }, STAGING_API).length, 1, 'paths are case-sensitive');
  // A dot segment is not "repaired" into /api: the value is invalid, so it cannot match.
  const dotted = checkApi({ ...stagingInfo, apiUrl: 'https://propertyapi-staging-api.onrender.com/x/../api' }, STAGING_API);
  assert.match(dotted[0], /not a valid URL/);
});

test('--api: an invalid URL never becomes an accepted value', () => {
  for (const bad of ['', '   ', 'not a url', 'propertyapi-staging-api.onrender.com/api', 'ftp://propertyapi-staging-api.onrender.com/api', 'https://', '//host/api', 'https://u:p@host.example/api', 'https://host.example/api?x=1', 'https://host.example\\api', null, 42]) {
    assert.equal(normalizeApiUrl(bad), null, `${JSON.stringify(bad)} must not normalise`);
  }
  assert.match(checkApi(stagingInfo, 'not a url')[0], /expected API URL is not a valid/);
  assert.match(checkApi({ ...stagingInfo, apiUrl: 'not a url' }, STAGING_API)[0], /not a valid URL, but https:\/\/propertyapi-staging-api/);
  assert.match(checkApi({ ...stagingInfo, apiUrl: null }, STAGING_API)[0], /records no API URL/);
  assert.match(checkApi({ ...stagingInfo, apiUrl: '' }, STAGING_API)[0], /records no API URL/);
});

test('--api: user info in the live API URL is never printed', () => {
  const secret = 'hunter2-not-a-real-secret';
  const problems = checkApi({ ...stagingInfo, apiUrl: `https://user:${secret}@api.hudhudnest.com/api?token=${secret}` }, STAGING_API);
  assert.ok(problems.length >= 1);
  assert.ok(!problems.join('\n').includes(secret));
});

test('no --api keeps the previous behaviour exactly', () => {
  assert.deepEqual(validateBuildInfo(stagingInfo, { expectedEnvironment: 'staging' }), []);
  assert.deepEqual(validateBuildInfo({ ...stagingInfo, apiUrl: null }, { expectedEnvironment: 'staging' }), []);
  assert.deepEqual(validateBuildInfo({ ...stagingInfo, apiUrl: 'https://anything-else.example/api' }, { expectedEnvironment: 'staging' }), []);
  assert.equal(validateBuildInfo({ ...stagingInfo, apiUrl: 'https://api.hudhudnest.com/api' }, { expectedEnvironment: 'staging' }).length, 1);
  assert.deepEqual(validateBuildInfo(productionInfo, { expectedEnvironment: 'production', expectedApiUrl: null }), []);
});

test('the checker --api flag: match passes, mismatch fails with exit 1, a malformed value is a usage error (2) before any request', async () => {
  const original = globalThis.fetch;
  let requests = 0;
  try {
    globalThis.fetch = async () => {
      requests += 1;
      return { ok: true, status: 200, text: async () => JSON.stringify(stagingInfo) };
    };
    const site = 'https://staging--hudhudnest.netlify.app';

    const ok = capture();
    assert.equal(await main(['node', 'check', site, '--expect', 'staging', '--api', `${STAGING_API}/`], ok), 0);
    assert.match(ok.lines[0], /OK .* is a staging build.*API URL https:\/\/propertyapi-staging-api\.onrender\.com\/api confirmed/);

    // The flag may come before the URL; the site is still found.
    assert.equal(await main(['node', 'check', '--api', STAGING_API, '--expect', 'staging', site], capture()), 0);

    const wrong = capture();
    assert.equal(await main(['node', 'check', site, '--expect', 'staging', '--api', 'https://propertyapi-staging-api.onrender.com/other'], wrong), 1);
    assert.match(wrong.lines.join('\n'), /FAIL .*\+ API URL/);
    assert.match(wrong.lines.join('\n'), /was expected/);

    const before = requests;
    for (const argv of [
      ['--api', 'not a url'],
      ['--api'],
      ['--api', '--expect', 'staging'],
      ['--api', 'https://user:pw@host.example/api']
    ]) {
      const bad = capture();
      assert.equal(await main(['node', 'check', site, ...argv], bad), 2);
      assert.ok(!bad.lines.join('\n').includes('pw@'), 'the rejected value is not echoed');
    }
    assert.equal(requests, before, 'a usage error makes no request');

    // Without --api nothing changes.
    assert.equal(await main(['node', 'check', site, '--expect', 'staging'], capture()), 0);
  } finally {
    globalThis.fetch = original;
  }
});

// A Staging site on the VPS is a production-configuration build against the Staging API (deploy/web/README.md).
test('--expect vps-staging accepts exactly the VPS Staging build and nothing else', () => {
  const STAGING = 'https://staging-api.hudhudnest.com/api';
  const good = { schema: 1, environment: 'production', branch: 'staging', netlifyContext: 'branch-deploy', apiUrl: STAGING, commit: 'a'.repeat(40) };
  const check = (info, extra = {}) => validateBuildInfo(info, { expectedEnvironment: 'vps-staging', expectedApiUrl: STAGING, expectedCommit: 'a'.repeat(40), ...extra });
  assert.deepEqual(check(good), []);
  assert.match(check({ ...good, environment: 'staging' }).join(' '), /production-configuration build/);
  assert.match(check({ ...good, branch: 'release' }).join(' '), /staging context/);
  assert.match(check({ ...good, apiUrl: 'https://api.hudhudnest.com/api' }).join(' '), /was expected/);
  assert.match(check({ ...good, apiUrl: 'https://api.hudhudnest.com/api' }).join(' '), /Production API/);
  assert.match(check({ ...good, apiUrl: null }).join(' '), /was expected/);
  assert.match(check(good, { expectedCommit: 'b'.repeat(40) }).join(' '), /was expected/);
  assert.match(check(good, { expectedApiUrl: null }).join(' '), /needs the exact Staging API URL/);
  assert.match(check(null).join(' '), /did not serve/);
  // The two existing expectations keep refusing this build, so a VPS Staging build can never pass as production or as a Netlify Staging build.
  assert.notDeepEqual(validateBuildInfo(good, { expectedEnvironment: 'production' }), []);
  assert.notDeepEqual(validateBuildInfo(good, { expectedEnvironment: 'staging' }), []);
});

test('check-live: vps-staging needs --api and is a usage error without it', async () => {
  const lines = [];
  const log = { log: (m) => lines.push(m), error: (m) => lines.push(m) };
  assert.equal(await main(['node', 'check', 'https://staging.example', '--expect', 'vps-staging'], log), 2);
  assert.match(lines.join('\n'), /needs --api/);
});
