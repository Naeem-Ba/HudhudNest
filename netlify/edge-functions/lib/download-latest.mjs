// Pure logic behind netlify/edge-functions/download-latest.mjs: /download and /download/android always follow the
// release marked "Latest" in the public releases repository, without rebuilding or republishing the website.
//
// What is read from GitHub, and nothing else:
//   * HEAD <repo>/releases/latest      -> the redirect names the tag; only "vX.Y.Z" in that repository is accepted
//   * GET  <apk>.sha256                -> the fingerprint CI uploaded next to the APK
//   * HEAD <apk>                       -> proves the file exists; its size and date
// The download address is built here from the fixed prefix and the validated version, never copied from a reply.
//
// Anything unexpected returns null and the visitor gets the static page and redirect built from
// downloads/android-release.json, so a GitHub outage never removes the download. Withdrawing the download
// ("approved": false and a site publish) still wins: with no static offer nothing is added here.
// Rollback without a publish: mark an older release as "Latest" in the releases repository.

// Must equal downloads.android.urlPrefix in deep-links.config.json (pinned by download-latest.test.mjs).
export const RELEASES_PREFIX = 'https://github.com/Naeem-Ba/HudhudNest-Releases/releases/download/';

const REPO_RELEASES = RELEASES_PREFIX.slice(0, -'download/'.length);
const TAG_PATH = /^v(\d{1,3}\.\d{1,3}\.\d{1,3})$/;
const MAX_APK_BYTES = 150 * 1024 * 1024;
const TIMEOUT_MS = 4000;
const LOCALES = { ar: 'ar-u-nu-latn', en: 'en-GB', de: 'de-DE', tr: 'tr-TR' };

export function isAlwaysLatestEnabled(rawValue) {
  return String(rawValue ?? 'true').trim().toLowerCase() !== 'false';
}

function withTimeout(fetchImpl, url, init) {
  return fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
}

/** The newest published release, or null when it cannot be established completely. */
export async function resolveLatestRelease(fetchImpl) {
  try {
    const latest = await withTimeout(fetchImpl, `${REPO_RELEASES}latest`, { method: 'HEAD', redirect: 'manual' });
    const location = latest.headers.get('location') ?? '';
    const tagPrefix = `${REPO_RELEASES}tag/`;
    const versionName = location.startsWith(tagPrefix) ? TAG_PATH.exec(location.slice(tagPrefix.length))?.[1] : undefined;
    if (!versionName) return null;

    const fileName = `HudhudNest-${versionName}.apk`;
    const url = `${RELEASES_PREFIX}v${versionName}/${fileName}`;
    const [checksum, file] = await Promise.all([
      withTimeout(fetchImpl, `${url}.sha256`, { method: 'GET', redirect: 'follow' }),
      withTimeout(fetchImpl, url, { method: 'HEAD', redirect: 'follow' })
    ]);
    if (!checksum.ok || !file.ok) return null;

    const line = (await checksum.text()).trim();
    const match = /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(line);
    if (!match || match[2] !== fileName) return null;

    const sizeBytes = Number(file.headers.get('content-length'));
    if (!Number.isInteger(sizeBytes) || sizeBytes < 1024 || sizeBytes > MAX_APK_BYTES) return null;

    const modified = new Date(file.headers.get('last-modified') ?? '');
    return {
      versionName,
      url,
      sha256: match[1],
      sizeBytes,
      releasedAt: Number.isNaN(modified.getTime()) ? null : modified
    };
  } catch {
    return null;
  }
}

function humanSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function replaceMarked(html, name, value) {
  return html.replace(
    new RegExp(`(<!--release:${name}-->)[\\s\\S]*?(<!--/release:${name}-->)`, 'g'),
    (_, open, close) => `${open}${value}${close}`
  );
}

/** The version the static page offers, or null when it offers no direct download. */
export function offeredVersion(html) {
  return /<!--release:version-->(\d{1,3}\.\d{1,3}\.\d{1,3})/.exec(html)?.[1] ?? null;
}

/** The static page with the release facts replaced. Unchanged when it offers nothing or already shows this release. */
export function applyLatestToPage(html, release) {
  const shown = offeredVersion(html);
  if (!shown || shown === release.versionName) return html;

  let out = replaceMarked(html, 'version', release.versionName);
  out = replaceMarked(out, 'size', humanSize(release.sizeBytes));
  out = replaceMarked(out, 'sha', release.sha256);
  for (const [lang, locale] of Object.entries(LOCALES)) {
    const date = release.releasedAt
      ? new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(release.releasedAt)
      : '—';
    out = replaceMarked(out, `released-${lang}`, date);
  }
  return out.replace(/HudhudNest-\d{1,3}\.\d{1,3}\.\d{1,3}\.apk/g, `HudhudNest-${release.versionName}.apk`);
}

/** True when the static site answers /download/android with "no direct download" (a withdrawn release). */
function isWithdrawn(response) {
  const location = response.headers.get('location');
  return location !== null && /(^|\/)download\/?$/.test(location.split('?')[0]);
}

export async function handleDownload(request, context, { enabled = true, fetchImpl = fetch } = {}) {
  if (!enabled || (request.method !== 'GET' && request.method !== 'HEAD')) return undefined;

  const path = new URL(request.url).pathname.replace(/\/+$/, '');
  const origin = await context.next();

  if (path === '/download/android') {
    if (isWithdrawn(origin)) return origin;
    const release = await resolveLatestRelease(fetchImpl);
    if (!release) return origin;
    return new Response(null, {
      status: 302,
      headers: { location: release.url, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
    });
  }

  if (origin.status !== 200 || !(origin.headers.get('content-type') ?? '').includes('text/html')) return origin;

  const html = await origin.text();
  const release = offeredVersion(html) ? await resolveLatestRelease(fetchImpl) : null;
  const body = release ? applyLatestToPage(html, release) : html;

  const headers = new Headers(origin.headers);
  headers.delete('content-length');
  headers.delete('content-encoding');
  if (body !== html) {
    headers.delete('etag');
    headers.set('cache-control', 'public, max-age=0, must-revalidate');
  }
  return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers });
}
