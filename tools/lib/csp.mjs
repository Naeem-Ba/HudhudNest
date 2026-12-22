// The Content-Security-Policy-Report-Only value, built per deploy context.
//
// It used to be one fixed string in netlify.toml, and Netlify cannot scope [[headers]] to a deploy context. So a
// PR preview or the Staging site sent its violation reports (including noise from Netlify's own preview toolbar) to
// the PRODUCTION API (`report-uri https://api.hudhudnest.com/...`) and listed the production API as its own
// connect-src. tools/generate-robots.mjs now writes this value into public/_headers at build time, like the
// noindex rules, so each build reports to - and allows - the API it was actually built against.
//
// Production keeps exactly the policy it had in netlify.toml (pinned by tools/lib/security-headers.test.mjs).
// Rules for editing: see the "Security headers" comment in netlify.toml. Do NOT enforce in production without the
// owner's approval; do not add 'unsafe-eval'.

export const PRODUCTION_API_ORIGIN = 'https://api.hudhudnest.com';
export const CSP_REPORT_PATH = '/api/security/csp-report';

/**
 * The API origin a build may talk to and report to.
 * @param {{ production: boolean, apiUrl?: string }} input  production = Netlify CONTEXT is exactly "production"
 * @returns {string | null} an https origin without a path, or null when none is known (a local build)
 */
export function resolveCspApiOrigin({ production, apiUrl }) {
  // Production never takes this from an environment variable: tools/lib/deploy-context-guard.mjs already refuses a
  // Production build whose API_URL is anything but the production API, and the policy must not depend on it.
  if (production) {
    return PRODUCTION_API_ORIGIN;
  }
  try {
    const url = new URL((apiUrl ?? '').trim());
    return url.protocol === 'https:' && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * @param {{ apiOrigin: string | null }} input  from resolveCspApiOrigin. null = no API host allowed and no reports sent.
 */
export function buildCspReportOnly({ apiOrigin = PRODUCTION_API_ORIGIN } = {}) {
  const apiHost = apiOrigin ? new URL(apiOrigin).host : null;
  const connectSrc = [
    "'self'",
    'https://api.cloudinary.com',
    ...(apiHost ? [`https://${apiHost}`, `wss://${apiHost}`] : []),
    'https://*.onrender.com',
    'wss://*.onrender.com',
    'https://accounts.google.com',
    'https://appleid.apple.com'
  ];
  const directives = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://accounts.google.com https://appleid.cdn-apple.com",
    "style-src 'self' 'unsafe-inline' https://accounts.google.com",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https://res.cloudinary.com https://*.tile.openstreetmap.org https://www.openstreetmap.org",
    `connect-src ${connectSrc.join(' ')}`,
    "media-src 'self' blob: https://res.cloudinary.com",
    'frame-src https://accounts.google.com https://appleid.apple.com',
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://appleid.apple.com",
    "frame-ancestors 'none'"
  ];
  if (apiOrigin) {
    directives.push(`report-uri ${apiOrigin}${CSP_REPORT_PATH}`);
  }
  return directives.join('; ');
}
