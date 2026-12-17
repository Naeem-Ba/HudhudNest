// The Angular app keeps its own copy of the crawler User-Agent signatures (src/ cannot import from the edge
// function folder). This test fails when either list changes without the other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isSearchEngineCrawlerUserAgent, isSocialCrawlerUserAgent } from './social-crawler.mjs';

const source = readFileSync(new URL('../../../src/app/core/i18n/crawler-user-agents.ts', import.meta.url), 'utf8');

function listFrom(name) {
  const match = new RegExp(`${name}: readonly string\\[\\] = \\[([\\s\\S]*?)\\];`).exec(source);
  assert.ok(match, `${name} not found in crawler-user-agents.ts`);
  return [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
}

test('every signature in the app copy is known to the edge function, and vice versa', () => {
  const search = listFrom('SEARCH_ENGINE_CRAWLER_SIGNATURES');
  const social = listFrom('SOCIAL_CRAWLER_SIGNATURES');
  assert.ok(search.length >= 9 && social.length >= 20);
  for (const s of search) assert.equal(isSearchEngineCrawlerUserAgent(`x ${s}/1.0`), true, `edge lacks search signature ${s}`);
  for (const s of social) assert.equal(isSocialCrawlerUserAgent(`x ${s}/1.0`), true, `edge lacks social signature ${s}`);

  // Reverse direction: the edge file's own arrays must be fully covered by the app copy.
  const edge = readFileSync(new URL('./social-crawler.mjs', import.meta.url), 'utf8');
  const edgeSocial = [...edge.split('const CRAWLER_USER_AGENT_SIGNATURES = [')[1].split('];')[0].matchAll(/^\s*'([^']+)'/gm)].map(m => m[1]);
  const edgeSearch = [...edge.split('const SEARCH_ENGINE_USER_AGENT_SIGNATURES = [')[1].split('];')[0].matchAll(/^\s*'([^']+)'/gm)].map(m => m[1]);
  assert.deepEqual([...social].sort(), [...edgeSocial].sort());
  assert.deepEqual([...search].sort(), [...edgeSearch].sort());
});
