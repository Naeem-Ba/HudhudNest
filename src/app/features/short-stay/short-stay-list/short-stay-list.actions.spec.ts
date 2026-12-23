// =====================================================================
// The short-stay cards carry the same heart and share button as the sale/rent cards, and tapping
// either must not open the listing (the title link covers the whole card; they sit above it). Rendered with the real
// shared buttons; only their data services are stubbed.
// =====================================================================
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';

import { FavoritesApiService } from '../../../core/api/favorites-api.service';
import { LocationsApiService } from '../../../core/api/locations-api.service';
import { LookupsApiService } from '../../../core/api/lookups-api.service';
import { provideLocationNamesStub } from '../../../core/api/location-names.service.testing';
import { ShortStayListingApiService } from '../../../core/api/short-stay-listing-api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { ShortStayListingSummary } from '../../../core/models/short-stay.model';
import { LanguageService } from '../../../core/services/language.service';
import { PreferencesService } from '../../../core/services/preferences.service';
import { PageMetaService } from '../../../core/services/page-meta.service';
import { SocialShareService } from '../../../core/sharing/social-share.service';
import { ShortStayShareSubject } from '../../../core/sharing/share.model';
import { locationsApiStub } from '../../../shared/ui/geo/locations-api.stub.spec';
import { ShortStayListPage } from './short-stay-list.page';

const card = {
  id: 's1', title: 'شاليه البحر', accommodationTypeCode: 'chalet', accommodationTypeNameAr: 'شاليه', capacity: 4, bedrooms: 2, bathrooms: 1,
  fromPricePerNight: 55, currencyCode: 'USD', city: 'طرطوس', mainPhotoUrl: 'https://img.test/s1.jpg', isPublished: true, averageRating: null, reviewCount: 0
} as unknown as ShortStayListingSummary;

describe('ShortStayListPage cards: heart and share', () => {
  let toggled: unknown[][];
  let sharedWith: unknown[];
  let router: Router;

  async function render() {
    toggled = [];
    sharedWith = [];
    const api = jasmine.createSpyObj('ShortStayListingApiService', ['search', 'getAccommodationTypes']);
    api.search.and.returnValue(of({ items: [card], page: 1, pageSize: 20, totalCount: 1, totalPages: 1, hasNext: false, hasPrevious: false }));
    api.getAccommodationTypes.and.returnValue(of([]));
    const lookups = jasmine.createSpyObj('LookupsApiService', ['getAmenities', 'getCurrencies', 'getGovernorates', 'getDistricts', 'getNeighborhoods', 'getCities']);
    lookups.getAmenities.and.returnValue(of([]));
    lookups.getCurrencies.and.returnValue(of([]));
    lookups.getGovernorates.and.returnValue(of([]));
    lookups.getDistricts.and.returnValue(of([]));
    lookups.getNeighborhoods.and.returnValue(of([]));
    lookups.getCities.and.returnValue(of([]));

    TestBed.configureTestingModule({
      imports: [ShortStayListPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        // Pipes and helpers deep in the page (title translation) make requests nobody answers here; none is under test.
        provideHttpClient(),
        provideHttpClientTesting(),
        provideLocationNamesStub(),
        { provide: ShortStayListingApiService, useValue: api },
        { provide: LookupsApiService, useValue: lookups },
        { provide: LocationsApiService, useValue: locationsApiStub() },
        { provide: LanguageService, useValue: { getCurrent: () => 'ar', currentLang$: of('ar') } },
        { provide: PreferencesService, useValue: { currency: null } },
        { provide: PageMetaService, useValue: jasmine.createSpyObj('PageMetaService', ['applyTranslated']) },
        { provide: AuthService, useValue: { getAccessToken: () => 'tok', getCurrentUserId: () => 'me' } },
        {
          provide: FavoritesApiService,
          useValue: {
            favoriteIds: signal<ReadonlySet<string>>(new Set()),
            shortStayFavoriteIds: signal<ReadonlySet<string>>(new Set(['s1'])),
            loadState: signal('ready'),
            toggleFavorite: (...args: unknown[]) => { toggled.push(args); return of(false); }
          }
        },
        {
          provide: SocialShareService,
          useValue: {
            getAvailableProviders: (subject: unknown) => { sharedWith.push(subject); return [{ platform: 'CopyLink', labelKey: 'SHARE.COPY_LINK', isAvailable: () => true, share: async () => ({ success: true }) }]; },
            getPreview: () => null,
            getCopyLinkUrl: () => 'https://hudhudnest.com/short-stay/s1'
          }
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({})), snapshot: { queryParamMap: convertToParamMap({}) } } }
      ]
    });
    router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(ShortStayListPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows a heart bound to the SHORT-STAY favorites (red here: s1 is saved) and a share button on each card', async () => {
    const el = await render();

    const heart = el.querySelector('article.ssl__card .fav-btn') as HTMLButtonElement;
    expect(heart).not.toBeNull();
    expect(heart.classList).toContain('fav-btn--active');
    expect(el.querySelector('article.ssl__card .share-trigger')).not.toBeNull();
  });

  it('the share button is handed the short-stay subject, so the link is /short-stay/:id', async () => {
    await render();

    const subject = sharedWith.find(s => !!s) as ShortStayShareSubject;
    expect(subject.kind).toBe('short-stay');
    expect(subject.id).toBe('s1');
    expect(subject.fromPricePerNight).toBe(55);
  });

  it('tapping the heart toggles the short stay and does NOT open the listing', async () => {
    const el = await render();
    const navigate = spyOn(router, 'navigate').and.resolveTo(true);

    (el.querySelector('article.ssl__card .fav-btn') as HTMLButtonElement).click();

    expect(toggled).toEqual([['s1', 'ShortStay']]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('tapping share opens the sheet and does NOT open the listing; tapping the card title does', async () => {
    const el = await render();
    const navigateByUrl = spyOn(router, 'navigateByUrl').and.resolveTo(true);

    (el.querySelector('article.ssl__card .share-trigger') as HTMLButtonElement).click();
    expect(navigateByUrl).not.toHaveBeenCalled();

    (el.querySelector('article.ssl__card a.ssl__card-link') as HTMLAnchorElement).click();
    expect(navigateByUrl).toHaveBeenCalledTimes(1);
    expect(router.serializeUrl(navigateByUrl.calls.mostRecent().args[0] as never)).toBe('/short-stay/s1');
  });

  it('every card is a real link to its listing, so a crawler and the keyboard can reach it', async () => {
    const el = await render();

    const cards = el.querySelectorAll('article.ssl__card');
    const links = el.querySelectorAll('article.ssl__card a.ssl__card-link[href^="/short-stay/"]');
    expect(cards.length).toBeGreaterThan(0);
    expect(links.length).toBe(cards.length);
    expect(links[0].getAttribute('href')).toBe('/short-stay/s1');
    expect(links[0].textContent?.trim()).toBe('شاليه البحر');
  });
});
