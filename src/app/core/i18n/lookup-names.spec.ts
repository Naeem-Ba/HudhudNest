import { currencyName, currencyOptionLabel, propertyTypeKey, propertyTypeName } from './lookup-names';
import ar from '../../../../public/i18n/ar.json';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import tr from '../../../../public/i18n/tr.json';

const files: Record<string, unknown> = { ar, en, de, tr };
const translateFor = (lang: string) => ({
  currentLang: lang,
  instant: (path: string): string => {
    let node: unknown = files[lang];
    for (const part of path.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    return typeof node === 'string' ? node : path;
  }
});

/** The 13 rows the API seeds (PropertyTypesSeed): code, Arabic name, English name. */
const CATALOG = [
  { code: 'apartment', nameAr: 'شقة سكنية', nameEn: 'Apartment' },
  { code: 'hotel-apartment', nameAr: 'شقة فندقية', nameEn: 'Hotel Apartment' },
  { code: 'villa', nameAr: 'فيلا', nameEn: 'Villa' },
  { code: 'house', nameAr: 'منزل مستقل', nameEn: 'House' },
  { code: 'studio', nameAr: 'استوديو', nameEn: 'Studio' },
  { code: 'residential-land', nameAr: 'أرض سكنية', nameEn: 'Residential Land' },
  { code: 'agricultural-land', nameAr: 'أرض زراعية', nameEn: 'Agricultural Land' },
  { code: 'industrial-land', nameAr: 'أرض صناعية', nameEn: 'Industrial Land' },
  { code: 'commercial-land', nameAr: 'أرض تجارية', nameEn: 'Commercial Land' },
  { code: 'shop', nameAr: 'محل تجاري', nameEn: 'Shop' },
  { code: 'office', nameAr: 'مكتب', nameEn: 'Office' },
  { code: 'warehouse', nameAr: 'مستودع', nameEn: 'Warehouse' },
  { code: 'hotel', nameAr: 'فندق', nameEn: 'Hotel' }
];

/** Held back on purpose (see lookup-names.ts): Turkish keeps the English API name for these two. */
const HELD_BACK_TR = ['hotel-apartment', 'agricultural-land'];

describe('propertyTypeName', () => {
  it('has all 13 catalog codes behind an AI.TYPE key in all four languages', () => {
    expect(CATALOG.length).toBe(13);
    for (const lang of ['ar', 'en', 'de', 'tr']) {
      for (const type of CATALOG) {
        const key = propertyTypeKey(type.code);
        expect(translateFor(lang).instant(key)).not.toBe(key, `${lang} ${key}`);
      }
    }
  });

  it('Arabic and English keep exactly the names the API stores', () => {
    for (const type of CATALOG) {
      expect(propertyTypeName(translateFor('ar'), type, 'ar')).toBe(type.nameAr);
      expect(propertyTypeName(translateFor('en'), type, 'en')).toBe(type.nameEn);
    }
  });

  it('German names all 13 types in German, never the English or Arabic name or a key', () => {
    const names = CATALOG.map(type => propertyTypeName(translateFor('de'), type, 'de'));
    expect(names).toEqual([
      'Wohnung', 'Hotelapartment', 'Villa', 'Haus', 'Studio', 'Wohngrundstück', 'Landwirtschaftliches Grundstück',
      'Industriegrundstück', 'Gewerbegrundstück', 'Laden', 'Büro', 'Lager', 'Hotel'
    ]);
    names.forEach(name => expect(name).not.toContain('AI.TYPE'));
  });

  it('Turkish names 11 types in Turkish and keeps the English API name for the two held back', () => {
    for (const type of CATALOG) {
      const name = propertyTypeName(translateFor('tr'), type, 'tr');
      expect(name).not.toContain('AI.TYPE');
      expect(name).not.toBe('');
      if (HELD_BACK_TR.includes(type.code)) expect(name).toBe(type.nameEn);
    }
    expect(CATALOG.filter(type => !HELD_BACK_TR.includes(type.code)).map(type => propertyTypeName(translateFor('tr'), type, 'tr'))).toEqual([
      'Daire', 'Villa', 'Müstakil ev', 'Stüdyo', 'Konut arsası', 'Sanayi arsası', 'Ticari arsa', 'Dükkan', 'Ofis', 'Depo', 'Otel'
    ]);
  });

  it('uses a German or Turkish name when the API one day sends it', () => {
    const item = { code: 'villa', nameAr: 'فيلا', nameEn: 'Villa', nameDe: 'Landhaus', nameTr: 'Yazlık' };
    expect(propertyTypeName(translateFor('de'), item, 'de')).toBe('Landhaus');
    expect(propertyTypeName(translateFor('tr'), item, 'tr')).toBe('Yazlık');
  });

  it('an unknown code shows the English name in German and Turkish, the Arabic name in Arabic', () => {
    const item = { code: 'treehouse', nameAr: 'بيت شجرة', nameEn: 'Treehouse' };
    expect(propertyTypeName(translateFor('de'), item, 'de')).toBe('Treehouse');
    expect(propertyTypeName(translateFor('tr'), item, 'tr')).toBe('Treehouse');
    expect(propertyTypeName(translateFor('ar'), item, 'ar')).toBe('بيت شجرة');
  });

  it('an unknown code with no English name falls back to Arabic, then to the code; never a key or "undefined"', () => {
    expect(propertyTypeName(translateFor('de'), { code: 'treehouse', nameAr: 'بيت شجرة', nameEn: '' }, 'de')).toBe('بيت شجرة');
    expect(propertyTypeName(translateFor('tr'), { code: 'treehouse' }, 'tr')).toBe('treehouse');
    expect(propertyTypeName(translateFor('en'), { code: 'treehouse' }, 'en')).toBe('treehouse');
  });

  it('survives missing, empty and odd input without printing "undefined" or a raw key', () => {
    expect(propertyTypeName(translateFor('de'), null, 'de')).toBe('');
    expect(propertyTypeName(translateFor('de'), undefined, 'de')).toBe('');
    expect(propertyTypeName(translateFor('de'), {}, 'de')).toBe('');
    expect(propertyTypeName(translateFor('tr'), { code: 'A.B', nameEn: 'Odd' }, 'tr')).toBe('Odd');
    expect(propertyTypeName(translateFor('de'), { code: null, nameEn: 'Odd' }, 'de')).toBe('Odd');
    // translations not loaded yet: the translator answers with the key, the English name is shown instead
    const notLoaded = { currentLang: 'de', instant: (path: string) => path };
    expect(propertyTypeName(notLoaded, CATALOG[0], 'de')).toBe('Apartment');
  });

  it('does not show the previous language while the new one is still loading', () => {
    // the app has announced German, but ngx-translate still serves Turkish until the German file arrives
    const stillTurkish = { currentLang: 'tr', instant: translateFor('tr').instant };
    expect(propertyTypeName(stillTurkish, CATALOG[0], 'de')).toBe('Apartment');
    expect(currencyName(stillTurkish, { code: 'SYP', nameEn: 'Syrian Pound' }, 'de')).toBe('Syrian Pound');
  });

  it('matches the code whatever its case', () => {
    expect(propertyTypeName(translateFor('de'), { code: 'Villa', nameEn: 'Villa' }, 'de')).toBe('Villa');
    expect(propertyTypeName(translateFor('de'), { code: 'HOTEL-APARTMENT', nameEn: 'Hotel Apartment' }, 'de')).toBe('Hotelapartment');
  });
});

describe('currencyName', () => {
  const SYP = { code: 'SYP', nameAr: 'ليرة سورية', nameEn: 'Syrian Pound' };

  it('names the three listed currencies in the UI language', () => {
    expect(currencyName(translateFor('de'), SYP, 'de')).toBe('Syrisches Pfund');
    expect(currencyName(translateFor('tr'), SYP, 'tr')).toBe('Suriye lirası');
    expect(currencyName(translateFor('de'), { code: 'USD', nameEn: 'US Dollar' }, 'de')).toBe('US-Dollar');
    expect(currencyName(translateFor('tr'), { code: 'EUR', nameEn: 'Euro' }, 'tr')).toBe('Euro');
  });

  it('Arabic and English keep the names the API stores', () => {
    expect(currencyName(translateFor('ar'), SYP, 'ar')).toBe('ليرة سورية');
    expect(currencyName(translateFor('en'), SYP, 'en')).toBe('Syrian Pound');
  });

  it('a currency without a key shows the English name, then Arabic, then the code', () => {
    expect(currencyName(translateFor('de'), { code: 'TRY', nameAr: 'ليرة تركية', nameEn: 'Turkish Lira' }, 'de')).toBe('Turkish Lira');
    expect(currencyName(translateFor('tr'), { code: 'TRY', nameAr: 'ليرة تركية' }, 'tr')).toBe('ليرة تركية');
    expect(currencyName(translateFor('tr'), { code: 'TRY' }, 'tr')).toBe('TRY');
    expect(currencyName(translateFor('de'), null, 'de')).toBe('');
  });

  it('ignores a code that is not three letters instead of building a key from it', () => {
    expect(currencyName(translateFor('de'), { code: 'SY.P', nameEn: 'Odd' }, 'de')).toBe('Odd');
  });

  it('labels an option "code — name" and falls back to the bare code', () => {
    expect(currencyOptionLabel(translateFor('de'), { code: 'SYP', nameEn: 'Syrian Pound' }, 'de')).toBe('SYP — Syrisches Pfund');
    expect(currencyOptionLabel(translateFor('en'), { code: 'SYP', nameEn: 'Syrian Pound' }, 'en')).toBe('SYP — Syrian Pound');
    expect(currencyOptionLabel(translateFor('tr'), { code: 'XYZ' }, 'tr')).toBe('XYZ');
  });
});
