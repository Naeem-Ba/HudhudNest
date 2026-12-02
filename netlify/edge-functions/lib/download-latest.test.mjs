// Run with: node --test netlify/edge-functions/lib/download-latest.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { buildDownloadPage } from '../../../tools/lib/download-page.mjs';
import { RELEASES_PREFIX, handleDownload, resolveLatestRelease } from './download-latest.mjs';

const config = JSON.parse(readFileSync(new URL('../../../deep-links.config.json', import.meta.url), 'utf8'));
const approved = JSON.parse(readFileSync(new URL('../../../downloads/android-release.json', import.meta.url), 'utf8'));
const STATIC = { ...approved, versionName: '1.4.0', versionCode: 7 };

const SHA = 'ab'.repeat(32);
const NEW_URL = `${RELEASES_PREFIX}v9.8.7/HudhudNest-9.8.7.apk`;
const TAG_URL = 'https://github.com/Naeem-Ba/HudhudNest-Releases/releases/tag/v9.8.7';

function github({ location = TAG_URL, checksum = `${SHA}  HudhudNest-9.8.7.apk\n`, size = '17000000', fileStatus = 200 } = {}) {
  return async url => {
    if (url.endsWith('/releases/latest')) return new Response(null, { status: 302, headers: { location } });
    if (url === `${NEW_URL}.sha256`) return new Response(checksum);
    if (url === NEW_URL) {
      return new Response(null, {
        status: fileStatus,
        headers: { 'content-length': size, 'last-modified': 'Wed, 02 Dec 2026 19:50:00 GMT' }
      });
    }
    throw new Error(`unexpected request ${url}`);
  };
}

const offline = async () => {
  throw new Error('offline');
};
const request = path => new Request(`https://hudhudnest.com${path}`);
const origin = response => ({ next: async () => response });
const staticRedirect = (to = STATIC.url) => new Response(null, { status: 302, headers: { location: to } });
const staticPage = release =>
  new Response(buildDownloadPage(config, { release }).html, {
    headers: { 'content-type': 'text/html; charset=UTF-8', etag: '"x"', 'x-frame-options': 'DENY' }
  });

test('the fixed prefix is the one deep-links.config.json allows', () => {
  assert.equal(RELEASES_PREFIX, config.downloads.android.urlPrefix);
});

test('/download/android redirects to the newest release', async () => {
  const response = await handleDownload(request('/download/android'), origin(staticRedirect()), { fetchImpl: github() });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), NEW_URL);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('a reply that points elsewhere, is incomplete or fails keeps the approved static redirect', async () => {
  const bad = [
    offline,
    github({ location: 'https://evil.example/releases/tag/v9.8.7' }),
    github({ location: 'https://github.com/Naeem-Ba/HudhudNest-Releases/releases/tag/nightly' }),
    github({ checksum: 'not a checksum' }),
    github({ checksum: `${SHA}  Other.apk` }),
    github({ size: '0' }),
    github({ fileStatus: 404 })
  ];
  for (const fetchImpl of bad) {
    const fallback = staticRedirect();
    assert.equal(await handleDownload(request('/download/android'), origin(fallback), { fetchImpl }), fallback);
  }
});

test('a withdrawn download stays withdrawn', async () => {
  const withdrawn = staticRedirect('/download');
  assert.equal(await handleDownload(request('/download/android'), origin(withdrawn), { fetchImpl: github() }), withdrawn);
  const response = await handleDownload(request('/download'), origin(staticPage(null)), { fetchImpl: offline });
  // The style sheet and script mention the card class, so look for the card itself and its live values.
  assert.doesNotMatch(await response.text(), /class="card card--android card--direct|<!--release:|\.apk/);
});

test('the page shows the facts of the newest release in every language and keeps its headers', async () => {
  const response = await handleDownload(request('/download'), origin(staticPage(STATIC)), { fetchImpl: github() });
  const html = await response.text();
  assert.equal(html.split(SHA).length - 1, 4);
  assert.ok(!html.includes(STATIC.sha256));
  assert.ok(html.includes('<!--release:version-->9.8.7<!--/release:version-->'));
  assert.ok(html.includes('16.2 MB'));
  assert.match(html, /2 December 2026/);
  assert.match(html, /HudhudNest-9\.8\.7\.apk/);
  assert.ok(!html.includes('HudhudNest-1.4.0.apk'));
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(response.headers.get('etag'), null);
});

test('with GitHub unreachable the page is served as built', async () => {
  const response = await handleDownload(request('/download'), origin(staticPage(STATIC)), { fetchImpl: offline });
  assert.equal(await response.text(), buildDownloadPage(config, { release: STATIC }).html);
});

test('the kill switch leaves the request to the static site', async () => {
  const result = await handleDownload(request('/download/android'), origin(staticRedirect()), {
    enabled: false,
    fetchImpl: github()
  });
  assert.equal(result, undefined);
});

test('resolveLatestRelease reports the date of the file', async () => {
  const release = await resolveLatestRelease(github());
  assert.equal(release.releasedAt.toISOString().slice(0, 10), '2026-12-02');
});
