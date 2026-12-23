// The public valuation form is indexable only while its wording matches what it does: a first estimate of asking prices
// from similar listings, never an expert's valuation, an instant valuation or a promise to get in touch (the office-opinion
// path is a separate, flag-controlled feature and is not described on the public form).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const languages = ['ar', 'en', 'de', 'tr'];
const translations = Object.fromEntries(
  languages.map((language) => [language, JSON.parse(readFileSync(new URL(`../../public/i18n/${language}.json`, import.meta.url), 'utf8'))])
);

const PROMISES = {
  ar: /خبير|خبراء|سنتواصل|فوري|فورا|فوراً|نضمن/,
  en: /expert|instant|immediately|we will contact|guarantee/i,
  de: /Experte|Experten|sofort|wir melden uns|garantier/i,
  tr: /uzman|hemen|anında|size dönel|garanti/i
};
const OFFICES = { ar: /مكتب|مكاتب/, en: /office|agenc/i, de: /Büro|Makler/i, tr: /ofis/i };

function publicValuationTexts(language) {
  const { SEO, VALUATION } = translations[language];
  return {
    'SEO.VALUATION.TITLE': SEO.VALUATION.TITLE,
    'SEO.VALUATION.DESCRIPTION': SEO.VALUATION.DESCRIPTION,
    'VALUATION.EYEBROW_ESTIMATE': VALUATION.EYEBROW_ESTIMATE,
    'VALUATION.TITLE': VALUATION.TITLE,
    'VALUATION.SUBTITLE': VALUATION.SUBTITLE,
    'VALUATION.SUBMIT': VALUATION.SUBMIT,
    ...Object.fromEntries(Object.entries(VALUATION.HOW).map(([key, text]) => [`VALUATION.HOW.${key}`, text]))
  };
}

for (const language of languages) {
  test(`${language}: the public valuation texts promise no expert, no instant valuation and no contact`, () => {
    for (const [key, text] of Object.entries(publicValuationTexts(language))) {
      assert.equal(typeof text, 'string', `${key} is missing`);
      assert.doesNotMatch(text, PROMISES[language], `${key}: ${text}`);
    }
  });

  test(`${language}: the "how it works" section has its five texts and says it is an estimate, not a valuation`, () => {
    const how = translations[language].VALUATION.HOW;
    assert.deepEqual(Object.keys(how), ['TITLE', 'WHAT', 'STEPS', 'DATA', 'LIMITS']);
    for (const text of Object.values(how)) assert.ok(text.trim().length > 10);
    assert.doesNotMatch(Object.values(how).join(' '), OFFICES[language], 'the office-opinion path is not part of the public explanation');
  });

  test(`${language}: the SEO description of the form stays under the 160 characters PageMetaService keeps`, () => {
    assert.ok(translations[language].SEO.VALUATION.DESCRIPTION.length <= 155);
  });
}
