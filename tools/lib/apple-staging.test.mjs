import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { main } from '../check-staging-apple.mjs';
import { STAGING_SITE_URL, checkStagingApple, resolveStagingApple } from './apple-staging.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const table = JSON.parse(readFileSync(join(here, 'apple-staging-cases.json'), 'utf8'));

test('the Staging site default here is the one environment.staging.ts uses', () => {
  assert.equal(table.siteUrl, STAGING_SITE_URL);
  const source = readFileSync(join(here, '..', '..', 'src', 'environments', 'environment.staging.ts'), 'utf8');
  assert.ok(source.includes(`|| '${STAGING_SITE_URL}'`));
});

for (const entry of table.cases) {
  test(`apple staging rules: ${entry.name}`, () => {
    const result = resolveStagingApple({ clientId: entry.clientId, redirectUri: entry.redirectUri, siteUrl: entry.siteUrl ?? table.siteUrl });
    assert.equal(result.ok, entry.ok);
    if (entry.ok) {
      assert.deepEqual({ clientId: result.clientId, redirectUri: result.redirectUri }, entry.expect);
    } else {
      assert.ok(result.reason.includes(entry.error), `${result.reason} should include "${entry.error}"`);
    }
  });
}

function capture() {
  const lines = [];
  return { lines, log: (line) => lines.push(line), error: (line) => lines.push(line) };
}

test('the build check: no Apple settings pass, a client id alone fails, a Staging callback passes', () => {
  assert.deepEqual(checkStagingApple({}), []);
  assert.deepEqual(checkStagingApple({ APPLE_REDIRECT_URI: 'https://hudhudnest.com/auth/apple/callback' }), [], 'no client id: Apple is off');

  const idOnly = capture();
  assert.equal(main({ APPLE_CLIENT_ID: 'svc.id' }, idOnly), 1);
  assert.match(idOnly.lines[0], /APPLE_REDIRECT_URI is missing/);

  const production = capture();
  assert.equal(main({ APPLE_CLIENT_ID: 'svc.id', APPLE_REDIRECT_URI: 'https://hudhudnest.com/auth/apple/callback' }, production), 1);
  assert.match(production.lines[0], /Production site/);

  assert.equal(main({ APPLE_CLIENT_ID: 'svc.id', APPLE_REDIRECT_URI: `${STAGING_SITE_URL}/auth/apple/callback` }, capture()), 0);
});

test('the build check follows SITE_URL, like the bundle does', () => {
  const env = { APPLE_CLIENT_ID: 'svc.id', APPLE_REDIRECT_URI: 'https://staging.example.test/auth/apple/callback' };
  assert.equal(checkStagingApple(env).length, 1, 'not on the default Staging site');
  assert.deepEqual(checkStagingApple({ ...env, SITE_URL: 'https://staging.example.test' }), []);
});

test('the build check never prints the client id or the rejected callback', () => {
  const out = capture();
  main({ APPLE_CLIENT_ID: 'secret-client-id-value', APPLE_REDIRECT_URI: 'https://u:topsecret@evil.example/x' }, out);
  const text = out.lines.join('\n');
  assert.ok(!text.includes('secret-client-id-value') && !text.includes('topsecret') && !text.includes('evil.example'));
});
