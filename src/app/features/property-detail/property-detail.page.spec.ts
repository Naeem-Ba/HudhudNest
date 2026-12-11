// The property detail page rendered with the real en/ar/de/tr files: which fields a sale, a rental and a
// combined listing show, and that a field of one type never leaks into the other (audit LD-01..LD-05).
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NEVER, of } from 'rxjs';

import ar from '../../../../public/i18n/ar.json';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import tr from '../../../../public/i18n/tr.json';
import { PropertyDetailPage } from './property-detail.page';
import { PropertyApiService } from '../../core/api/property-api.service';
import { ReviewService } from '../../core/api/review.service';
import { ListingTranslationService } from '../../core/api/listing-translation.service';
import { ListingViewTrackingService } from '../../core/listing-views/listing-view-tracking.service';
import { PropertyMetaService } from '../../core/sharing/property-meta.service';
import { LanguageService, LangCode } from '../../core/services/language.service';
import { UiLanguageState, captureUiLanguageState, restoreUiLanguageState } from '../../core/i18n/ui-language-state.testing';
import { Property } from '../../core/models/property.model';

const sale = {
  id: '11111111-1111-4111-8111-111111111111', title: 'شقة للبيع', description: 'وصف', street: 'شارع 1', city: 'دمشق', countryCode: 'SY',
  listingType: 'ForSale', status: 'Available', purchasePrice: 120000, currencyCode: 'USD', area: 90, areaUnit: 'SquareMeter',
  rooms: 3, floor: 2, legalStatus: 'GreenDeed', furnishingStatus: 'Unfurnished', isPriceNegotiable: false,
  ownerId: 'o1', amenities: [], imageUrls: [], isPublished: true
} as unknown as Property;

const rent = {
  ...sale, id: '22222222-2222-4222-8222-222222222222', title: 'شقة للإيجار', listingType: 'ForRent', purchasePrice: undefined, coldRent: 700, warmRent: undefined,
  legalStatus: 'Unknown', rentalDurationType: 'OneYear', rentalStartDate: '2027-01-01', rentalEndDate: '2027-12-31', floor: 0
} as unknown as Property;

