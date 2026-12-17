// Prints the inline code of the built index.html and the hashes a strict script-src would need (npm run csp:inline-report).
// Read-only analysis: it changes no header. Switching the CSP from Report-Only to enforcing is a separate, owner-approved step.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { candidateScriptPolicy, inlineEventHandlers, inlineScripts, inlineStyleAttributes, inlineStyleBlocks } from './lib/csp-inline.mjs';

const file = process.argv[2] ?? join(process.cwd(), 'dist', 'HudhudNest', 'browser', 'index.html');
const html = readFileSync(file, 'utf8');

console.log(`[csp] ${file}`);
console.log(`[csp] executable inline scripts: ${inlineScripts(html).length}`);
for (const s of inlineScripts(html)) console.log(`[csp]   ${s.hash} (${s.bytes} bytes, ${s.type})`);
console.log(`[csp] inline event handlers: ${inlineEventHandlers(html).length}`);
for (const h of inlineEventHandlers(html)) console.log(`[csp]   ${h.attribute} ${h.hash}`);
console.log(`[csp] inline <style> blocks: ${inlineStyleBlocks(html).length}, style="" attributes: ${inlineStyleAttributes(html)}`);
const policy = candidateScriptPolicy(html);
console.log(`[csp] candidate script-src: ${policy.scriptSrc}`);
console.log(`[csp] candidate script-src-attr: ${policy.scriptSrcAttr}`);
console.log("[csp] style-src still needs 'unsafe-inline' while Angular's inlined critical CSS and component styles are used.");
