// Content rules for the legal texts (privacy, terms) in every language. Structural parity (sections, bullets, links)
// is checked by scripts/check-legal-parity.mjs; this file checks what a reader would see.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DOCS,
  LANGUAGES,
  arabicOutsideBrand,
  fabricatedEntityHints,
  invalidPublicationDates,
  isIsoCalendarDate,
  legalStructureProblems,
  loadLegal,
  missingOperatorFieldsFromSource,
  missingPublicationDates,
  placeholderOperatorValues,
  placeholders,
  strings,
  unknownTokens
} from './legal-content.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('every language has both documents, with the same number of sections', () => {
  for (const doc of DOCS) {
    const counts = LANGUAGES.map(lang => loadLegal(root, lang, doc).sections.length);
    assert.equal(new Set(counts).size, 1, `${doc}: ${counts.join('/')}`);
  }
  assert.equal(loadLegal(root, 'en', 'privacy').sections.length, 26);
  assert.equal(loadLegal(root, 'en', 'terms').sections.length, 29);
});

test('privacy section 26 (public buy/rent requests) states the same retention periods in every language and in the retention list', () => {
  for (const lang of LANGUAGES) {
    const doc = loadLegal(root, lang, 'privacy');
    const text = JSON.stringify(doc.sections[25]);
    // 90 days after closing, 365 days at most: the proposal the owner must approve (docs/compliance/data-retention-policy.md).
    assert.match(text, /\b90\b/, `${lang}: 90 days missing in section 26`);
    assert.match(text, /\b365\b/, `${lang}: 365 days missing in section 26`);
    assert.match(text, /\{\{PRIVACY_EMAIL\}\}/, `${lang}: privacy contact token missing in section 26`);
    // The retention section (15) and the collected/shared lists (4, 12) point to section 26 instead of repeating different numbers.
    for (const index of [3, 11, 14]) assert.match(JSON.stringify(doc.sections[index]), /\b26\b/, `${lang}: section ${index + 1} does not point to section 26`);
    const retention = JSON.stringify(doc.sections[14]);
    assert.match(retention, /\b90\b/, `${lang}: retention list lacks 90`);
    assert.match(retention, /\b365\b/, `${lang}: retention list lacks 365`);
  }
});

test('no placeholder, TODO or "not decided yet" wording in any legal text', () => {
  for (const lang of LANGUAGES) for (const doc of DOCS) assert.deepEqual(placeholders(loadLegal(root, lang, doc)), [], `${lang}/${doc}`);
});

test('every {{TOKEN}} is one the controller identity fills, and the identity fields reach the texts through tokens', () => {
  for (const lang of LANGUAGES) {
    for (const doc of DOCS) {
      const text = loadLegal(root, lang, doc);
      assert.deepEqual(unknownTokens(text), [], `${lang}/${doc}`);
      const all = strings(text).map(([, s]) => s).join('\n');
      for (const token of ['{{CONTROLLER_NAME}}', '{{CORRESPONDENCE_ADDRESS}}', '{{PRIVACY_EMAIL}}', '{{LEGAL_EMAIL}}']) {
        assert.ok(all.includes(token), `${lang}/${doc} lacks ${token}`);
      }
      assert.ok(!/@hudhudnest\.com/.test(all), `${lang}/${doc}: write e-mail addresses as tokens, not literally`);
    }
  }
});

test('no Arabic script in the German, English or Turkish texts except the brand', () => {
  for (const lang of ['en', 'de', 'tr']) for (const doc of DOCS) assert.deepEqual(arabicOutsideBrand(loadLegal(root, lang, doc)), [], `${lang}/${doc}`);
});

test('no invented company form, register or tax number in any legal text', () => {
  for (const lang of LANGUAGES) for (const doc of DOCS) assert.deepEqual(fabricatedEntityHints(loadLegal(root, lang, doc)), [], `${lang}/${doc}`);
  assert.deepEqual(fabricatedEntityHints({ p: 'HudhudNest GmbH, HRB 12345' }).length, 1);
});

test('the privacy policy names the newsletter, the double opt-in and the right to object in every language', () => {
  const needles = {
    ar: ['القائمة البريدية', 'التأكيد المزدوج', 'حق الاعتراض'],
    en: ['newsletter', 'Double opt-in', 'Right to object'],
    de: ['Newsletter', 'Double-Opt-in', 'Widerspruchsrecht'],
    tr: ['Bülten', 'Çift onay', 'İtiraz hakkı']
  };
  for (const lang of LANGUAGES) {
    const all = strings(loadLegal(root, lang, 'privacy')).map(([, s]) => s).join('\n');
    for (const needle of needles[lang]) assert.ok(all.includes(needle), `${lang}: "${needle}" missing`);
  }
});

