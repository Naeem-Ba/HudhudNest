// T-01 / G-01 (UI audit 2026-12): the currency and property-type <select>s of the add-listing form, rendered for real
// in all four languages. The page header of property-form.page.spec.ts explains why that spec does not render the template.
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService, TranslationObject } from '@ngx-translate/core';
import { BehaviorSubject, of } from 'rxjs';

import { PropertyFormPage } from './property-form.page';
import { AgenciesApiService } from '../../core/api/agencies-api.service';
import { ListingVideoApiService } from '../../core/api/listing-video-api.service';
import { LocationsApiService } from '../../core/api/locations-api.service';
import { LookupsApiService, PropertyTypeLookup } from '../../core/api/lookups-api.service';
import { PropertyApiService } from '../../core/api/property-api.service';
import { EnumService } from '../../core/services/enum.service';
import { LangCode, LanguageService } from '../../core/services/language.service';
import { ToastService } from '../../shared/services/toast.service';
import { locationsApiStub } from '../../shared/ui/geo/locations-api.stub.spec';
import ar from '../../../../public/i18n/ar.json';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import tr from '../../../../public/i18n/tr.json';

const files: Record<string, TranslationObject> = { ar, en, de, tr };

const CATALOG: PropertyTypeLookup[] = [
  { id: 1, code: 'apartment', nameAr: 'شقة سكنية', nameEn: 'Apartment', category: 'Residential', icon: null },
  { id: 2, code: 'hotel-apartment', nameAr: 'شقة فندقية', nameEn: 'Hotel Apartment', category: 'Residential', icon: null },
  { id: 3, code: 'residential-land', nameAr: 'أرض سكنية', nameEn: 'Residential Land', category: 'Land', icon: null },
  { id: 4, code: 'treehouse', nameAr: 'بيت شجرة', nameEn: 'Treehouse', category: 'Residential', icon: null }
];

describe('PropertyFormPage lookup names (T-01, G-01)', () => {
  async function render(lang: LangCode): Promise<HTMLElement> {
    const lookups = jasmine.createSpyObj('LookupsApiService', ['getGovernorates', 'getDistricts', 'getNeighborhoods', 'getPropertyTypeCatalog', 'getAmenities', 'getCities']);
    lookups.getGovernorates.and.returnValue(of([]));
    lookups.getDistricts.and.returnValue(of([]));
    lookups.getNeighborhoods.and.returnValue(of([]));
    lookups.getPropertyTypeCatalog.and.returnValue(of(CATALOG));
    lookups.getAmenities.and.returnValue(of([]));
    lookups.getCities.and.returnValue(of([]));
    const enums = jasmine.createSpyObj('EnumService', ['getList', 'getKey', 'loadAll', 'ensureLoaded']);
    enums.ensureLoaded.and.returnValue(Promise.resolve());
    enums.getList.and.returnValue([]);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [PropertyFormPage, TranslateModule.forRoot()],
      providers: [
        { provide: PropertyApiService, useValue: jasmine.createSpyObj('PropertyApiService', ['getPropertyForManagement', 'createProperty', 'updateProperty', 'uploadImages', 'setMainImage', 'deleteImage', 'checkDuplicate']) },
        { provide: AgenciesApiService, useValue: { getMine: () => of(null) } },
        { provide: ListingVideoApiService, useValue: jasmine.createSpyObj('ListingVideoApiService', ['createUploadSession', 'confirm', 'delete']) },
        { provide: LookupsApiService, useValue: lookups },
        { provide: LocationsApiService, useValue: locationsApiStub() },
        { provide: EnumService, useValue: enums },
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({}) } } },
        { provide: LanguageService, useValue: { getCurrentLang: () => lang, getCurrent: () => lang, currentLang$: new BehaviorSubject<LangCode>(lang) } },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['success', 'error']) }
      ]
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation(lang, files[lang]);
    translate.use(lang);

    const fixture = TestBed.createComponent(PropertyFormPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const options = (el: HTMLElement, id: string) =>
    Array.from(el.querySelectorAll(`select#${id} option`)).map(o => ({ value: (o as HTMLOptionElement).value, text: o.textContent?.trim() ?? '' }));

  it('Arabic currency options are exactly what they were (values, symbols, Arabic names)', async () => {
    const el = await render('ar');
    expect(options(el, 'currencyCode')).toEqual([
      { value: 'SYP', text: 'ل.س — الليرة السورية' },
      { value: 'USD', text: '$ — الدولار الأمريكي' },
      { value: 'EUR', text: '€ — اليورو' }
    ]);
  });

  const expected: Record<string, string[]> = {
    en: ['ل.س — Syrian pound', '$ — US dollar', '€ — Euro'],
    de: ['ل.س — Syrisches Pfund', '$ — US-Dollar', '€ — Euro'],
    tr: ['ل.س — Suriye lirası', '$ — ABD doları', '€ — Euro']
  };
  for (const lang of ['en', 'de', 'tr']) {
    it(`currency names follow the UI language, with the same values and no Arabic name (${lang})`, async () => {
      const el = await render(lang as LangCode);
      const currency = options(el, 'currencyCode');
      expect(currency.map(o => o.value)).toEqual(['SYP', 'USD', 'EUR']);
      expect(currency.map(o => o.text)).toEqual(expected[lang]);
      expect(currency.map(o => o.text).join(' ')).not.toMatch(/الليرة|الدولار|اليورو/);
    });
  }

  it('SYP stays the default currency', async () => {
    const el = await render('de');
    expect((el.querySelector('select#currencyCode') as HTMLSelectElement).value).toBe('SYP');
  });

  it('property types: German and Turkish names, Arabic and English as stored, unknown code safe', async () => {
    const text = async (lang: LangCode) => options(await render(lang), 'propertyTypeId').slice(1).map(o => o.text);
    expect(await text('ar')).toEqual(['شقة سكنية', 'شقة فندقية', 'أرض سكنية', 'بيت شجرة']);
    expect(await text('en')).toEqual(['Apartment', 'Hotel Apartment', 'Residential Land', 'Treehouse']);
    expect(await text('de')).toEqual(['Wohnung', 'Hotelapartment', 'Wohngrundstück', 'Treehouse']);
    // Turkish: "hotel-apartment" is held back (unsettled translation) and shows the English API name
    expect(await text('tr')).toEqual(['Daire', 'Hotel Apartment', 'Konut arsası', 'Treehouse']);
  });
});
