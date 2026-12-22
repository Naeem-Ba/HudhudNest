import { TranslateService } from '@ngx-translate/core';

import { pickLocalizedName } from '../api/lookups-api.service';

/** A lookup row as the API sends it: stable code, Arabic and English names, German/Turkish only if one day stored. */
export interface NamedLookup {
  code?: string | null;
  nameAr?: string | null;
  nameEn?: string | null;
  nameDe?: string | null;
  nameTr?: string | null;
}

type Translator = Pick<TranslateService, 'instant' | 'currentLang'>;

/**
 * AI.TYPE.* entries that are NOT adopted for the property-type lists yet, per language. They were written for the
 * Hudhud AI chips and nobody has checked them as real-estate category names: "Otel dairesi" is not the usual Turkish
 * term for a hotel apartment (portals say "apart otel"), and "Tarla" means a crop field, which is narrower than
 * agricultural land ("tarım arazisi"). Until a native speaker settles them, these two show the English name from the
 * API, exactly as before. Remove an entry here once its translation is confirmed or corrected.
 * See docs/localization-batch1-translation-review.md.
 */
const UNSETTLED_PROPERTY_TYPE_NAMES: Readonly<Record<string, readonly string[]>> = {
  tr: ['hotel-apartment', 'agricultural-land']
};

function namedOrEmpty(item: NamedLookup | null | undefined, lang: string): string {
  if (!item) return '';
  return pickLocalizedName({ nameAr: item.nameAr ?? '', nameEn: item.nameEn ?? '', nameDe: item.nameDe, nameTr: item.nameTr }, lang);
}

/**
 * The translated name behind `path`, or '' when the key is missing (ngx-translate answers with the key itself) or the
 * translations of `lang` are not the active ones yet: the app announces a language before its file has loaded, and
 * until then `instant` still answers in the previous language, which must not end up in a German or Turkish list.
 */
function translated(translate: Translator, path: string, lang: string): string {
  if (translate.currentLang !== lang) return '';
  const value = translate.instant(path);
  return typeof value === 'string' && value && value !== path ? value : '';
}

/** 'hotel-apartment' becomes 'AI.TYPE.HOTEL_APARTMENT', the key the AI chips already use. Anything but a plain code gives ''. */
export function propertyTypeKey(code: string | null | undefined): string {
  const clean = (code ?? '').trim().toLowerCase();
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(clean) ? 'AI.TYPE.' + clean.toUpperCase().replace(/-/g, '_') : '';
}

/**
 * The name of a property type (apartment, villa, ...) in the UI language.
 * Arabic and English keep the names the API stores, so those lists do not change. German and Turkish have no
 * stored name (the API only has nameAr/nameEn), so they use the AI.TYPE.* key of the type's code, except the
 * entries held back above. When nothing fits (unknown code, missing key) the English name is shown, then the
 * Arabic one, and only a row without any name shows its code. Never a translation key, never "undefined".
 */
export function propertyTypeName(translate: Translator, item: NamedLookup | null | undefined, lang: string): string {
  if (!item) return '';
  const stored = namedOrEmpty(item, lang);
  if (lang !== 'de' && lang !== 'tr') return stored || (item.code ?? '');

  const own = lang === 'de' ? item.nameDe : item.nameTr;
  if (own) return own;

  const code = (item.code ?? '').trim().toLowerCase();
  const key = UNSETTLED_PROPERTY_TYPE_NAMES[lang]?.includes(code) ? '' : propertyTypeKey(code);
  return (key && translated(translate, key, lang)) || stored || (item.code ?? '');
}

/**
 * The name of a currency in the UI language, from the SHORTSTAY.CURRENCY.<CODE> keys (SYP, USD, EUR).
 * Arabic and English keep the names the API stores. German and Turkish use the key when there is one, otherwise the
 * English name, then the Arabic one, then the code itself.
 */
export function currencyName(translate: Translator, item: NamedLookup | null | undefined, lang: string): string {
  if (!item) return '';
  const stored = namedOrEmpty(item, lang);
  if (lang !== 'de' && lang !== 'tr') return stored || (item.code ?? '');

  const code = (item.code ?? '').trim().toUpperCase();
  const fromKey = /^[A-Z]{3}$/.test(code) ? translated(translate, `SHORTSTAY.CURRENCY.${code}`, lang) : '';
  return fromKey || stored || (item.code ?? '');
}

/** "SYP — Syrian pound": the code, a dash and the currency name, as the currency selectors show it. */
export function currencyOptionLabel(translate: Translator, item: NamedLookup & { code: string }, lang: string): string {
  const name = currencyName(translate, item, lang);
  return name && name !== item.code ? `${item.code} — ${name}` : item.code;
}
