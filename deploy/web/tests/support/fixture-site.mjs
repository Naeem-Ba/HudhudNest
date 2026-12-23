// A tiny static site shaped like dist/HudhudNest/browser, plus the generated Caddy snippets, for the Caddy/edge tests.
// It is built from the repository's real generators (csp.mjs, private-paths.mjs, caddy-headers.mjs), not from copies of their output.
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRIVATE_PATHS, buildHeadersFile } from '../../../../tools/lib/private-paths.mjs';
import { buildCspReportOnly, resolveCspApiOrigin } from '../../../../tools/lib/csp.mjs';
import { buildCaddyHeadersSnippet, buildCaddyRedirectsSnippet } from '../../../../tools/lib/caddy-headers.mjs';

export const SHELL = '<!doctype html><html lang="ar"><head><title>HudhudNest</title></head><body><app-root></app-root><script src="/main-AB12cd34.js"></script></body></html>';

export function headersFileFor({ production, apiUrl }) {
  const csp = buildCspReportOnly({ apiOrigin: resolveCspApiOrigin({ production, apiUrl }) });
  return buildHeadersFile(PRIVATE_PATHS, { blockAll: !production, csp });
}

const REDIRECTS = '/download/android   https://github.com/Naeem-Ba/HudhudNest-Releases/releases/download/v9.9.9/HudhudNest-9.9.9.apk   302!\n';

/** Writes <root>/releases/<sha>/{public,headers.caddy,redirects.caddy}, points <root>/current at it and copies the snippets to *.active.caddy. */
export function writeSite(root, { sha = 'a'.repeat(40), production = true, apiUrl = undefined } = {}) {
  const release = join(root, 'releases', sha);
  const pub = join(release, 'public');
  mkdirSync(join(pub, 'download'), { recursive: true });
  mkdirSync(join(pub, '.well-known'), { recursive: true });
  const files = {
    'index.html': SHELL,
    '404.html': '<!doctype html><title>404</title><body>not found</body>',
    'build-info.json': JSON.stringify({ commit: sha.slice(0, 7), environment: 'production' }, null, 2),
    'robots.txt': 'User-agent: *\nAllow: /\n',
    'main-AB12cd34.js': 'console.log("app");\n'.repeat(400),
    'manifest.webmanifest': '{}',
    'download/index.html': '<!doctype html><title>download</title><!--release:version-->'
  };
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(pub, name), text);
  }
  mkdirSync(join(pub, 'survey'), { recursive: true });
  writeFileSync(join(pub, 'survey', 'survey-offices.html'), '<!doctype html><title>offices survey</title>');
  writeFileSync(join(pub, 'survey', 'survey-users.html'), '<!doctype html><title>users survey</title>');
  const headersText = headersFileFor({ production, apiUrl });
  writeFileSync(join(release, 'headers.caddy'), buildCaddyHeadersSnippet(headersText));
  writeFileSync(join(release, 'redirects.caddy'), buildCaddyRedirectsSnippet(REDIRECTS));
  writeFileSync(join(root, 'headers.active.caddy'), buildCaddyHeadersSnippet(headersText));
  writeFileSync(join(root, 'redirects.active.caddy'), buildCaddyRedirectsSnippet(REDIRECTS));
  symlinkSync(join('releases', sha), join(root, 'current'));
  return { release, pub, headersText };
}
