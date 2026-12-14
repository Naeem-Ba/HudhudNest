// Build-time check of the Apple Sign-In settings of a STAGING bundle (run by `npm run build:staging`).
//
// Why: environment.staging.ts used to default APPLE_REDIRECT_URI to https://hudhudnest.com/auth/apple/callback,
// the PRODUCTION site. Apple sign-in on Staging could then send the authorization response to Production. Staging now
// has no default. The rules live here, for the build, and in resolveStagingAppleConfig (environment.model.ts), for the
// bundle itself; both are tested against the same table (apple-staging-cases.json) so they cannot drift apart.
//
// A throw inside environment.staging.ts only happens when the bundle starts in a browser, long after the deploy
// went live, so the build is stopped here instead: Netlify keeps serving the previous good deploy.

export const STAGING_SITE_URL = 'https://staging--hudhudnest.netlify.app';
export const APPLE_CALLBACK_PATH = '/auth/apple/callback';
// Second line of defence only. The rule that decides is "the callback is on the Staging site's own origin".
const PRODUCTION_WEB_HOSTS = ['hudhudnest.com', 'www.hudhudnest.com'];

/**
 * @param {{ clientId?: string, redirectUri?: string, siteUrl?: string }} input
 * @returns {{ ok: true, clientId: string, redirectUri: string } | { ok: false, reason: string }}
 */
export function resolveStagingApple({ clientId, redirectUri, siteUrl = STAGING_SITE_URL }) {
  const id = (clientId ?? '').trim();
  if (!id) return { ok: true, clientId: '', redirectUri: '' };

  const raw = (redirectUri ?? '').trim();
  if (!raw) return { ok: false, reason: 'is missing' };

  let redirect;
  try {
    redirect = new URL(raw);
  } catch {
    return { ok: false, reason: 'is not a valid URL' };
  }
  if (redirect.protocol !== 'https:' || redirect.username || redirect.password || redirect.search || redirect.hash) {
    return { ok: false, reason: 'must be a plain https URL without user info, query or fragment' };
  }
  if (redirect.pathname !== APPLE_CALLBACK_PATH) return { ok: false, reason: `must end with ${APPLE_CALLBACK_PATH}` };
  if (PRODUCTION_WEB_HOSTS.includes(redirect.hostname.toLowerCase())) return { ok: false, reason: 'points at the Production site' };

  let siteOrigin = '';
  try {
    siteOrigin = new URL(siteUrl).origin;
  } catch {
    // An unusable site url never matches, which fails below.
  }
  if (redirect.origin !== siteOrigin) return { ok: false, reason: "is not on the Staging site's own origin" };

  return { ok: true, clientId: id, redirectUri: `${redirect.origin}${APPLE_CALLBACK_PATH}` };
}

/** @returns {string[]} problems for a Staging build with these environment variables; empty when it is safe */
export function checkStagingApple(env) {
  const result = resolveStagingApple({
    clientId: env.APPLE_CLIENT_ID,
    redirectUri: env.APPLE_REDIRECT_URI,
    siteUrl: (env.SITE_URL ?? '').trim() || STAGING_SITE_URL
  });
  if (result.ok) return [];
  return [
    `APPLE_CLIENT_ID is set but APPLE_REDIRECT_URI ${result.reason}. Staging never falls back to the Production ` +
      `callback: set APPLE_REDIRECT_URI to https://<staging site>${APPLE_CALLBACK_PATH} (and register it with Apple), ` +
      'or remove APPLE_CLIENT_ID from the Staging build to switch Apple sign-in off.'
  ];
}
