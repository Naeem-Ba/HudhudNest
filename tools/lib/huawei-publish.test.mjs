import assert from 'node:assert/strict';
import { constants, generateKeyPairSync, verify } from 'node:crypto';
import { test } from 'node:test';

import { apiAppId, parseServiceAccount, publishToAppGallery, serviceAccountToken } from './huawei-publish.mjs';

const ok = { code: 0, msg: 'success' };
// A key pair made for this run, in the shape of the file AppGallery Connect downloads.
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const account = {
  key_id: 'key-1',
  sub_account: '100000001',
  private_key: keys.privateKey.export({ type: 'pkcs8', format: 'pem' })
};

/** Fake AppGallery: answers by endpoint and records every request. */
function fakeHuawei({ states = [0], submit = [ok], upload = { ret: ok } } = {}) {
  const requests = [];
  const reply = body => new Response(JSON.stringify(body), { status: 200 });
  const fetchFn = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    requests.push({ url, pathname, searchParams, init });
    if (pathname.endsWith('/upload-url/for-obs')) {
      return reply({
        ...upload,
        urlInfo: {
          url: 'https://obs.example.com/object-1',
          method: 'PUT',
          headers: { Authorization: 'signed', Host: 'obs.example.com', 'Content-Type': 'application/octet-stream' },
          objectId: 'object-1'
        }
      });
    }
    if (pathname.endsWith('/object-1')) return new Response('', { status: 200 });
    if (pathname.endsWith('/app-file-info')) return reply({ ret: ok, pkgVersion: ['900'] });
    if (pathname.endsWith('/compile/status')) return reply({ ret: ok, pkgStateList: [{ successStatus: states.shift() }] });
    if (pathname.endsWith('/app-submit')) return reply({ ret: submit.shift() });
    throw new Error(`unexpected request ${url}`);
  };
  return { fetchFn, requests };
}

const run = (huawei, options = {}) =>
  publishToAppGallery({
    serviceAccount: JSON.stringify(account),
    appId: '120205567',
    apk: Buffer.from('apk-bytes'),
    fileName: 'HudhudNest-9.9.9.apk',
    submit: true,
    fetchFn: huawei.fetchFn,
    sleep: async () => {},
    log: () => {},
    ...options
  });

const paths = huawei => huawei.requests.map(r => r.pathname.split('/').pop());

test('uploads, binds the file, waits for processing, then submits', async () => {
  const huawei = fakeHuawei({ states: [1, 0] });
  assert.deepEqual(await run(huawei), { packageId: '900', submitted: true });
  assert.deepEqual(paths(huawei), ['for-obs', 'object-1', 'app-file-info', 'status', 'status', 'app-submit']);

  const [upload, put, info] = huawei.requests;
  assert.match(upload.init.headers.Authorization, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal(upload.init.headers.client_id, undefined);
  assert.equal(upload.searchParams.get('chineseMainlandFlag'), '0');
  assert.equal(upload.searchParams.get('contentLength'), '9');
  assert.equal(upload.searchParams.get('sha256').length, 64);
  assert.equal(put.init.headers.Authorization, 'signed');
  assert.equal(put.init.headers.Host, undefined);
  assert.deepEqual(JSON.parse(info.init.body), {
    fileType: 5,
    files: [{ fileName: 'HudhudNest-9.9.9.apk', fileDestUrl: 'object-1' }]
  });
});

test('does not submit unless asked to', async () => {
  const huawei = fakeHuawei();
  assert.deepEqual(await run(huawei, { submit: false }), { packageId: '900', submitted: false });
  assert.ok(!paths(huawei).includes('app-submit'));
});

test('retries a submit while Huawei is still processing', async () => {
  const huawei = fakeHuawei({ submit: [{ code: 204144660, msg: 'It may take 2-5 minutes' }, ok] });
  assert.equal((await run(huawei)).submitted, true);
  assert.equal(paths(huawei).filter(p => p === 'app-submit').length, 2);
});

test('fails on a rejected package, a refused submit and an API error', async () => {
  await assert.rejects(run(fakeHuawei({ states: [2] })), /could not process/);
  await assert.rejects(run(fakeHuawei({ states: [1, 1] }), { maxPolls: 2 }), /still being processed/);
  await assert.rejects(run(fakeHuawei({ submit: [{ code: 204144641, msg: 'refused' }] })), /204144641 refused/);
  await assert.rejects(run(fakeHuawei({ upload: { ret: '{"code":403,"msg":"denied"}' } })), /upload URL: 403 denied/);
});

test('signs the one-hour PS256 token Huawei describes', () => {
  const [header, payload, signature] = serviceAccountToken(account, 1_700_000_000_500).split('.');
  const decode = part => JSON.parse(Buffer.from(part, 'base64url').toString());
  assert.deepEqual(decode(header), { kid: 'key-1', typ: 'JWT', alg: 'PS256' });
  assert.deepEqual(decode(payload), {
    aud: 'https://oauth-login.cloud.huawei.com/oauth2/v3/token',
    iss: '100000001',
    iat: 1_700_000_000,
    exp: 1_700_003_600
  });
  const pss = { key: keys.publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 };
  assert.ok(verify('sha256', Buffer.from(`${header}.${payload}`), pss, Buffer.from(signature, 'base64url')));
});

test('a bad credential file fails before any request and never echoes its content', async () => {
  const hidden = 'not-a-real-value';
  const quiet = expected => error => expected.test(error.message) && !error.message.includes(hidden);
  assert.throws(() => parseServiceAccount(`${hidden} {`), quiet(/not valid JSON/));
  assert.throws(() => parseServiceAccount(JSON.stringify({ key_id: hidden })), quiet(/no private_key, sub_account/));
  assert.throws(() => serviceAccountToken({ ...account, private_key: hidden }), quiet(/could not be used to sign/));

  const huawei = fakeHuawei();
  await assert.rejects(run(huawei, { serviceAccount: '{}' }), /service account/);
  assert.equal(huawei.requests.length, 0);
});

test('reads the API app id from the store link id', () => {
  assert.equal(apiAppId('C120205567'), '120205567');
  assert.throws(() => apiAppId(''), /C123456789/);
});
