import assert from 'node:assert/strict';
import test from 'node:test';

import { descriptionLengthIssues } from './seo-descriptions.mjs';

const text = (length) => 'x'.repeat(length);

test('a description above 160 characters is an error, 156 to 160 only a hint, up to 155 is fine', () => {
  const { errors, hints } = descriptionLengthIssues({
    SEO: { A: { DESCRIPTION: text(161) }, B: { DESCRIPTION: text(160) }, C: { DESCRIPTION: text(156) }, D: { DESCRIPTION: text(155) } }
  });
  assert.deepEqual(errors.map((issue) => issue.key), ['SEO.A.DESCRIPTION']);
  assert.deepEqual(hints.map((issue) => issue.key), ['SEO.B.DESCRIPTION', 'SEO.C.DESCRIPTION']);
});

test('entries without a text description are ignored', () => {
  assert.deepEqual(descriptionLengthIssues({ SEO: { A: { TITLE: 't' }, B: 'plain' } }), { errors: [], hints: [] });
  assert.deepEqual(descriptionLengthIssues({}), { errors: [], hints: [] });
});
