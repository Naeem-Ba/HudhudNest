import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { PropertyPrintService, escapeHtml } from './property-print.service';
import { Property } from '../models/property.model';
import { environment } from '../../../environments/environment';
import { provideLocationNamesStub } from '../api/location-names.service.testing';
import en from '../../../../public/i18n/en.json';
import ar from '../../../../public/i18n/ar.json';
import { UiLanguageState, captureUiLanguageState, restoreUiLanguageState } from '../i18n/ui-language-state.testing';

function makeProperty(overrides: Partial<Property> = {}): Property {
  return {
    id: 'p1',
    title: 'شقة <b>رائعة</b> في المزة',
    description: 'وصف "الشقة" & المرافق',
    city: 'دمشق',
    region: 'المزة',
    isPublished: true,
    listingType: 'ForSale',
    purchasePrice: 75000,
    currencyCode: 'USD',
    area: 120,
    rooms: 3,
    ownerName: 'اسم المالك السري',
    agencyName: 'مكتب الأمل',
    images: [{ url: 'https://img.test/a.jpg', isMain: true }, { url: 'javascript:alert(1)' }, { url: 'https://img.test/b.jpg' }],
    amenities: [{ id: 'a1', name: 'مسبح', iconName: 'pool' }],
    ...overrides
  } as Property;
}

describe('PropertyPrintService', () => {
  let service: PropertyPrintService;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()], providers: [provideLocationNamesStub()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
      AMENITIES_CATALOG: { pool: 'Swimming pool' },
      PRINT: { LINK: 'Listing link', DESCRIPTION: 'Description', AMENITIES: 'Amenities', AGENCY: 'Agency', PRINTED_ON: 'Printed on {{date}}' }
    });
    translate.use('en');
    (environment as { siteUrl: string }).siteUrl = 'https://hudhudnest.com';
    service = TestBed.inject(PropertyPrintService);
  });

  it('escapes HTML-significant characters', () => {
    expect(escapeHtml(`<a href="x">&'`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  });

  it('cannot print a listing that is not public', () => {
    expect(service.canPrint(makeProperty({ isPublished: false }))).toBeFalse();
    expect(service.canPrint(null)).toBeFalse();
  });

  it('builds the native print URL from the public URL', () => {
    expect(service.printUrl(makeProperty())).toBe('https://hudhudnest.com/properties/p1?print=1');
  });

  it('builds a document with the public facts, escaped, and the public link', () => {
    const html = service.buildDocument(makeProperty());

    expect(html).toContain('&lt;b&gt;رائعة&lt;/b&gt;');
    expect(html).not.toContain('<b>رائعة</b>');
    expect(html).toContain('&quot;الشقة&quot; &amp; المرافق');
    expect(html).toContain('Swimming pool');
    expect(html).toContain('مكتب الأمل');
    expect(html).toContain('https://hudhudnest.com/properties/p1');
    expect(html).toContain('/images/horizontal-logo-480.png');
    expect(html).toContain('@page');
  });

  it('never prints owner details and drops non-http image URLs', () => {
    const html = service.buildDocument(makeProperty());

    expect(html).not.toContain('اسم المالك السري');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('https://img.test/a.jpg');
  });

  it('is right-to-left for Arabic', () => {
    document.documentElement.lang = 'ar';
    expect(service.buildDocument(makeProperty())).toContain('dir="rtl"');
    document.documentElement.lang = 'en';
    expect(service.buildDocument(makeProperty())).toContain('dir="ltr"');
  });

  it('lists the price rows that exist for a sale', () => {
    const rows = service.prices(makeProperty());
    expect(rows.length).toBe(1);
    expect(rows[0].value).toContain('75');
  });
});