describe('PropertyDetailPage (rendered)', () => {
  async function render(property: Property, lang = 'en') {
    TestBed.configureTestingModule({
      imports: [PropertyDetailPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PropertyApiService, useValue: { getProperty: () => of(property) } },
        { provide: ReviewService, useValue: { getReviews: () => NEVER, getPropertyReviews: () => NEVER } },
        { provide: ListingTranslationService, useValue: { ensure: () => NEVER } },
        { provide: ListingViewTrackingService, useValue: { record: () => NEVER } },
        { provide: PropertyMetaService, useValue: { applyTo: () => undefined, markNotFound: () => undefined, clear: () => undefined } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: property.id })), snapshot: { paramMap: convertToParamMap({ id: property.id }), queryParamMap: convertToParamMap({}) }, queryParamMap: NEVER } }
      ]
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', en as never);
    translate.setTranslation('ar', ar as never);
    translate.setTranslation('de', de as never);
    translate.setTranslation('tr', tr as never);
    // The language service decides the language (and the page direction); using TranslateService directly
    // lets it fall back to the device language the first time a localised pipe creates it.
    TestBed.inject(LanguageService).use(lang as LangCode, 'ephemeral');
    const fixture = TestBed.createComponent(PropertyDetailPage);
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 20));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }


  // LanguageService.use() writes <html lang/dir> and the rtl/ltr body class: put them back as found after each test
  // (also when it fails), so nothing leaks to the next spec whatever the order and whichever specs are run.
  let uiLanguage: UiLanguageState;
  beforeEach(() => { uiLanguage = captureUiLanguageState(); });
  afterEach(() => restoreUiLanguageState(uiLanguage));

  const txt = (el: HTMLElement, sel: string) => (el.querySelector(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();

  it('LD-01: shows the ownership type on a sale, and "Unknown" as such', async () => {
    let el = await render(sale);
    expect(txt(el, '[data-testid=ownership-row]')).toContain('Ownership type');
    expect(txt(el, '[data-testid=ownership-row]')).toContain('Green Deed (Tabu)');
    TestBed.resetTestingModule();
    el = await render({ ...sale, legalStatus: 'Unknown' } as Property);
    expect(txt(el, '[data-testid=ownership-row]')).toContain('Unknown');
  });

  for (const [lang, expected] of [['ar', 'طابو أخضر'], ['de', 'Grüner Tabu (Eigentumsurkunde)'], ['tr', 'Yeşil tapu (Tabu)']] as const) {
    it(`LD-01: names the ownership type in ${lang}`, async () => {
      expect(txt(await render(sale, lang), '[data-testid=ownership-row]')).toContain(expected);
    });
  }

  it('LD-01: shows no ownership row on a rental', async () => {
    expect((await render(rent)).querySelector('[data-testid=ownership-row]')).toBeNull();
  });

  it('LD-02: a negotiable price is stated in the top card and in the price section', async () => {
    const el = await render({ ...sale, isPriceNegotiable: true } as Property);
    expect(txt(el, '[data-testid=price-negotiable-badge]')).toBe('Price negotiable');
    expect(txt(el, '[data-testid=price-card-negotiable]')).toBe('Price negotiable');
  });

  it('LD-02: a fixed price states nothing, and neither does a negotiable listing without a price', async () => {
    let el = await render(sale);
    expect(el.querySelector('[data-testid=price-negotiable-badge]')).toBeNull();
    expect(el.querySelector('[data-testid=price-card-negotiable]')).toBeNull();
    TestBed.resetTestingModule();
    el = await render({ ...sale, purchasePrice: undefined, isPriceNegotiable: true } as unknown as Property);
    expect(el.querySelector('[data-testid=price-negotiable-badge]')).toBeNull();
    expect(el.querySelector('[data-testid=price-card-negotiable]')).toBeNull();
  });

  it('LD-03: the ground floor is shown, in the chip and in the details', async () => {
    const el = await render(rent);
    expect(txt(el, '[data-testid=floor-chip]')).toContain('Ground floor');
    expect(txt(el, '[data-testid=floor-row]')).toContain('Ground floor');
  });

  it('LD-03: a listing without a floor shows none', async () => {
    const el = await render({ ...sale, floor: undefined } as Property);
    expect(el.querySelector('[data-testid=floor-chip]')).toBeNull();
    expect(el.querySelector('[data-testid=floor-row]')).toBeNull();
  });

  it('LD-04: a rental with only the base rent is headed "Base rent", never "Total rent"', async () => {
    const el = await render(rent);
    expect(txt(el, '[data-testid=rent-headline-label]')).toBe('Base rent');
    expect(txt(el, '[data-testid=rent-headline-label]')).not.toContain('Total');
  });

  it('LD-04: with the all-inclusive rent set the headline is "Total rent"', async () => {
    const el = await render({ ...rent, warmRent: 900 } as Property);
    expect(txt(el, '[data-testid=rent-headline-label]')).toBe('Total rent');
    expect(txt(el, '[data-testid=rent-headline-value]')).toContain('900');
  });

  it('LD-05: shows the lease term and both dates on a rental, and nothing of it on a sale', async () => {
    let el = await render(rent);
    expect(txt(el, '[data-testid=rental-duration-row]')).toContain('1 Year');
    expect(txt(el, '[data-testid=rental-start-row]')).toContain('01/01/2027');
    expect(txt(el, '[data-testid=rental-end-row]')).toContain('31/12/2027');
    TestBed.resetTestingModule();
    el = await render(sale);
    expect(el.querySelector('[data-testid=rental-duration-row]')).toBeNull();
    expect(el.querySelector('[data-testid=rental-start-row]')).toBeNull();
  });

  it('LD-05: a rental without the term fields renders without them', async () => {
    const el = await render({ ...rent, rentalDurationType: null, rentalStartDate: null, rentalEndDate: null } as unknown as Property);
    expect(el.querySelector('[data-testid=rental-duration-row]')).toBeNull();
    expect(el.querySelector('[data-testid=rental-start-row]')).toBeNull();
    expect(el.querySelector('[data-testid=rental-end-row]')).toBeNull();
  });

  it('a combined listing shows ownership (sale part) and the lease term (rent part), no mixing on pure types', async () => {
    const el = await render({ ...rent, listingType: 'ForRentAndSale', purchasePrice: 90000, legalStatus: 'Notary' } as Property);
    expect(txt(el, '[data-testid=ownership-row]')).toContain('Notary Contract');
    expect(el.querySelector('[data-testid=rental-duration-row]')).not.toBeNull();
  });

  it('LD-06: furnished / semi-furnished and a chosen heating type are shown', async () => {
    let el = await render({ ...rent, furnishingStatus: 'Furnished', heatingType: 'FloorHeating' } as unknown as Property);
    expect(txt(el, '[data-testid=furnishing-row]')).toContain('Furnished');
    expect(txt(el, '[data-testid=heating-row]')).toContain('Underfloor heating');
    TestBed.resetTestingModule();
    el = await render({ ...rent, furnishingStatus: 'SemiFurnished', heatingType: 2 } as unknown as Property);
    expect(txt(el, '[data-testid=furnishing-row]')).toContain('Semi-Furnished');
    expect(txt(el, '[data-testid=heating-row]')).toContain('Gas heating');
  });

  it('LD-06: the stored defaults (Unfurnished, Unknown heating, nothing at all) are not shown as owner data', async () => {
    let el = await render({ ...rent, furnishingStatus: 'Unfurnished', heatingType: 'Unknown' } as unknown as Property);
    expect(el.querySelector('[data-testid=furnishing-row]')).toBeNull();
    expect(el.querySelector('[data-testid=heating-row]')).toBeNull();
    TestBed.resetTestingModule();
    el = await render({ ...rent, furnishingStatus: undefined, heatingType: 0 } as unknown as Property);
    expect(el.querySelector('[data-testid=furnishing-row]')).toBeNull();
    expect(el.querySelector('[data-testid=heating-row]')).toBeNull();
  });

  for (const [lang, expected] of [['ar', 'مفروش'], ['de', 'Möbliert'], ['tr', 'Eşyalı']] as const) {
    it(`LD-06: names the furnishing in ${lang}`, async () => {
      const el = await render({ ...rent, furnishingStatus: 'Furnished' } as unknown as Property, lang);
      expect(txt(el, '[data-testid=furnishing-row]')).toContain(expected);
    });
  }

  it('LD-07: a sale never shows a "deposit" row; a rental shows it once; a combined listing shows it once', async () => {
    let el = await render({ ...sale, deposit: 5000 } as Property);
    expect(el.querySelector('[data-testid=deposit-row]')).toBeNull();
    expect((el.textContent ?? '')).not.toContain('Deposit');
    TestBed.resetTestingModule();
    el = await render({ ...rent, deposit: 1400 } as Property);
    expect(el.querySelectorAll('[data-testid=deposit-row]').length).toBe(1);
    TestBed.resetTestingModule();
    el = await render({ ...rent, listingType: 'ForRentAndSale', purchasePrice: 90000, deposit: 1400 } as Property);
    expect(el.querySelectorAll('[data-testid=deposit-row]').length).toBe(1);
  });

  // F-3: a rental without any rent value shows no rent block (no label, no dash, no "/ month").
  describe('F-3 rent block without a rent', () => {
    const noRent = (o: Record<string, unknown>) => ({ ...rent, coldRent: undefined, warmRent: undefined, ...o }) as unknown as Property;
    const block = (el: HTMLElement) => el.querySelector('[data-testid=rent-headline]');

    for (const [name, o] of [
      ['both absent', {}],
      ['both null', { coldRent: null, warmRent: null }],
      ['both zero (0 means "not set")', { coldRent: 0, warmRent: 0 }],
      ['zero and null', { coldRent: 0, warmRent: null }]
    ] as const) {
      it(`hides the block when ${name}`, async () => {
        const el = await render(noRent(o));
        expect(block(el)).toBeNull();
        expect(el.querySelector('[data-testid=rent-headline-label]')).toBeNull();
        expect(el.querySelector('[data-testid=rent-headline-value]')).toBeNull();
        expect(txt(el, '.summary-card')).not.toContain('/month');
        expect(txt(el, '.summary-card')).not.toContain('—');
      });
    }

    it('shows the block with the base rent only, the total rent only, or both', async () => {
      let el = await render(noRent({ coldRent: 700 }));
      expect(txt(el, '[data-testid=rent-headline]')).toContain('Base rent');
      expect(txt(el, '[data-testid=rent-headline]')).toContain('/month');
      TestBed.resetTestingModule();
      el = await render(noRent({ warmRent: 850 }));
      expect(txt(el, '[data-testid=rent-headline]')).toContain('Total rent');
      expect(txt(el, '[data-testid=rent-headline-value]')).toContain('850');
      TestBed.resetTestingModule();
      el = await render(noRent({ coldRent: 700, warmRent: 850 }));
      expect(txt(el, '[data-testid=rent-headline]')).toContain('Total rent');
      expect(txt(el, '[data-testid=rent-headline-value]')).toContain('850');
    });

    it('leaves a sale and a combined listing with a sale price alone', async () => {
      let el = await render(sale);
      expect(block(el)).toBeNull();
      expect(txt(el, '.summary-card')).toContain('$120,000');
      TestBed.resetTestingModule();
      el = await render({ ...rent, listingType: 'ForRentAndSale', purchasePrice: 90000, coldRent: undefined, warmRent: undefined } as unknown as Property);
      expect(block(el)).toBeNull();
      expect(txt(el, '.summary-card')).toContain('$90,000');
    });
  });
});
