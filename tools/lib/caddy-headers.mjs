// Turns the build's own public/_headers (written by tools/generate-robots.mjs from tools/lib/csp.mjs and
// tools/lib/private-paths.mjs) into the Caddy snippet the VPS needs. The CSP string and the private-path list therefore live
// in exactly one place; nothing here restates them. Netlify control files are never shipped to the VPS, so this snippet
// is how the same headers reach it.
//
// The output is deliberately narrow (three kinds of line). deploy/web/scripts/web-deploy.sh checks a release's snippet against
// the same shape before Caddy ever reads it, so a tampered package cannot smuggle a directive into the Caddy config.

const HEADER_LINE = /^[A-Za-z][A-Za-z0-9-]*$/;

/** @returns {{ path: string, headers: [string, string][] }[]} */
export function parseHeadersFile(text) {
  const rules = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) {
      continue;
    }
    if (!/^\s/.test(raw)) {
      current = { path: raw.trim(), headers: [] };
      rules.push(current);
      continue;
    }
    const colon = raw.indexOf(':');
    if (current === null || colon < 1 || !HEADER_LINE.test(raw.slice(0, colon).trim())) {
      throw new Error(`Unreadable line in _headers: ${raw.trim().slice(0, 60)}`);
    }
    current.headers.push([raw.slice(0, colon).trim(), raw.slice(colon + 1).trim()]);
  }
  return rules;
}

// A Caddy quoted string. Backslash and double quote are escaped; any control character (a newline would end the line and
// start a new directive) is refused outright.
export function caddyQuote(value) {
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('Control character in a header value');
  }
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

const isHeader = (name) => (header) => header[0].toLowerCase() === name;

/**
 * @param {string} headersFileText content of the built public/_headers
 * @returns {string} Caddy snippet: CSP (report-only), site-wide noindex when the build is not Production, and the noindex path list
 */
export function buildCaddyHeadersSnippet(headersFileText) {
  const rules = parseHeadersFile(headersFileText);
  const lines = ['# GENERATED from the build\'s public/_headers by tools/generate-caddy-headers.mjs. Do not edit; do not commit.'];

  const csp = rules.filter((r) => r.path === '/*').flatMap((r) => r.headers).filter(isHeader('content-security-policy-report-only'));
  if (csp.length > 1) {
    throw new Error('More than one Content-Security-Policy-Report-Only rule for /*');
  }
  const siteWideNoindex = rules.some((r) => r.path === '/*' && r.headers.some(isHeader('x-robots-tag')));

  const unexpected = [];
  const noindexPaths = [];
  for (const rule of rules) {
    const onlyKnown = rule.headers.every((h) => ['x-robots-tag', 'content-security-policy-report-only'].includes(h[0].toLowerCase()));
    const robots = rule.headers.filter(isHeader('x-robots-tag'));
    if (!onlyKnown || robots.some((h) => h[1] !== 'noindex, nofollow')) {
      unexpected.push(rule.path);
    }
    if (rule.path !== '/*' && robots.length > 0) {
      noindexPaths.push(rule.path);
    }
  }
  if (unexpected.length > 0) {
    throw new Error(`_headers holds rules this converter does not know (${unexpected.join(', ')}); extend it deliberately`);
  }
  for (const path of noindexPaths) {
    if (!/^\/[A-Za-z0-9\-._~\/*]*$/.test(path)) {
      throw new Error(`Unsupported path pattern in _headers: ${path}`);
    }
  }

  if (csp.length === 1) {
    lines.push(`header Content-Security-Policy-Report-Only ${caddyQuote(csp[0][1])}`);
  }
  if (siteWideNoindex) {
    lines.push(`header X-Robots-Tag ${caddyQuote('noindex, nofollow')}`);
  }
  // Netlify applies a trailing-`/*` header rule to the bare path as well (/admin/* also answers /admin; measured on the live site 2026-12-23),
  // Caddy's `path /admin/*` does not. Without the bare twin /admin, /provider, /auth, /checkout, /users and /newsletter would lose their noindex header.
  const unique = [...new Set(noindexPaths.flatMap((path) => (path.endsWith('/*') && path.length > 2 ? [path, path.slice(0, -2)] : [path])))];
  if (unique.length > 0) {
    lines.push(`@noindex path ${unique.join(' ')}`);
    lines.push(`header @noindex X-Robots-Tag ${caddyQuote('noindex, nofollow')}`);
  }
  return `${lines.join('\n')}\n`;
}

const RELEASES_BASE = 'https://github.com/Naeem-Ba/HudhudNest-Releases/releases/download/';
const APK_TARGET = new RegExp(`^(/download|${RELEASES_BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\\.apk)$`);

/**
 * The one release-dependent redirect that public/_redirects carries: /download/android -> the approved APK (or back to /download).
 * It is generated per release (tools/generate-download-page.mjs), so it travels with the release like the headers do.
 * @param {string} redirectsText content of the built public/_redirects
 * @returns {string} Caddy snippet with exactly one `redir` line
 */
export function buildCaddyRedirectsSnippet(redirectsText) {
  const match = redirectsText.match(/^\/download\/android[ \t]+(\S+)[ \t]+302!?[ \t]*$/m);
  if (!match || !APK_TARGET.test(match[1])) {
    throw new Error('public/_redirects has no valid /download/android rule');
  }
  return `# GENERATED from the build's public/_redirects by tools/generate-caddy-headers.mjs. Do not edit; do not commit.\nredir /download/android ${match[1]} 302\n`;
}

// The only line shapes a snippet may contain. web-deploy.sh enforces the same shapes with grep before Caddy reads a release's files.
export const REDIRECT_LINE_SHAPES = [/^#.*$/, new RegExp(`^redir /download/android (/download|${RELEASES_BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\\.apk) 302$`)];
export const SNIPPET_LINE_SHAPES = [
  /^#.*$/,
  /^header Content-Security-Policy-Report-Only "([^"\\]|\\.)*"$/,
  /^header X-Robots-Tag "noindex, nofollow"$/,
  /^@noindex path (\/[A-Za-z0-9\-._~\/*]*)( \/[A-Za-z0-9\-._~\/*]*)*$/,
  /^header @noindex X-Robots-Tag "noindex, nofollow"$/
];

export function snippetIsWellFormed(text) {
  return text.split('\n').filter((l) => l !== '').every((l) => SNIPPET_LINE_SHAPES.some((re) => re.test(l)));
}

export function redirectsSnippetIsWellFormed(text) {
  return text.split('\n').filter((l) => l !== '').every((l) => REDIRECT_LINE_SHAPES.some((re) => re.test(l)));
}
