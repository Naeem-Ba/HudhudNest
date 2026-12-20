// Short-stay detail page, price and minimum stay (audit LD-08, LD-09, LD-10), rendered with the real language files.
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NEVER, Observable, map, of, throwError, timer } from 'rxjs';

import ar from '../../../../../public/i18n/ar.json';
import de from '../../../../../public/i18n/de.json';
import en from '../../../../../public/i18n/en.json';
import tr from '../../../../../public/i18n/tr.json';
import { FavoritesApiService } from '../../../core/api/favorites-api.service';
import { SocialShareService } from '../../../core/sharing/social-share.service';
import { ListingReportsService } from '../../../core/api/listing-reports.service';
import { ShortStayDetailPage } from './short-stay-detail.page';
import { ShortStayListingApiService } from '../../../core/api/short-stay-listing-api.service';
import { ShortStayBookingApiService } from '../../../core/api/short-stay-booking-api.service';
import { LookupsApiService } from '../../../core/api/lookups-api.service';
import { LocationsApiService } from '../../../core/api/locations-api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { ToastService } from '../../../shared/services/toast.service';
import { PageMetaService } from '../../../core/services/page-meta.service';
import { ListingViewTrackingService } from '../../../core/listing-views/listing-view-tracking.service';
import { ListingTranslationService } from '../../../core/api/listing-translation.service';
import { LanguageService, LangCode } from '../../../core/services/language.service';
import { UiLanguageState, captureUiLanguageState, restoreUiLanguageState } from '../../../core/i18n/ui-language-state.testing';
import { PricingBreakdown, RoomTypeDto, ShortStayListing } from '../../../core/models/short-stay.model';

const Y = new Date().getFullYear() + 1;
const MARCH_IN = `${Y}-03-10`, MARCH_OUT = `${Y}-03-12`;     // 2 nights, outside the season
const AUG_IN = `${Y}-08-10`, AUG_OUT = `${Y}-08-12`;         // 2 nights, inside the season

const room = (over: Partial<RoomTypeDto> = {}): RoomTypeDto => ({
  id: 'rt1', name: 'Room', basePricePerNight: 80, capacity: 4, isActive: true,
  units: [{ id: 'u1', label: '1', isActive: true }], pricingRules: [],
  minimumStayRules: [
    { id: 'm1', minimumNights: 2, dateRangeStart: null, dateRangeEnd: null },
    { id: 'm2', minimumNights: 7, dateRangeStart: `${Y}-08-01`, dateRangeEnd: `${Y}-08-31` }
  ],
  ...over
});

const listingWith = (over: Record<string, unknown> = {}) => ({
  id: 'l1', ownerId: 'o1', propertyId: null, accommodationTypeId: 6, accommodationTypeCode: 'chalet', currencyCode: 'USD',
  title: 'Sea chalet', description: 'Nice', capacity: 4, bedrooms: 2, bathrooms: 1,
  checkInTime: '14:00:00', checkOutTime: '11:00:00', selfCheckInEnabled: false, instantBookingEnabled: false,
  requestBookingEnabled: true, latitude: 35.5, longitude: 35.8, governorateId: 6, districtId: null, neighborhoodId: null,
  locationId: null, city: 'اللاذقية', locationVisibility: 'Exact', poolType: null, poolLocation: null,
  poolIsSeasonal: null, poolIsHeated: null, cleaningFee: 0, extraGuestFee: 0, extraBedFee: 0, allowsSmoking: false,
  allowsParties: false, allowsPets: false, petsPolicy: 'NotAllowed', quietHoursStart: null, quietHoursEnd: null,
  customRulesText: null, cancellationFreeCancellationDays: 0, cancellationDepositRefundable: false,
  cancellationCustomTermsText: null, depositPercentage: null, isPublished: true, publishedAt: null,
  roomTypes: [room()], photoUrls: [], amenityIds: [], agency: null, ...over
}) as unknown as ShortStayListing;

const breakdown = (minimumNightsRequired: number): PricingBreakdown => ({
  nights: [], nightsSubtotal: 160, cleaningFee: 0, extraGuestFee: 0, extraBedFee: 0, totalAmount: 160, minimumNightsRequired
});

