// Asks a deployed site which build it is, and fails when it is the wrong one.
//
//   node tools/check-live-environment.mjs [url] [--expect production|staging|vps-staging] [--commit <sha>] [--api <api-url>]
//   vps-staging = the Staging site on the VPS (a production-configuration build against the Staging API); it requires --api.
//
// --api is optional (existing callers keep working without it). When given, the API URL baked into the live
// build (build-info.json "apiUrl") must be exactly that URL: same scheme, host, port and path, only a trailing
// slash and the case of scheme/host being ignored. Pass the value exactly as the build recorded it. It is the only
// check that proves WHICH API a Staging build talks to; without it the checker can only refuse the known
// Production API hosts. Read-only: it fetches <url>/build-info.json and nothing else.
//
// Defaults: https://hudhudnest.com, production. Zero dependencies, so it also runs on a laptop
// (`node tools/check-live-environment.mjs` in PowerShell) right after clicking "Publish deploy" in Netlify.
// Exit codes: 0 the site is what it should be, 1 it is not (or serves no marker), 2 it could not be reached.

import { pathToFileURL } from 'node:url';

import { BUILD_INFO_FILE, ENVIRONMENT_NAMES, VPS_STAGING, normalizeApiUrl, parseBuildInfo, validateBuildInfo } from './lib/build-info.mjs';

const ATTEMPTS = 3;
const RETRY_DELAY_MS = 5_000;
const TIMEOUT_MS = 20_000;

/**
 * @param {string} siteUrl
 * @param {{ fetchImpl?: typeof fetch, attempts?: number, retryDelayMs?: number, now?: () => number }} [options]
 * @returns {Promise<object | null>} the marker, or null when the site answered but served none
 */
export async function fetchLiveBuildInfo(siteUrl, options = {}) {
  const { fetchImpl = fetch, attempts = ATTEMPTS, retryDelayMs = RETRY_DELAY_MS, now = Date.now } = options;
  // A missing file falls through to the SPA's index.html (200), so a parse failure means "no marker", not an error.
  const url = `${siteUrl.replace(/\/+$/, '')}/${BUILD_INFO_FILE}?cb=${now()}`;

  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { 'cache-control': 'no-cache' },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (response.status >= 500) {
        throw new Error(`${url} answered ${response.status}`);
      }
      return response.ok ? parseBuildInfo(await response.text()) : null;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
  throw new Error(`could not reach ${url}: ${lastError?.message ?? lastError}`);
}

export async function main(argv, log = console) {
  const args = argv.slice(2);
  const expectIndex = args.indexOf('--expect');
  const expectValueIndex = expectIndex >= 0 ? expectIndex + 1 : -1;
  const expectedEnvironment = expectIndex >= 0 ? args[expectValueIndex] : 'production';
  const commitIndex = args.indexOf('--commit');
  const commitValueIndex = commitIndex >= 0 ? commitIndex + 1 : -1;
  const expectedCommit = commitIndex >= 0 ? (args[commitValueIndex] ?? '') : null;
  const apiIndex = args.indexOf('--api');
  const apiValueIndex = apiIndex >= 0 ? apiIndex + 1 : -1;
  const expectedApiUrl = apiIndex >= 0 ? (args[apiValueIndex] ?? '') : null;
  const siteUrl =
    args.find(
      (arg, index) =>
        !arg.startsWith('--') && index !== expectValueIndex && index !== commitValueIndex && index !== apiValueIndex
    ) ?? 'https://hudhudnest.com';

  if (![...ENVIRONMENT_NAMES, VPS_STAGING].includes(expectedEnvironment)) {
    log.error(`--expect must be one of: ${[...ENVIRONMENT_NAMES, VPS_STAGING].join(', ')}`);
    return 2;
  }
  if (expectedEnvironment === VPS_STAGING && expectedApiUrl === null) {
    log.error('--expect vps-staging needs --api <the exact Staging API URL>.');
    return 2;
  }

  if (expectedCommit !== null && !/^[0-9a-f]{7,40}$/i.test(expectedCommit)) {
    log.error('--commit must be 7 to 40 hex characters.');
    return 2;
  }

  // A usage error, reported before any request. The value is never echoed: it could have been typed with a credential.
  if (expectedApiUrl !== null && normalizeApiUrl(expectedApiUrl) === null) {
    log.error('--api must be a valid http(s) URL without user info, query or fragment.');
    return 2;
  }

  let info;
  try {
    info = await fetchLiveBuildInfo(siteUrl);
  } catch (error) {
    log.error(`[live-env] UNKNOWN: ${error.message}`);
    return 2;
  }

  const problems = validateBuildInfo(info, { expectedEnvironment, expectedCommit, expectedApiUrl });
  if (problems.length > 0) {
    log.error(`[live-env] FAIL ${siteUrl} (expected ${expectedEnvironment}${expectedCommit ? ` @ ${expectedCommit.slice(0, 7)}` : ''}${expectedApiUrl !== null ? ' + API URL' : ''})`);
    for (const problem of problems) log.error(`  - ${problem}`);
    return 1;
  }

  log.log(
    `[live-env] OK ${siteUrl} is a ${info.environment} build` +
      ` (context ${info.netlifyContext ?? '-'}, commit ${(info.commit ?? '-').slice(0, 7)}, built ${info.builtAt}` +
      `${expectedApiUrl !== null ? `, API URL ${normalizeApiUrl(expectedApiUrl)} confirmed` : ''})`
  );
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv);
}
