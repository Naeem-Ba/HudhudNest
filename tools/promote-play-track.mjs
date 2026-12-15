// Promotes an existing Google Play release from one track to another (e.g. Internal testing -> Closed
// testing "alpha") through the Android Publisher API, then commits the edit for review.
//
// Env:
//   PLAY_SERVICE_ACCOUNT_JSON  service account key JSON (same secret the upload step uses)
//   PACKAGE_NAME               default com.hudhudnest.app
//   FROM_TRACK                 default internal
//   TO_TRACK                   default alpha (Closed testing)
//   VERSION_CODE               optional; default = highest versionCode completed on FROM_TRACK
//   RELEASE_NOTES_EN / RELEASE_NOTES_AR  release notes (each at most 500 characters)
//   DRY_RUN                    "true" builds and validates the edit but does not commit it
import { createSign } from 'node:crypto';

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

const env = process.env;
const PKG = env.PACKAGE_NAME || 'com.hudhudnest.app';
const FROM = env.FROM_TRACK || 'internal';
const TO = env.TO_TRACK || 'alpha';
const DRY_RUN = env.DRY_RUN === 'true';
const WANTED = env.VERSION_CODE ? String(env.VERSION_CODE).trim() : '';

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(JSON.stringify({
    iss: sa.client_email,
    scope: SCOPE,
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claims}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const response = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const body = await response.json();
  if (!response.ok) fail(`Token request failed: ${JSON.stringify(body)}`);
  return body.access_token;
}

async function play(token, method, path, body) {
  const response = await fetch(`${API}/${PKG}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : {};
  if (!response.ok) fail(`${method} ${path} -> ${response.status}: ${text}`);
  return data;
}

function releaseNotes() {
  const notes = [];
  if (env.RELEASE_NOTES_EN) notes.push({ language: 'en-US', text: env.RELEASE_NOTES_EN.slice(0, 500) });
  if (env.RELEASE_NOTES_AR) notes.push({ language: 'ar', text: env.RELEASE_NOTES_AR.slice(0, 500) });
  return notes;
}

const sa = JSON.parse(env.PLAY_SERVICE_ACCOUNT_JSON || 'null');
if (!sa?.private_key || !sa?.client_email) fail('PLAY_SERVICE_ACCOUNT_JSON is missing or invalid.');

const token = await accessToken(sa);
const edit = await play(token, 'POST', '/edits', {});
const editId = edit.id;

const source = await play(token, 'GET', `/edits/${editId}/tracks/${FROM}`);
const completed = (source.releases || []).filter((r) => r.status === 'completed' && r.versionCodes?.length);
let release;
if (WANTED) {
  release = completed.find((r) => r.versionCodes.map(String).includes(WANTED));
  if (!release) fail(`versionCode ${WANTED} is not completed on the ${FROM} track.`);
} else {
  release = completed
    .slice()
    .sort((a, b) => Math.max(...b.versionCodes.map(Number)) - Math.max(...a.versionCodes.map(Number)))[0];
  if (!release) fail(`No completed release on the ${FROM} track.`);
}

const target = await play(token, 'GET', `/edits/${editId}/tracks/${TO}`).catch(() => ({ releases: [] }));
console.log(`Current ${TO} releases: ${JSON.stringify((target.releases || []).map((r) => ({ name: r.name, versionCodes: r.versionCodes, status: r.status })))}`);
console.log(`Promoting ${release.name} (versionCodes ${release.versionCodes.join(', ')}) from ${FROM} to ${TO}`);

const notes = releaseNotes();
await play(token, 'PUT', `/edits/${editId}/tracks/${TO}`, {
  track: TO,
  releases: [{
    name: release.name,
    versionCodes: release.versionCodes,
    status: 'completed',
    ...(notes.length ? { releaseNotes: notes } : {}),
  }],
});

if (DRY_RUN) {
  await play(token, 'POST', `/edits/${editId}:validate`, {}).catch((error) => fail(String(error)));
  console.log('DRY_RUN: edit prepared and validated; not committed.');
} else {
  const committed = await play(token, 'POST', `/edits/${editId}:commit`, {});
  console.log(`Committed edit ${committed.id}. ${TO} now has ${release.name} (sent for Google review).`);
}
