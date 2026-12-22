// A PR preview / Staging build must report CSP violations to, and allow, ITS OWN API - never the production one -
// while Production keeps exactly the policy it had in netlify.toml. Found on the Deploy Preview of PR #411 (2026-12-22):
// the preview posted CSP reports to https://api.hudhudnest.com/api/security/csp-report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { buildCspReportOnly, resolveCspApiOrigin, PRODUCTION_API_ORIGIN } from './csp.mjs';
import { buildHeadersFile, PRIVATE_PATHS } from './private-paths.mjs';

const STAGING_API_URL = 'https://staging-api.hudhudnest.com/api';
const policyFor = (input) => buildCspReportOnly({ apiOrigin: resolveCspApiOrigin(input) });
const directive = (csp, name) => csp.split('; ').find((d) => d.startsWith(`${name} `));

test('Production: the production API is allowed and receives the reports', () => {
  const csp = policyFor({ production: true });
  assert.ok(directive(csp, 'connect-src').includes('https://api.hudhudnest.com wss://api.hudhudnest.com'));
  assert.ok(csp.endsWith('report-uri https://api.hudhudnest.com/api/security/csp-report'));
});

test('Production does not follow API_URL: a wrong value cannot redirect the reports', () => {
  assert.equal(resolveCspApiOrigin({ production: true, apiUrl: STAGING_API_URL }), PRODUCTION_API_ORIGIN);
  assert.equal(policyFor({ production: true, apiUrl: STAGING_API_URL }), policyFor({ production: true }));
});

test('a preview / Staging build reports to and allows its own API and names the production API nowhere', () => {
  const csp = policyFor({ production: false, apiUrl: STAGING_API_URL });
  assert.ok(csp.endsWith('report-uri https://staging-api.hudhudnest.com/api/security/csp-report'));
  assert.ok(directive(csp, 'connect-src').includes('https://staging-api.hudhudnest.com wss://staging-api.hudhudnest.com'));
  assert.ok(!/(^|[/.])api\.hudhudnest\.com/.test(csp.replace(/staging-api\.hudhudnest\.com/g, '')), 'the production API host leaked into a non-production policy');
});

test('no usable API_URL (local build, plain http, credentials, garbage): no API host and no reports at all', () => {
  for (const apiUrl of [undefined, '', 'not a url', 'http://localhost:5099/api', 'https://user:pw@staging-api.hudhudnest.com/api']) {
    const csp = policyFor({ production: false, apiUrl });
    assert.ok(!csp.includes('report-uri'), `reports must not be sent for API_URL=${apiUrl}`);
    assert.ok(!csp.includes('hudhudnest.com'), `no API host expected for API_URL=${apiUrl}`);
  }
});

test('every variant keeps the hard guarantees and stays report-only', () => {
  for (const csp of [policyFor({ production: true }), policyFor({ production: false, apiUrl: STAGING_API_URL }), policyFor({ production: false })]) {
    assert.ok(!csp.includes('unsafe-eval'));
    for (const d of ["default-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self' https://appleid.apple.com"]) {
      assert.ok(csp.split('; ').includes(d), `policy lost ${d}`);
    }
    assert.ok(!csp.includes('fonts.googleapis.com') && !csp.includes('fonts.gstatic.com'));
  }
});

test('the headers file carries the policy once, site-wide, as report-only', () => {
  const file = buildHeadersFile(PRIVATE_PATHS, { csp: policyFor({ production: true }) });
  assert.equal(file.match(/Content-Security-Policy-Report-Only:/g).length, 1);
  assert.ok(!/^ {2}Content-Security-Policy:/m.test(file), 'must not become enforcing');
  assert.match(file, /^\/\*\n {2}Content-Security-Policy-Report-Only: /m);
  assert.ok(!buildHeadersFile().includes('Content-Security-Policy'), 'no policy is written unless one is passed');
});

test('the generator builds the policy from the Netlify context and API_URL, and netlify.toml no longer holds one', () => {
  const generator = readFileSync(new URL('../generate-robots.mjs', import.meta.url), 'utf8');
  assert.match(generator, /resolveCspApiOrigin\(\{ production: isProduction, apiUrl: process\.env\.API_URL \}\)/);
  assert.match(generator, /buildHeadersFile\(PRIVATE_PATHS, \{ blockAll: !isProduction, csp \}\)/);
  const toml = readFileSync(new URL('../../netlify.toml', import.meta.url), 'utf8');
  assert.ok(!/^\s*Content-Security-Policy/m.test(toml));
});
