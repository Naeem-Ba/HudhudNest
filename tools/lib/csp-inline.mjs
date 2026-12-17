// Inventory of the inline code in a built index.html, for the planned move away from 'unsafe-inline' in the CSP
// (audit 2026-12-17). Pure functions over the HTML text; tools/csp-inline-report.mjs prints them for dist/.
import { createHash } from 'node:crypto';

export const sha256Source = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

/** Executable inline <script> blocks (JSON-LD and other data blocks are not subject to script-src). */
export function inlineScripts(html) {
  const found = [];
  for (const match of html.matchAll(/<script(?<attrs>[^>]*)>(?<body>[\s\S]*?)<\/script>/gi)) {
    const { attrs, body } = match.groups;
    if (/\bsrc\s*=/.test(attrs)) continue;
    const type = attrs.match(/\btype\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    if (type && type !== 'text/javascript' && type !== 'module') continue;
    found.push({ hash: sha256Source(body), bytes: Buffer.byteLength(body), type: type ?? 'classic' });
  }
  return found;
}

/** Inline event-handler attributes (onload="..."): they need 'unsafe-hashes' + script-src-attr, or must be removed. */
export function inlineEventHandlers(html) {
  return [...html.matchAll(/\s(on[a-z]+)\s*=\s*"([^"]*)"/gi)].map((m) => ({ attribute: m[1].toLowerCase(), hash: sha256Source(m[2]) }));
}

export function inlineStyleBlocks(html) {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => ({ hash: sha256Source(m[1]), bytes: Buffer.byteLength(m[1]) }));
}

export function inlineStyleAttributes(html) {
  return [...html.matchAll(/\sstyle\s*=\s*"[^"]*"/gi)].length;
}

/** What a strict script-src would have to list for this page: one hash per inline script, plus the handler hashes. */
export function candidateScriptPolicy(html) {
  const scripts = [...new Set(inlineScripts(html).map((s) => s.hash))];
  const handlers = [...new Set(inlineEventHandlers(html).map((h) => h.hash))];
  return {
    scriptSrc: ["'self'", ...scripts].join(' '),
    scriptSrcAttr: handlers.length > 0 ? ["'unsafe-hashes'", ...handlers].join(' ') : "'none'",
    removesUnsafeInlineFromScripts: true
  };
}