// LD-13: the printout says what the detail page says — same rules, same labels, nothing of the other listing type.
describe('PropertyPrintService — detail-page parity (LD-13)', () => {
  let service: PropertyPrintService;
  // These tests set <html lang> directly: put it back as found after each, whichever specs run.
  let uiLanguage: UiLanguageState;
  beforeEach(() => { uiLanguage = captureUiLanguageState(); });
  afterEach(() => restoreUiLanguageState(uiLanguage));

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [TranslateModule.forRoot()], providers: [provideLocationNamesStub()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', en as never);
    translate.setTranslation('ar', ar as never);
    translate.use('en');
    document.documentElement.lang = 'en';
    (environment as { siteUrl: string }).siteUrl = 'https://hudhudnest.com';
    service = TestBed.inject(PropertyPrintService);
  });

  const labels = (p: Property) => service.rows(p).map(r => `${r.label}: ${r.value}`);
  const rent = (o: Partial<Property> = {}) => makeProperty({
    listingType: 'ForRent', purchasePrice: undefined, coldRent: 700, floor: 2, ...o
  } as Partial<Property>);

  it('a sale prints the ownership type (Unknown included), the negotiable note and no rent fields', () => {
    const sale = makeProperty({ legalStatus: 'GreenDeed', isPriceNegotiable: true, deposit: 5000, rentalDurationType: 'OneYear' } as Partial<Property>);
    expect(labels(sale)).toContain('Ownership type: Green Deed (Tabu)');
    expect(labels({ ...sale, legalStatus: 'Unknown' } as Property)).toContain('Ownership type: Unknown');
    expect(service.negotiableNote(sale)).toBe('Price negotiable');
    expect(service.buildDocument(sale)).toContain('class="negotiable"');
    expect(service.prices(sale).map(r => r.label)).toEqual(['Purchase price']);
    expect(labels(sale).join('|')).not.toContain('Lease');
  });

  it('a rental prints no ownership, the lease term and dates, and its own prices only', () => {
    const r = rent({ legalStatus: 'GreenDeed', purchasePrice: 99999, rentalDurationType: 'OneYear', rentalStartDate: '2027-01-05', rentalEndDate: '2027-12-31', deposit: 1400 } as Partial<Property>);
    const rows = labels(r).join('|');
    expect(rows).not.toContain('Ownership type');
    expect(rows).toContain('Lease term: 1 Year');
    expect(rows).toContain('05/01/2027');
    expect(rows).toContain('31/12/2027');
    expect(service.prices(r).map(x => x.label)).toEqual(['Base rent', 'Deposit']);
  });

  it('prints the ground floor as such, and no floor when there is none', () => {
    expect(labels(rent({ floor: 0 }))).toContain('Floor: Ground floor');
    expect(labels(rent({ floor: 3 }))).toContain('Floor: 3');
    expect(labels(rent({ floor: undefined })).join('|')).not.toContain('Floor');
  });

  it('prints furnishing and heating only when they are an explicit answer', () => {
    expect(labels(rent({ furnishingStatus: 'Furnished', heatingType: 'Gas' } as Partial<Property>))).toEqual(
      jasmine.arrayContaining(['Furnishing: Furnished', 'Heating: Gas heating']));
    const none = labels(rent({ furnishingStatus: 'Unfurnished', heatingType: 'Unknown' } as Partial<Property>)).join('|');
    expect(none).not.toContain('Furnishing');
    expect(none).not.toContain('Heating');
  });

  it('never prints a deposit on a sale, and states a negotiable rent only with a rent to qualify', () => {
    expect(service.prices(makeProperty({ deposit: 5000 })).map(r => r.label)).not.toContain('Deposit');
    expect(service.negotiableNote(rent({ isPriceNegotiable: true }))).toBe('Price negotiable');
    expect(service.negotiableNote(rent({ isPriceNegotiable: true, coldRent: undefined }))).toBeNull();
    expect(service.negotiableNote(makeProperty({ isPriceNegotiable: false }))).toBeNull();
  });

  it('prints the Arabic labels for an Arabic listing', () => {
    document.documentElement.lang = 'ar';
    TestBed.inject(TranslateService).use('ar');
    const text = service.rows(makeProperty({ legalStatus: 'GreenDeed', floor: 0 } as Partial<Property>)).map(r => `${r.label}: ${r.value}`).join('|');
    expect(text).toContain('طابو أخضر');
    expect(text).toContain('أرضي');
  });
});
