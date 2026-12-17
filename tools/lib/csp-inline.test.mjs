import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { candidateScriptPolicy, inlineEventHandlers, inlineScripts, inlineStyleAttributes, inlineStyleBlocks, sha256Source } from './csp-inline.mjs';

const html = `<!doctype html><html><head>
<script>window.a = 1;</script>
<script type="application/ld+json">{"@type":"WebSite"}</script>
<script src="main.js"></script>
<script type="module">import 'x';</script>
<style>body{margin:0}</style>
<link rel="stylesheet" href="styles.css" media="print" onload="this.media='all'">
</head><body><div style="color:red"></div></body></html>`;

test('sha256Source matches the CSP source format and the real SHA-256', () => {
  const expected = `'sha256-${createHash('sha256').update('abc').digest('base64')}'`;
  assert.equal(sha256Source('abc'), expected);
});

test('only executable inline scripts are listed (no JSON-LD, no external script)', () => {
  const scripts = inlineScripts(html);
  assert.equal(scripts.length, 2);
  assert.deepEqual(scripts.map((s) => s.hash), [sha256Source('window.a = 1;'), sha256Source("import 'x';")]);
});

test('event handlers, style blocks and style attributes are counted', () => {
  assert.deepEqual(inlineEventHandlers(html), [{ attribute: 'onload', hash: sha256Source("this.media='all'") }]);
  assert.equal(inlineStyleBlocks(html).length, 1);
  assert.equal(inlineStyleAttributes(html), 1);
});

test('the candidate policy lists hashes instead of unsafe-inline', () => {
  const policy = candidateScriptPolicy(html);
  assert.ok(policy.scriptSrc.startsWith("'self' 'sha256-"));
  assert.ok(!policy.scriptSrc.includes('unsafe-inline'));
  assert.ok(policy.scriptSrcAttr.startsWith("'unsafe-hashes' 'sha256-"));
  assert.equal(candidateScriptPolicy('<html><script src="a.js"></script></html>').scriptSrcAttr, "'none'");
});
