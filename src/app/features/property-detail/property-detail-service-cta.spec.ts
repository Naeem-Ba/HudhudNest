// Services audit P0: the "request a service for this property" entry point on the property page.
// It must be reachable by a guest (sent to sign in, returning with the form open), follow the session when it is
// restored after the first render, and never be a dead button: when no provider covers the property's
// governorate the page says so instead.
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, NEVER, Observable, of } from 'rxjs';

import en from '../../../../public/i18n/en.json';
import { PropertyDetailPage } from './property-detail.page';
import { PropertyApiService } from '../../core/api/property-api.service';
import { ReviewService } from '../../core/api/review.service';
import { ListingTranslationService } from '../../core/api/listing-translation.service';
import { ListingViewTrackingService } from '../../core/listing-views/listing-view-tracking.service';
import { PropertyMetaService } from '../../core/sharing/property-meta.service';
import { ServiceOfferingService } from '../../core/api/service-offering.service';
import { AuthService } from '../../core/auth/auth.service';
import { LanguageService, LangCode } from '../../core/services/language.service';
import { UiLanguageState, captureUiLanguageState, restoreUiLanguageState } from '../../core/i18n/ui-language-state.testing';
import { Property } from '../../core/models/property.model';
import { ServiceCategoryAvailabilityDto } from '../../core/models/provider-onboarding.model';

const property = {
  id: '11111111-1111-4111-8111-111111111111', title: 'شقة', description: 'وصف', street: 's', city: 'دمشق', countryCode: 'SY',
  listingType: 'ForSale', status: 'Available', purchasePrice: 120000, currencyCode: 'USD', area: 90, areaUnit: 'SquareMeter',
  rooms: 3, floor: 2, legalStatus: 'GreenDeed', furnishingStatus: 'Unfurnished', isPriceNegotiable: false,
  ownerId: 'o1', governorateId: 1, amenities: [], imageUrls: [], isPublished: true
} as unknown as Property;

describe('PropertyDetailPage service request entry point', () => {
  let uiLanguage: UiLanguageState;
  beforeEach(() => { uiLanguage = captureUiLanguageState(); });
  afterEach(() => restoreUiLanguageState(uiLanguage));

  const loggedIn$ = new BehaviorSubject(false);
  let availabilityCalls: Array<number | null | undefined>;

  async function render(availability: Observable<ServiceCategoryAvailabilityDto[]>, signedIn = false) {
    loggedIn$.next(signedIn);
    availabilityCalls = [];
    TestBed.configureTestingModule({
      imports: [PropertyDetailPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PropertyApiService, useValue: { getProperty: () => of(property) } },
        { provide: ReviewService, useValue: { getReviews: () => NEVER, getPropertyReviews: () => NEVER } },
        { provide: ListingTranslationService, useValue: { ensure: () => NEVER } },
        { provide: ListingViewTrackingService, useValue: { record: () => NEVER } },
        { provide: PropertyMetaService, useValue: { applyTo: () => undefined, markNotFound: () => undefined, clear: () => undefined } },
        { provide: ServiceOfferingService, useValue: { getAvailability: (g?: number | null) => { availabilityCalls.push(g); return availability; }, getByCategory: () => NEVER } },
        { provide: AuthService, useValue: {
            isLoggedIn$: loggedIn$.asObservable(), isAdmin$: of(false), currentUser$: of(null), authStatus$: of('anonymous'),
            getAccessToken: () => (loggedIn$.value ? 'token' : null), getCurrentUserId: () => (loggedIn$.value ? 'u1' : null), currentUserSnapshot: null
        } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: property.id })), snapshot: { paramMap: convertToParamMap({ id: property.id }), queryParamMap: convertToParamMap({}) }, queryParamMap: NEVER } }
      ]
    });
    TestBed.inject(TranslateService).setTranslation('en', en as never);
    TestBed.inject(LanguageService).use('en' as LangCode, 'ephemeral');
    const fixture = TestBed.createComponent(PropertyDetailPage);
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 20));
    fixture.detectChanges();
    return fixture;
  }
  const el = (f: { nativeElement: HTMLElement }) => f.nativeElement;
  const here = [{ category: 'Verification', offeringCount: 2 }] as ServiceCategoryAvailabilityDto[];
  const none = [{ category: 'Verification', offeringCount: 0 }] as ServiceCategoryAvailabilityDto[];

  it('shows the button to a guest when a provider covers the governorate, and asks for that governorate', async () => {
    const f = await render(of(here));
    expect(el(f).querySelector('[data-testid=request-service]')).not.toBeNull();
    expect(el(f).querySelector('[data-testid=service-none-note]')).toBeNull();
    expect(availabilityCalls).toEqual([1]);
  });

  it('shows a note instead of a dead button when no provider covers the governorate', async () => {
    const f = await render(of(none));
    expect(el(f).querySelector('[data-testid=request-service]')).toBeNull();
    expect(el(f).querySelector('[data-testid=service-none-note]')?.textContent).toContain('No services are available');
  });

  it('keeps the button while the availability is unknown or failed (the form explains)', async () => {
    const f = await render(NEVER);
    expect(el(f).querySelector('[data-testid=request-service]')).not.toBeNull();
  });

  it('sends a guest to sign in and returns with the form open', async () => {
    const f = await render(of(here));
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    (el(f).querySelector('[data-testid=request-service]') as HTMLButtonElement).click();
    expect(navigate).toHaveBeenCalledTimes(1);
    const [commands, extras] = navigate.calls.mostRecent().args as [string[], { queryParams: { returnUrl: string } }];
    expect(commands).toEqual(['/auth/login']);
    expect(extras.queryParams.returnUrl).toContain('service=open');
  });

  it('opens the form for a signed-in user, and follows a session restored after the first render', async () => {
    const f = await render(of(here), false);
    loggedIn$.next(true);
    f.detectChanges();
    (el(f).querySelector('[data-testid=request-service]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el(f).querySelector('#service-form-section')).not.toBeNull();
  });
});
