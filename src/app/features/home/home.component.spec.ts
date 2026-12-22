import { signal } from '@angular/core';
import { TestBed, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService, TranslationObject } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import tr from '../../../../public/i18n/tr.json';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { Router } from '@angular/router';

import { LocationNamesService } from '../../core/api/location-names.service';
import { LookupsApiService } from '../../core/api/lookups-api.service';
import { PropertyApiService } from '../../core/api/property-api.service';
import { Property, PropertyFilterDto } from '../../core/models/property.model';
import { InterestAreasService } from '../../core/services/interest-areas.service';
import { LanguageService } from '../../core/services/language.service';
import { PageMetaService } from '../../core/services/page-meta.service';
import { UrlService } from '../../core/services/url.service';
import { ListingTitleTranslationService } from '../../core/api/listing-title-translation.service';
import { FavoritesApiService } from '../../core/api/favorites-api.service';
import { AuthService } from '../../core/auth/auth.service';
import { HomeCardsApiService } from '../../core/api/home-cards-api.service';
import { HomeComponent } from './home.component';

function listing(id: string, createdAt: string, extra: Partial<Property> = {}): Property {
  return { id, title: `T-${id}`, city: 'Damascus', createdAt, images: [], imageUrls: [], ...extra } as Property;
}

describe('HomeComponent — latest listings', () => {
  let api: jasmine.SpyObj<PropertyApiService>;
  let interest$: BehaviorSubject<string | undefined>;

  let lang$: BehaviorSubject<string>;
  let translated = false;
  let homeSlides: unknown[] = [];

  function create() {
    translated = false;
    homeSlides = [];
    lang$ = new BehaviorSubject<string>('ar');
    api = jasmine.createSpyObj('PropertyApiService', ['getProperties']);
    interest$ = new BehaviorSubject<string | undefined>(undefined);

    TestBed.configureTestingModule({
      imports: [HomeComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        // The card heart (shared favorites set) is rendered for real; its services are stubbed here.
        { provide: FavoritesApiService, useValue: { favoriteIds: signal(new Set<string>()), loadState: signal('ready'), toggleFavorite: () => of(true) } },
        { provide: AuthService, useValue: { getAccessToken: () => null } },
        { provide: HomeCardsApiService, useValue: { get: () => of({ slides: homeSlides, rotationSeconds: 7, interestSource: 'None', generatedAtUtc: '' }), track: () => of({ counted: false }) } },
        { provide: PropertyApiService, useValue: api },
        { provide: InterestAreasService, useValue: { param$: interest$.asObservable() } },
        {
          provide: LookupsApiService,
          useValue: {
            getGovernorates: () => of([
              { id: 1, nameAr: 'دمشق', nameEn: 'Damascus', nameDe: null },
              { id: 2, nameAr: 'حلب', nameEn: 'Aleppo', nameDe: null }
            ]),
            getPropertyTypeCatalog: () => of([
              { id: 7, code: 'apartment', nameAr: 'شقة', nameEn: 'Apartment', category: 'Residential' }
            ])
          }
        },
        { provide: LocationNamesService, useValue: { city: () => 'Damascus', region: () => '', cityName: (c: string) => c, governorateName: () => '', locationLabel: () => '' } },
        { provide: LanguageService, useValue: { getCurrent: () => lang$.value, currentLang$: lang$.asObservable() } },
        {
          provide: ListingTitleTranslationService,
          useValue: {
            display: (_kind: string, _id: string, title: string) => (translated ? `EN ${title}` : title),
            hasTranslation: () => translated,
            showingOriginal: () => false,
            toggleOriginal: () => undefined
          }
        },
        { provide: PageMetaService, useValue: jasmine.createSpyObj('PageMetaService', ['applyTranslated']) },
        { provide: UrlService, useValue: { buildResponsiveUrl: () => null, buildResponsiveSrcSet: () => null } }
      ]
    });
    return TestBed.createComponent(HomeComponent);
  }

  it('shows the listings in the order the server sent: featured ads are not re-sorted away by date', () => {
    const fixture = create();
    api.getProperties.and.returnValue(of([
      listing('ad', '2026-01-01T00:00:00Z', { isFeatured: true }),
      listing('new-1', '2026-11-04T00:00:00Z'),
      listing('new-2', '2026-11-03T00:00:00Z'),
      listing('old-3', '2026-02-01T00:00:00Z'),
      listing('old-4', '2026-02-01T00:00:00Z'),
      listing('old-5', '2026-02-01T00:00:00Z'),
      listing('seventh', '2026-11-05T00:00:00Z')
    ]));

    fixture.componentInstance.ngOnInit();

    expect(fixture.componentInstance.properties.map(p => p.id)).toEqual(['ad', 'new-1', 'new-2', 'old-3', 'old-4', 'old-5']);
  });

  it('puts the smart card area in the hero instead of the old static phrase', () => {
    const fixture = create();
    api.getProperties.and.returnValue(of([]));
    fixture.detectChanges();

    const hero = fixture.nativeElement as HTMLElement;
    expect(hero.querySelector('app-home-smart-cards')).not.toBeNull();
    expect(hero.querySelector('.home-hero__eyebrow')).toBeNull();
    expect(hero.textContent).not.toContain('HOME.hero_subtitle');
  });

  it('offers the buy/rent request without an account in ONE band, with the kind preselected, and nowhere else', () => {
    const fixture = create();
    api.getProperties.and.returnValue(of([]));
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="home-request-chip"]')).toBeNull();
    expect(root.querySelector('[data-testid="home-request-buy"]')?.getAttribute('href')).toBe('/request?kind=buy');
    expect(root.querySelector('[data-testid="home-request-rent"]')?.getAttribute('href')).toBe('/request?kind=rent');
    const requestLinks = Array.from(root.querySelectorAll('a[href^="/request"]'));
    expect(requestLinks.length).toBe(2);
    expect(requestLinks.every(a => !!a.closest('[data-testid="home-request"]'))).toBe(true);
  });

  describe('one promotional slot per goal', () => {
    const hrefs = (root: HTMLElement) => Array.from(root.querySelectorAll('a[href]')).map(a => a.getAttribute('href') ?? '');
    const times = (all: string[], href: string) => all.filter(h => h === href).length;

    for (const withListings of [true, false]) {
      it(`${withListings ? 'with' : 'without'} listings: add-property, valuation and browse-all each appear once`, () => {
        const fixture = create();
        api.getProperties.and.returnValue(of(withListings ? [listing('a', '2026-01-01T00:00:00Z')] : []));
        fixture.detectChanges();
        const all = hrefs(fixture.nativeElement as HTMLElement).filter(h => !h.startsWith('/properties/'));

        expect(times(all, '/property-form')).toBe(1);
        expect(times(all, '/valuation')).toBe(1);
        expect(times(all, '/properties')).toBe(1); // the one "view all"; the sale/rent shortcuts carry a filter
        expect(times(all, '/properties?listingType=ForSale')).toBe(1);
        expect(times(all, '/properties?listingType=ForRent')).toBe(1);
        expect(times(all, '/services')).toBe(1);
        expect(times(all, '/offices')).toBe(1);
        expect(times(all, '/short-stay')).toBe(1);
        expect(times(all, '/investments')).toBe(1);
      });
    }

    it('the hero holds the search and no stack of call-to-action buttons', () => {
      const fixture = create();
      api.getProperties.and.returnValue(of([]));
      fixture.detectChanges();
      const hero = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="home-hero"]')!;
      expect(hero.querySelector('[data-testid="home-search"]')).not.toBeNull();
      expect(hero.querySelectorAll('a.btn, a.btn--outline').length).toBe(0);
    });

    it('without a smart card the aside offers a search by governorate, never a second plain "view all"', fakeAsync(() => {
      const fixture = create();
      api.getProperties.and.returnValue(of([]));
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      flushMicrotasks();
      fixture.detectChanges();
      const hero = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="home-hero"]')!;
      expect(hero.querySelector('[data-testid="home-slide"]')).toBeNull();
      const links = Array.from(hero.querySelectorAll('a[href]')).map(a => a.getAttribute('href'));
      expect(links.length).toBeGreaterThan(0);
      expect(links.every(h => h!.startsWith('/properties?governorateId='))).toBeTrue();
      expect(links).not.toContain('/properties');
    }));

    it('with a campaign the card shows its own link and the hero keeps the second column', fakeAsync(() => {
      const fixture = create();
      homeSlides = [{
        kind: 'promo', id: 'c1', reason: 'campaign', property: null,
        promo: { id: 'c1', badge: 'None', imageUrl: null, title: 'Winter offer', description: 'd', ctaLabel: 'Open', linkUrl: '/pricing', linkIsExternal: false, language: 'ar' }
      }];
      api.getProperties.and.returnValue(of([]));
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      flushMicrotasks();
      fixture.detectChanges();
      const hero = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="home-hero"]')!;
      expect(hero.querySelector('[data-testid="home-slide"]')?.getAttribute('href')).toBe('/pricing');
      expect(hero.querySelector('[data-testid="home-areas"]')).toBeNull();
    }));

    it('the search is the first block of the page', () => {
      const fixture = create();
      api.getProperties.and.returnValue(of([]));
      fixture.detectChanges();
      const home = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="home"]')!;
      expect(home.firstElementChild?.getAttribute('data-testid')).toBe('home-hero');
    });
  });

  it('asks the server for the six to show, with the visitor\'s areas', () => {
    const fixture = create();
    api.getProperties.and.returnValue(of([]));
    interest$.next('3,7');

    fixture.componentInstance.ngOnInit();

    expect(api.getProperties).toHaveBeenCalledOnceWith({ page: 1, pageSize: 6, interestGovernorateIds: '3,7' } as PropertyFilterDto);
  });

  it('asks again when the areas become known after the page (profile or saved searches arriving late)', () => {
    const fixture = create();
    api.getProperties.and.returnValue(of([]));
    fixture.componentInstance.ngOnInit();

    interest$.next('4');

    expect(api.getProperties.calls.allArgs().map(args => args[0]?.interestGovernorateIds)).toEqual([undefined, '4']);
  });

  it('shows an empty list, not an error screen, when loading fails', () => {
    const fixture = create();
    spyOn(console, 'error');
    api.getProperties.and.returnValue(throwError(() => new Error('offline')));

    fixture.componentInstance.ngOnInit();

    expect(fixture.componentInstance.properties).toEqual([]);
  });

  it('badges only the ad of the visitor\'s own area', () => {
    const fixture = create();
    api.getProperties.and.returnValue(of([
      listing('local-ad', '2026-01-01T00:00:00Z', { isFeatured: true, matchesInterestArea: true }),
      listing('other-ad', '2026-01-02T00:00:00Z', { isFeatured: true }),
      listing('plain', '2026-01-03T00:00:00Z')
    ]));

    fixture.detectChanges();

    const badges = fixture.nativeElement.querySelectorAll('.badge--area');
    expect(badges.length).toBe(1);
    expect(badges[0].closest('a, article, .prop-card')?.textContent).toContain('T-local-ad');
  });

  it('every card carries the same favorite heart as the listing list', () => {
    const fixture = create();
    api.getProperties.and.returnValue(of([listing('a', '2026-01-01T00:00:00Z'), listing('b', '2026-01-02T00:00:00Z')]));

    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('.prop-card');
    expect(cards.length).toBe(2);
    cards.forEach((card: Element) => expect(card.querySelector('app-favorite-toggle-button button.fav-btn')).not.toBeNull());
  });

  describe('hero search', () => {
    function ready() {
      const fixture = create();
      api.getProperties.and.returnValue(of([]));
      fixture.detectChanges();
      return fixture;
    }

    it('lists the governorates in the visitor\'s language only, never both spellings', () => {
      const fixture = ready();
      expect(fixture.componentInstance.governorateOptions.map(o => o.label)).toEqual(['دمشق', 'حلب']);

      lang$.next('en');
      expect(fixture.componentInstance.governorateOptions.map(o => o.label)).toEqual(['Damascus', 'Aleppo']);
    });

    it('lists the property types in the visitor\'s language', () => {
      const fixture = ready();
      expect(fixture.componentInstance.propertyTypeOptions.map(o => o.label)).toEqual(['شقة']);
    });

    it('main search lists the property types in German and Turkish, not in English (G-01)', () => {
      const fixture = ready();
      const translate = TestBed.inject(TranslateService);

      translate.setTranslation('de', de as TranslationObject);
      translate.use('de');
      lang$.next('de');
      expect(fixture.componentInstance.propertyTypeOptions.map(o => o.label)).toEqual(['Wohnung']);

      translate.setTranslation('tr', tr as TranslationObject);
      translate.use('tr');
      lang$.next('tr');
      expect(fixture.componentInstance.propertyTypeOptions.map(o => o.label)).toEqual(['Daire']);
    });

    it('catches up when the language file arrives after the language was announced', () => {
      const fixture = ready();
      const translate = TestBed.inject(TranslateService);

      lang$.next('de'); // announced, file not loaded yet: English name for now, never a key
      expect(fixture.componentInstance.propertyTypeOptions.map(o => o.label)).toEqual(['Apartment']);

      translate.setTranslation('de', de as TranslationObject);
      translate.use('de'); // the file is there
      expect(fixture.componentInstance.propertyTypeOptions.map(o => o.label)).toEqual(['Wohnung']);
    });

    it('opens the full list from the arrow of the location and type fields (no native datalist)', () => {
      const fixture = ready();
      const host: HTMLElement = fixture.nativeElement;
      expect(host.querySelector('datalist')).toBeNull();

      (host.querySelector('#heroSearchCity')!.closest('app-combo-box')!.querySelector('.combo__toggle') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(Array.from(host.querySelectorAll('.combo__option')).map(e => e.textContent!.trim())).toEqual(['دمشق', 'حلب']);
    });

    it('searches by ids so the results do not depend on the language the owner typed the city in', () => {
      const fixture = ready();
      const navigate = spyOn(TestBed.inject(Router), 'navigate');
      const home = fixture.componentInstance;
      home.searchGovernorateId = 2;
      home.searchPropertyTypeId = 7;
      home.searchListingType = 'ForRent';

      home.submitHeroSearch();

      expect(navigate).toHaveBeenCalledWith(['/properties'], {
        queryParams: { governorateId: 2, propertyTypeId: 7, listingType: 'ForRent' }
      });
    });

    it('sends nothing for fields left empty', () => {
      const fixture = ready();
      const navigate = spyOn(TestBed.inject(Router), 'navigate');

      fixture.componentInstance.submitHeroSearch();

      expect(navigate).toHaveBeenCalledWith(['/properties'], { queryParams: {} });
    });
  });

  it('shows each card title in the visitor\'s language when the translation is known, with the toggle bar above the list', () => {
    const fixture = create();
    translated = true;
    api.getProperties.and.returnValue(of([listing('a', '2026-11-04T00:00:00Z')]));

    fixture.componentInstance.ngOnInit();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.prop-card__title')?.textContent?.trim()).toBe('EN T-a');
    expect(el.querySelector('[data-testid="title-translation-bar"]')).not.toBeNull();
  });
});