test('the operator identity has no invented values: values come from the owner and a null field is still reported', () => {
  const source = read('src/app/features/legal/controller-identity.ts');
  assert.match(source, /displayName: 'HudhudNest \(هدهد نيست\)'/);
  assert.match(source, /privacy: 'privacy@hudhudnest\.com'/);
  // While a field is open the production gate (check:legal) must fail; this pins the reader below to the real file.
  // 2026-12-17: the owner gave legal form, representative, street and the postal code (00000, his own value).
  assert.match(source, /operatorLegalName: 'هدهد نيست'/);
  assert.match(source, /authorisedRepresentative: 'Naeem Bazzazeh'/);
  assert.match(source, /registerCourt: 'مديرية الشركات'/);
  // One place in all four languages: no language may still name the old Damascus-only address.
  assert.doesNotMatch(source, /(ar|en|de|tr): '(دمشق|Damascus|Damaskus|Şam),/);
  for (const lang of ['ar', 'en', 'de', 'tr']) assert.match(source, new RegExp(`${lang}: '[^']*(ريف دمشق|Rif Dimashq)`));
  assert.deepEqual(missingOperatorFieldsFromSource(source), []);
  assert.deepEqual(placeholderOperatorValues(source), []);
  assert.match(source, /legalForm: 'شركة محدودة المسؤولية'/);
  // The reader still reports a field that is null.
  assert.deepEqual(missingOperatorFieldsFromSource(source.replace("postalCode: '00000'", 'postalCode: null')), ['postalCode']);
  assert.deepEqual(missingOperatorFieldsFromSource("\n  operatorLegalName: 'X',\n  legalForm: 'Y',\n  authorisedRepresentative: 'Z',\n  streetAddress: 'S',\n  postalCode: '1'\n"), []);
});

test('publication dates come from the owner (2026-12-17), are real dates, and the gate reports a null one', () => {
  const source = read('src/app/core/models/consent-versions.ts');
  assert.deepEqual(missingPublicationDates(source), []);
  assert.deepEqual(invalidPublicationDates(source), []);
  assert.equal(missingPublicationDates(source.replaceAll("publishedDate: '2026-12-17'", 'publishedDate: null')).length, 2);
  assert.deepEqual(
    missingPublicationDates("PRIVACY_POLICY_META: X = {\n publishedDate: '2026-12-01',\n effectiveDate: '2026-12-15',\n}\nTERMS_OF_SERVICE_META: X = {\n publishedDate: '2026-12-01',\n effectiveDate: '2026-12-15',\n}"),
    []
  );
});

test('/datenschutz and /imprint answer with a real 301 above the SPA catch-all', () => {
  const lines = read('public/_redirects').split('\n').filter(l => l.trim() && !l.startsWith('#'));
  const index = rule => lines.findIndex(l => l.trim().startsWith(rule));
  const catchAll = lines.findIndex(l => l.startsWith('/*'));
  assert.match(lines[index('/datenschutz ')], /\/privacy-policy\?lang=de\s+301!/);
  assert.match(lines[index('/imprint ')], /\/impressum\s+301!/);
  assert.ok(index('/datenschutz ') < catchAll && index('/imprint ') < catchAll);
});

test('isIsoCalendarDate accepts real dates only', () => {
  for (const ok of ['2026-12-17', '2028-02-29']) assert.equal(isIsoCalendarDate(ok), true, ok);
  for (const bad of ['2026-02-30', '2026-13-01', '2027-02-29', '17/12/2026', '2026-1-1', '2026-12-17T00:00:00Z', '', null, undefined, 20261217]) {
    assert.equal(isIsoCalendarDate(bad), false, String(bad));
  }
});

const metaSource = (privacy, terms) => `
export const PRIVACY_POLICY_META: LegalDocumentMeta = { version: '1', ${privacy}, lastUpdated: '2026-12-09', changeType: 'material' };
export const TERMS_OF_SERVICE_META: LegalDocumentMeta = { version: '1', ${terms}, lastUpdated: '2026-11-13', changeType: 'material' };`;

test('invalidPublicationDates: untouched null dates are not invented, wrong dates are reported', () => {
  const unset = metaSource('publishedDate: null, effectiveDate: null', 'publishedDate: null, effectiveDate: null');
  assert.deepEqual(invalidPublicationDates(unset), []);

  const good = metaSource("publishedDate: '2026-12-20', effectiveDate: '2026-12-20'", "publishedDate: '2026-12-20', effectiveDate: '2027-01-05'");
  assert.deepEqual(invalidPublicationDates(good), []);

  const impossible = metaSource("publishedDate: '2026-02-30', effectiveDate: '2026-12-20'", 'publishedDate: null, effectiveDate: null');
  assert.match(invalidPublicationDates(impossible).join('\n'), /PRIVACY_POLICY_META\.publishedDate.*real yyyy-MM-dd/);

  const backwards = metaSource('publishedDate: null, effectiveDate: null', "publishedDate: '2026-12-20', effectiveDate: '2026-12-01'");
  assert.match(invalidPublicationDates(backwards).join('\n'), /TERMS_OF_SERVICE_META: effectiveDate 2026-12-01 is before publishedDate 2026-12-20/);
});

test('placeholderOperatorValues flags stand-ins and leaves real values and nulls alone', () => {
  const identity = values => Object.entries(values).map(([k, v]) => `\n  ${k}: ${v},`).join('');
  const real = identity({ operatorLegalName: "'Naeem Example Trading'", legalForm: "'Einzelunternehmen'", streetAddress: "'Hauptstrasse 1'", postalCode: "'10115'", authorisedRepresentative: "'A. Person'" });
  assert.deepEqual(placeholderOperatorValues(real), []);
  assert.deepEqual(placeholderOperatorValues(identity({ legalForm: 'null', postalCode: 'null' })), []);
  for (const bad of ['TODO', 'xxx', 'N/A', 'tbd', 'example', '-', '...', 'a', 'Street TODO 1', 'lorem ipsum']) {
    assert.equal(placeholderOperatorValues(identity({ streetAddress: `'${bad}'` })).length, 1, bad);
  }
});

test('the four languages of the real legal texts have the same structure and links', () => {
  assert.deepEqual(legalStructureProblems(root), []);
});
