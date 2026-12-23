// Usage: node tools/generate-caddy-headers.mjs <built _headers> <built _redirects> <output dir>
// Writes <dir>/headers.caddy (CSP report-only, noindex rules) and <dir>/redirects.caddy (the /download/android redirect).
// Run by the release build right after `npm run build:prod` (see deploy/web/README.md); the two files travel with the release.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildCaddyHeadersSnippet,
  buildCaddyRedirectsSnippet,
  redirectsSnippetIsWellFormed,
  snippetIsWellFormed
} from './lib/caddy-headers.mjs';

const [headersFile, redirectsFile, outDir] = process.argv.slice(2);
if (!headersFile || !redirectsFile || !outDir) {
  console.error('usage: node tools/generate-caddy-headers.mjs <_headers> <_redirects> <output dir>');
  process.exit(2);
}
const headers = buildCaddyHeadersSnippet(readFileSync(headersFile, 'utf8'));
const redirects = buildCaddyRedirectsSnippet(readFileSync(redirectsFile, 'utf8'));
if (!snippetIsWellFormed(headers) || !redirectsSnippetIsWellFormed(redirects)) {
  console.error('a generated snippet is not in the allowed shape');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'headers.caddy'), headers, 'utf8');
writeFileSync(join(outDir, 'redirects.caddy'), redirects, 'utf8');
console.log(`[generate-caddy-headers] wrote ${outDir}/headers.caddy and redirects.caddy`);
