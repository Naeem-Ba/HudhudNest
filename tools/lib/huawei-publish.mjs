// Uploads a signed APK to Huawei AppGallery Connect and, when asked, submits it for review.
// Publishing API (read 2026-12-13): token, upload-url/for-obs, app-file-info, package/compile/status, app-submit
// under https://developer.huawei.com/consumer/en/doc/AppGallery-connect-References/ .
// Network, clock and log are injected so the tests run without Huawei.

import { createHash } from 'node:crypto';

const API = 'https://connect-api.cloud.huawei.com/api';
// app-submit answers this while the package is still being processed.
const STILL_PROCESSING = 204144660;
const PACKAGE_OK = 0;
const PACKAGE_FAILED = 2;

/** `ret` is documented as an object in some responses and as a JSON string in others. */
function readRet(body) {
  const ret = body?.ret;
  return typeof ret === 'string' ? JSON.parse(ret) : ret;
}

async function call(fetchFn, what, url, init) {
  const response = await fetchFn(url, init);
  const text = await response.text();
  if (!response.ok) throw new Error(`${what}: HTTP ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

function assertOk(what, body) {
  const ret = readRet(body);
  if (ret?.code !== 0) throw new Error(`${what}: ${ret?.code ?? 'no result code'} ${ret?.msg ?? ''}`.trim());
}

/** The store link id is "C" + the numeric app id the API expects. */
export function apiAppId(storeAppId) {
  const match = /^C(\d{6,12})$/.exec(storeAppId ?? '');
  if (!match) throw new Error(`stores.huawei.appId must look like C123456789, got "${storeAppId}"`);
  return match[1];
}

export async function publishToAppGallery({
  clientId,
  clientSecret,
  appId,
  apk,
  fileName,
  submit,
  fetchFn = fetch,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  log = console.log,
  pollSeconds = 30,
  maxPolls = 12
}) {
  const token = await call(fetchFn, 'token', `${API}/oauth2/v1/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret })
  });
  if (!token.access_token) {
    const ret = readRet(token);
    throw new Error(`token: ${ret?.code ?? 'no access_token'} ${ret?.msg ?? ''}`.trim());
  }
  const headers = { client_id: clientId, Authorization: `Bearer ${token.access_token}` };
  const api = (what, path, query, init = {}) =>
    call(fetchFn, what, `${API}/publish/v2/${path}?${new URLSearchParams(query)}`, {
      ...init,
      headers: { ...headers, 'Content-Type': 'application/json' }
    });

  const upload = await api('upload URL', 'upload-url/for-obs', {
    appId,
    fileName,
    contentLength: String(apk.length),
    sha256: createHash('sha256').update(apk).digest('hex'),
    releaseType: '1',
    // Mandatory for accounts registered outside the Chinese mainland; the app is not distributed there.
    chineseMainlandFlag: '0'
  });
  assertOk('upload URL', upload);
  const { url, method, headers: uploadHeaders = {}, objectId } = upload.urlInfo;

  const signed = { ...uploadHeaders };
  for (const name of Object.keys(signed)) {
    // fetch derives Host from the URL; passing the same value again is rejected by some runtimes.
    if (name.toLowerCase() === 'host' && signed[name] === new URL(url).host) delete signed[name];
  }
  const put = await fetchFn(url, { method: method || 'PUT', headers: signed, body: apk });
  if (!put.ok) throw new Error(`file upload: HTTP ${put.status}`);
  log(`Uploaded ${fileName} (${apk.length} bytes).`);

  const info = await api('app file info', 'app-file-info', { appId }, {
    method: 'PUT',
    body: JSON.stringify({ fileType: 5, files: [{ fileName, fileDestUrl: objectId }] })
  });
  assertOk('app file info', info);
  const packageId = info.pkgVersion?.[0];
  if (!packageId) throw new Error('app file info: no package id returned');

  for (let poll = 1; ; poll += 1) {
    const status = await api('package status', 'package/compile/status', { appId, pkgIds: packageId });
    assertOk('package status', status);
    const state = status.pkgStateList?.[0]?.successStatus;
    if (state === PACKAGE_OK) break;
    if (state === PACKAGE_FAILED) throw new Error(`Huawei could not process the package ${packageId}.`);
    if (poll >= maxPolls) throw new Error(`Package ${packageId} is still being processed after ${maxPolls} checks.`);
    await sleep(pollSeconds * 1000);
  }
  log(`Package ${packageId} processed.`);

  if (!submit) return { packageId, submitted: false };

  for (let attempt = 1; ; attempt += 1) {
    const result = await api('submit', 'app-submit', { appId }, { method: 'POST' });
    if (readRet(result)?.code === STILL_PROCESSING && attempt < 5) {
      await sleep(120_000);
      continue;
    }
    assertOk('submit', result);
    log('Submitted for review; Huawei releases it when the review passes.');
    return { packageId, submitted: true };
  }
}
