// Uploads a signed APK to Huawei AppGallery Connect and, when asked, submits it for review.
// Publishing API (read 2026-12-13): upload-url/for-obs, app-file-info, package/compile/status, app-submit
// under https://developer.huawei.com/consumer/en/doc/AppGallery-connect-References/ .
// Auth is a Service Account (read 2026-12-14, .../AppGallery-connect-Guides/agcapi-getstarted-0000001111845114):
// a PS256 JWT signed with the account's private key is the bearer token; there is no token request.
// Network, clock and log are injected so the tests run without Huawei.

import { constants, createHash, sign } from 'node:crypto';

const API = 'https://connect-api.cloud.huawei.com/api';
const TOKEN_AUDIENCE = 'https://oauth-login.cloud.huawei.com/oauth2/v3/token';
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

/** Reads the credential file AppGallery Connect downloads when a Service Account is created. */
export function parseServiceAccount(json) {
  let account;
  try {
    account = JSON.parse(json);
  } catch {
    // The parser's own message quotes the input, which would put part of the key in the CI log.
    throw new Error('service account: the value is not valid JSON; paste the whole downloaded file.');
  }
  const missing = ['key_id', 'private_key', 'sub_account'].filter(name => !account?.[name]);
  if (missing.length) throw new Error(`service account: the file has no ${missing.join(', ')}.`);
  return account;
}

/** The bearer token Huawei documents for Service Accounts, valid for one hour. */
export function serviceAccountToken({ key_id: kid, private_key: privateKey, sub_account: iss }, nowMs = Date.now()) {
  const iat = Math.floor(nowMs / 1000);
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims = { aud: TOKEN_AUDIENCE, iss, iat, exp: iat + 3600 };
  const unsigned = `${encode({ kid, typ: 'JWT', alg: 'PS256' })}.${encode(claims)}`;
  let signature;
  try {
    signature = sign('sha256', Buffer.from(unsigned), {
      key: privateKey,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: constants.RSA_PSS_SALTLEN_DIGEST
    });
  } catch {
    throw new Error('service account: private_key could not be used to sign.');
  }
  return `${unsigned}.${signature.toString('base64url')}`;
}

export async function publishToAppGallery({
  serviceAccount,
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
  const headers = { Authorization: `Bearer ${serviceAccountToken(parseServiceAccount(serviceAccount))}` };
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
