// =====================================================================
// FavoritesPage — the heart on a card removes the property from the list at once, and the list
// is the server's own (GET /favorites).
// =====================================================================
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';

import { By } from '@angular/platform-browser';
import { AuthService } from '../../core/auth/auth.service';
import { ListingReportsService } from '../../core/api/listing-reports.service';
import { FavoritesApiService } from '../../core/api/favorites-api.service';
import { FavoritesPage } from './favorites.page';
import { provideLocationNamesStub } from '../../core/api/location-names.service.testing';

describe('FavoritesPage', () => {
  function create() {
    const favoritesApi = jasmine.createSpyObj('FavoritesApiService', ['getFavorites']);
    favoritesApi.getFavorites.and.returnValue(of([
      { propertyId: 'a', property: { title: 'شقة أ' } },
      { propertyId: 'b', property: { title: 'شقة ب' } }
    ]));

    TestBed.configureTestingModule({
      imports: [FavoritesPage, TranslateModule.forRoot()],
      providers: [provideLocationNamesStub(),provideRouter([]), { provide: FavoritesApiService, useValue: favoritesApi }]
    });
    return TestBed.createComponent(FavoritesPage).componentInstance;
  }

  it('✅ loads the favorites from the server', () => {
    const page = create();

    expect(page.favorites().length).toBe(2);
  });

  it('✅ un-favoriting a card drops it from the list at once', () => {
    const page = create();

    page.onFavoriteChanged('a', 'Property', false);

    expect(page.favorites().map(f => page.getPropertyId(f))).toEqual(['b']);
  });

  it('✅ a heart that ends up favorited (e.g. re-added) leaves the list alone', () => {
    const page = create();

    page.onFavoriteChanged('a', 'Property', true);

    expect(page.favorites().length).toBe(2);
  });

  // ── Short stays live in the same list, with their own price, link and removal ──
  describe('with short stays', () => {
    const items = [
      { propertyId: 'p1', listingKind: 'Property', property: { title: 'شقة للبيع', purchasePrice: 90000, currencyCode: 'USD' } },
      { propertyId: 's1', listingKind: 'ShortStay', property: { title: 'شاليه البحر', city: 'طرطوس', currencyCode: 'USD', pricePerNight: 55, capacity: 4, bedrooms: 2, mainImageUrl: 'https://img.test/s1.jpg' } },
      // Same text id in both kinds: they must stay two separate entries.
      { propertyId: 'same', listingKind: 'Property', property: { title: 'بيت' } },
      { propertyId: 'same', listingKind: 'ShortStay', property: { title: 'غرفة', currencyCode: 'USD', pricePerNight: 20 } }
    ];

    function render() {
      // The cards render the shared heart and report button, so those collaborators are stubbed (not under test here).
      const favoritesApi = {
        getFavorites: () => of(items),
        favoriteIds: signal<ReadonlySet<string>>(new Set()),
        shortStayFavoriteIds: signal<ReadonlySet<string>>(new Set()),
        loadState: signal('ready'),
        toggleFavorite: () => of(false)
      };
      TestBed.configureTestingModule({
        imports: [FavoritesPage, TranslateModule.forRoot()],
        providers: [
          provideLocationNamesStub(), provideRouter([]),
          { provide: FavoritesApiService, useValue: favoritesApi },
          { provide: AuthService, useValue: { getAccessToken: () => 't', getCurrentUserId: () => 'me' } },
          { provide: ListingReportsService, useValue: { reasons: () => of([]), openFor: () => of({ hasOpenReport: false }) } }
        ]
      });
      const fixture = TestBed.createComponent(FavoritesPage);
      fixture.detectChanges();
      return fixture;
    }

    it('✅ tells the kinds apart and falls back to Property when the API sends no kind', () => {
      const page = render().componentInstance;

      expect(page.kindOf(items[0] as never)).toBe('Property');
      expect(page.kindOf(items[1] as never)).toBe('ShortStay');
      expect(page.kindOf({ propertyId: 'x' })).toBe('Property');
    });

    it('✅ a short stay opens its own page, a property keeps /properties', () => {
      const fixture = render();
      const page = fixture.componentInstance;

      expect(page.detailBase(items[1] as never)).toBe('/short-stay');
      expect(page.detailBase(items[0] as never)).toBe('/properties');
      const hrefs = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('article.card a[href]')).map(a => a.getAttribute('href'));
      expect(hrefs).toContain('/short-stay/s1');
      expect(hrefs).toContain('/properties/p1');
      expect(hrefs).not.toContain('/properties/s1');
    });

    it('✅ shows the nightly price (never "price not set") and the guest facts for a short stay, the sale price for a property', () => {
      const page = render().componentInstance;

      expect(page.getPrice(items[1] as never)).toContain('55');
      expect(page.hasNightlyPrice(items[1] as never)).toBeTrue();
      expect(page.isMonthlyPrice(items[1] as never)).toBeFalse();
      expect(page.getStayFacts(items[1] as never)).toContain('4');
      expect(page.getStayFacts(items[0] as never)).toBe('');
      expect(page.getPrice(items[0] as never)).toContain('90');
    });

    it('✅ only short-stay cards carry the kind badge; the card uses the short stay photo', () => {
      const fixture = render();
      const cards = fixture.debugElement.queryAll(By.css('article.card'));

      expect(cards.length).toBe(4);
      expect(cards[0].query(By.css('[data-testid="favorite-kind-badge"]'))).toBeNull();
      expect(cards[1].query(By.css('[data-testid="favorite-kind-badge"]'))).not.toBeNull();
      expect(cards[1].query(By.css('img.thumb')).nativeElement.getAttribute('src')).toBe('https://img.test/s1.jpg');
    });

    it('✅ removing a short stay drops only that entry — the same id as a property stays', () => {
      const page = render().componentInstance;

      page.onFavoriteChanged('same', 'ShortStay', false);

      const left = page.favorites().map(f => `${page.kindOf(f)}:${page.getPropertyId(f)}`);
      expect(left).toEqual(['Property:p1', 'ShortStay:s1', 'Property:same']);
    });

    it('✅ track keys include the kind, so equal ids of two kinds are two cards', () => {
      const page = render().componentInstance;

      expect(page.trackById(2, items[2] as never)).not.toBe(page.trackById(3, items[3] as never));
    });
  });
});
