// /services lists service categories, but no provider offers any service yet (every category has 0 offerings), so the
// page title and the catalog sentence must not call the providers "trusted" or "approved". When providers exist and
// can be shown, the wording can be revisited with that data; this test keeps today's claim-free text from regressing.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const languages = ['ar', 'en', 'de', 'tr'];
const translations = Object.fromEntries(
  languages.map((language) => [language, JSON.parse(readFileSync(new URL(`../../public/i18n/${language}.json`, import.meta.url), 'utf8'))])
);

const CLAIMS = {
  ar: /موثوق|معتمد|موثّق/,
  en: /trusted|trustworthy|approved|verified/i,
  de: /vertrauenswürdig|zugelassen|geprüft|verifizierte/i,
  tr: /güvenilir|onaylı|onayla|doğrulanmış/i
};

for (const language of languages) {
  const { SEO, SERVICES_CATALOG } = translations[language];
  const texts = { 'SEO.SERVICES.TITLE': SEO.SERVICES.TITLE, 'SEO.SERVICES.DESCRIPTION': SEO.SERVICES.DESCRIPTION, 'SERVICES_CATALOG.SUBTITLE': SERVICES_CATALOG.SUBTITLE };
  for (const [key, text] of Object.entries(texts)) {
    test(`${language}: ${key} does not claim trusted or approved providers`, () => {
      assert.doesNotMatch(text, CLAIMS[language], `${key}: ${text}`);
    });
  }
}