describe('ShortStayDetailPage price and minimum stay (rendered)', () => {
  let previewCalls: Array<[string, string, string]>;

  async function render(
    listing: ShortStayListing,
    opts: { lang?: string; query?: Record<string, string>; ownerId?: string | null; preview?: (ci: string, co: string) => Observable<PricingBreakdown> } = {}
  ) {
    previewCalls = [];
    const preview = opts.preview ?? (() => of(breakdown(2)));
    TestBed.configureTestingModule({
      imports: [ShortStayDetailPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        // The page now shows the shared heart and report button; neither is under test here.
        { provide: FavoritesApiService, useValue: { favoriteIds: signal<ReadonlySet<string>>(new Set()), shortStayFavoriteIds: signal<ReadonlySet<string>>(new Set()), loadState: signal('ready'), toggleFavorite: () => of(true) } },
        { provide: SocialShareService, useValue: { getAvailableProviders: () => [], getPreview: () => null, getCopyLinkUrl: () => null } },
        { provide: ListingReportsService, useValue: { reasons: () => of([]), openFor: () => of({ hasOpenReport: false }), submit: () => NEVER } },
        { provide: ShortStayListingApiService, useValue: { getById: () => of(listing), getReviews: () => NEVER } },
        {
          provide: ShortStayBookingApiService,
          useValue: {
            getUnitAvailability: () => of([]),
            getPricingPreview: (unit: string, ci: string, co: string) => { previewCalls.push([unit, ci, co]); return preview(ci, co); }
          }
        },
        { provide: LookupsApiService, useValue: { getAmenities: () => of([]), getGovernorates: () => timer(0).pipe(map(() => [])), getDistricts: () => timer(0).pipe(map(() => [])) } },
        { provide: LocationsApiService, useValue: { getHierarchy: () => of([]) } },
        { provide: AuthService, useValue: { getCurrentUserId: () => opts.ownerId ?? null, getAccessToken: () => null } },
        { provide: ToastService, useValue: { show: () => undefined } },
        { provide: PageMetaService, useValue: { clear: () => undefined, applyDynamic: () => undefined, markNotFound: () => undefined } },
        { provide: ListingViewTrackingService, useValue: { record: () => of(null) } },
        { provide: ListingTranslationService, useValue: { ensure: () => of({ targetLanguage: 'en', status: 'same_language', title: { state: 'same_language' }, description: { state: 'same_language' } }) } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'l1' }), queryParamMap: convertToParamMap(opts.query ?? {}) } } }
      ]
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', en as never);
    translate.setTranslation('ar', ar as never);
    translate.setTranslation('de', de as never);
    translate.setTranslation('tr', tr as never);
    // The language service decides the language (and the page direction); using TranslateService directly
    // lets it fall back to the device language the first time a localised pipe creates it.
    TestBed.inject(LanguageService).use((opts.lang ?? 'en') as LangCode, 'ephemeral');
    const fixture = TestBed.createComponent(ShortStayDetailPage);
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 30));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  // LanguageService.use() writes <html lang/dir> and the rtl/ltr body class: put them back as found after each test
  // (also when it fails), so nothing leaks to the next spec whatever the order and whichever specs are run.
  let uiLanguage: UiLanguageState;
  beforeEach(() => { uiLanguage = captureUiLanguageState(); });
  afterEach(() => restoreUiLanguageState(uiLanguage));

  const text = (el: HTMLElement, sel: string) => (el.querySelector(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();

  describe('LD-08 minimum stay', () => {
    it('shows the default minimum, not the highest seasonal one, and notes that a longer one applies in some periods', async () => {
      const el = await render(listingWith());
      const hint = text(el, '[data-testid=min-nights]');
      expect(hint).toContain('Minimum stay: 2 night(s)');
      expect(hint).not.toContain('7 night');
      expect(hint).toContain('longer minimum stay applies in some periods');
    });

    it('keeps a 2-night stay outside the season that came with the link, and asks the server to price it', async () => {
      const el = await render(listingWith(), { query: { checkIn: MARCH_IN, checkOut: MARCH_OUT } });
      expect(previewCalls).toEqual([['u1', MARCH_IN, MARCH_OUT]]);
      expect(text(el, '[data-testid=min-nights]')).toContain('Minimum stay: 2 night(s)');
      expect(el.querySelector('[data-testid=min-nights-error]')).toBeNull();
    });

    it('takes the minimum from the server once it has priced the stay', async () => {
      const el = await render(listingWith(), { query: { checkIn: MARCH_IN, checkOut: MARCH_OUT }, preview: () => of(breakdown(3)) });
      expect(text(el, '[data-testid=min-nights]')).toContain('Minimum stay: 3 night(s)');
    });

    it('does not refuse a stay the server accepts, even when the listing rules say it is too short', async () => {
      const el = await render(listingWith(), { query: { checkIn: AUG_IN, checkOut: AUG_OUT }, preview: () => of(breakdown(1)) });
      expect(previewCalls.length).toBe(1);
      expect(el.querySelector('[data-testid=min-nights-error]')).toBeNull();
      expect(el.querySelector('.ssd__pricing')).not.toBeNull();
    });

    it('tells the visitor the minimum for that check-in date when the server refuses a stay inside the season', async () => {
      const el = await render(listingWith(), { query: { checkIn: AUG_IN, checkOut: AUG_OUT }, preview: () => throwError(() => ({ status: 400 })) });
      expect(text(el, '[data-testid=min-nights-error]')).toContain('minimum stay from this check-in date is 7 night(s)');
    });

    it('shows the generic message when the server refuses for another reason', async () => {
      const el = await render(listingWith(), { query: { checkIn: MARCH_IN, checkOut: MARCH_OUT }, preview: () => throwError(() => ({ status: 400 })) });
      expect(el.querySelector('[data-testid=min-nights-error]')).toBeNull();
      expect(text(el, '.ssd__error')).toContain('Could not calculate the price');
    });

    it('shows nothing about a minimum when there is none', async () => {
      const el = await render(listingWith({ roomTypes: [room({ minimumStayRules: [] })] }));
      expect(el.querySelector('[data-testid=min-nights]')).toBeNull();
    });
  });

  describe('LD-10 price', () => {
    it('shows the nightly price at the top, with its currency', async () => {
      const el = await render(listingWith());
      expect(text(el, '[data-testid=price-line]')).toContain('$80');
      expect(text(el, '[data-testid=price-line]')).toContain('per night');
      expect(text(el, '[data-testid=price-line]')).not.toContain('From');
    });

    it('keeps the decimals of a nightly price', async () => {
      const el = await render(listingWith({ roomTypes: [room({ basePricePerNight: 45.5 })] }));
      expect(text(el, '[data-testid=price-line]')).toContain('$45.5');
    });

    it('shows it to the owner too, who has no booking panel', async () => {
      const el = await render(listingWith(), { ownerId: 'o1' });
      expect(el.querySelector('.ssd__booking-card')).toBeNull();
      expect(text(el, '[data-testid=price-line]')).toContain('$80');
    });

    it('says "from" with the lowest price when several room types differ', async () => {
      const el = await render(listingWith({ roomTypes: [room(), room({ id: 'rt2', basePricePerNight: 60, units: [{ id: 'u2', label: '2', isActive: true }] })] }));
      expect(text(el, '[data-testid=price-line]')).toContain('From');
      expect(text(el, '[data-testid=price-line]')).toContain('$60');
    });

    it('shows no price when no unit can be booked', async () => {
      const el = await render(listingWith({ roomTypes: [room({ units: [{ id: 'u1', label: '1', isActive: false }] })] }));
      expect(el.querySelector('[data-testid=price-line]')).toBeNull();
      expect(el.querySelector('[data-testid=unavailable-now]')).not.toBeNull();
    });

    it('notes that seasonal or weekend prices depend on the dates', async () => {
      const rules = [{ id: 'p', ruleType: 'Weekend' as const, dayOfWeek: 5, dateRangeStart: null, dateRangeEnd: null, pricePerNight: 100 }];
      const el = await render(listingWith({ roomTypes: [room({ pricingRules: rules })] }));
      expect(text(el, '[data-testid=price-varies]')).toContain('Prices change on some dates');
      TestBed.resetTestingModule();
      expect((await render(listingWith())).querySelector('[data-testid=price-varies]')).toBeNull();
    });

    for (const [lang, word] of [['ar', 'لليلة الواحدة'], ['de', 'pro Nacht'], ['tr', 'gecelik']] as const) {
      it(`shows the price line in ${lang}`, async () => {
        expect(text(await render(listingWith(), { lang }), '[data-testid=price-line]')).toContain(word);
      });
    }
  });

  describe('LD-09 pool', () => {
    it('shows the pool details that exist', async () => {
      const el = await render(listingWith({ poolType: 'Private', poolLocation: 'Outdoor', poolIsSeasonal: true, poolIsHeated: false }));
      const pool = text(el, '[data-testid=pool]');
      expect(pool).toContain('Private pool');
      expect(pool).toContain('Outdoor');
      expect(pool).toContain('Seasonal');
      expect(pool).toContain('Not heated');
    });

    it('skips the unknown details and says "heated" when it is', async () => {
      const el = await render(listingWith({ poolType: 'Shared', poolLocation: null, poolIsSeasonal: null, poolIsHeated: true }));
      const pool = text(el, '[data-testid=pool]');
      expect(pool).toContain('Shared pool');
      expect(pool).toContain('Heated');
      expect(pool).not.toContain('Seasonal');
      expect(pool).not.toContain('Indoor');
    });

    it('shows no pool section for a listing without a pool', async () => {
      expect((await render(listingWith())).querySelector('[data-testid=pool]')).toBeNull();
    });

    it('names the pool in German', async () => {
      expect(text(await render(listingWith({ poolType: 'Private', poolIsHeated: true }), { lang: 'de' }), '[data-testid=pool]')).toContain('Privater Pool');
    });
  });
});
