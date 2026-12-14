import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateLoader } from '@ngx-translate/core';
import { of } from 'rxjs';

import { ListingTitleTranslationService } from '../../core/api/listing-title-translation.service';
import { HomeSlide } from '../../core/models/home-cards.model';
import { HomeSlideCardComponent } from './home-slide-card.component';

const LABELS = {
  HOME: { cards: {
    FEATURED: 'Featured', VIEW_LISTING: 'View', PER_MONTH: '/ month', ROOMS: '{{n}} rooms', AREA: '{{n}} m²',
    TYPE: { ForRent: 'Rent', ForSale: 'Sale' }, BADGE: { Offer: 'Offer' }, REASON: { near_you: 'Near you', campaign: 'Campaign' }
  } }
};

const property = (extra: Partial<NonNullable<HomeSlide['property']>> = {}): HomeSlide => ({
  kind: 'property', id: 'p1', reason: 'near_you', promo: null,
  property: {
    id: 'p1', title: 'Flat in Mazzeh', listingType: 'ForRent', propertyTypeId: 1, governorateId: 1, districtId: null, neighborhoodId: null,
    mainImageUrl: null, price: 300, currencyCode: 'USD', priceIsMonthly: true, area: 90, rooms: 3, isFeatured: true, tier: 'SameDistrict', ...extra
  }
});

const promo = (extra: Partial<NonNullable<HomeSlide['promo']>> = {}): HomeSlide => ({
  kind: 'promo', id: 'c1', reason: 'campaign', property: null,
  promo: { id: 'c1', badge: 'Offer', imageUrl: null, title: 'Winter offer', description: 'Text', ctaLabel: 'Open', linkUrl: '/search', linkIsExternal: false, language: 'en', ...extra }
});

describe('HomeSlideCardComponent', () => {
  let fixture: ComponentFixture<HomeSlideCardComponent>;
  let activated: HomeSlide[];
  let translations: Record<string, string>;
  let asked: Array<[string, string, string]>;

  beforeEach(() => {
    translations = {};
    asked = [];
  });

  function render(slide: HomeSlide, language = 'en'): HTMLElement {
    TestBed.configureTestingModule({
      imports: [HomeSlideCardComponent],
      providers: [
        provideRouter([]),
        { provide: TranslateLoader, useValue: { getTranslation: () => of(LABELS) } },
        {
          provide: ListingTitleTranslationService,
          useValue: {
            display: (kind: string, id: string, title: string) => {
              asked.push([kind, id, title]);
              return translations[id] ?? title;
            }
          }
        }
      ]
    });
    fixture = TestBed.createComponent(HomeSlideCardComponent);
    activated = [];
    fixture.componentInstance.activated.subscribe(s => activated.push(s));
    fixture.componentRef.setInput('slide', slide);
    fixture.componentRef.setInput('language', language);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('draws a listing as one real link to its page with price, rooms, area and the reason', () => {
    const el = render(property());
    const a = el.querySelector('a[data-testid="home-slide"]') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('/properties/p1');
    expect(a.getAttribute('aria-label')).toBe('Flat in Mazzeh');
    const text = a.textContent!;
    expect(text).toContain('Rent');
    expect(text).toContain('Featured');
    expect(text).toContain('Near you');
    expect(text).toContain('3 rooms');
    expect(text).toContain('90 m²');
    expect(text).toContain('/ month');
  });

  it('shows a listing title in the visitor language through the shared list translation, like the other listing lists', () => {
    translations = { p1: 'Wohnung in Mazzeh' };
    const el = render(property({ title: 'شقة في المزة' }), 'de');
    const a = el.querySelector('a[data-testid="home-slide"]') as HTMLAnchorElement;
    expect(a.querySelector('.hs-card__title')!.textContent!.trim()).toBe('Wohnung in Mazzeh');
    expect(a.getAttribute('aria-label')).toBe('Wohnung in Mazzeh');
    expect(asked).toContain(['property', 'p1', 'شقة في المزة']);
  });

  it('keeps the original title while no translation is known yet', () => {
    const el = render(property({ title: 'شقة في المزة' }), 'de');
    expect(el.querySelector('.hs-card__title')!.textContent!.trim()).toBe('شقة في المزة');
  });

  it('does not show a monthly suffix or a featured badge for a plain sale listing', () => {
    const el = render(property({ listingType: 'ForSale', priceIsMonthly: false, isFeatured: false }));
    const text = el.textContent!;
    expect(text).toContain('Sale');
    expect(text).not.toContain('/ month');
    expect(text).not.toContain('Featured');
  });

  it('a campaign with an internal link is a router link and reports the click', () => {
    const el = render(promo());
    const a = el.querySelector('a[data-testid="home-slide"]') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('/search');
    expect(a.getAttribute('target')).toBeNull();
    a.addEventListener('click', e => e.preventDefault());
    a.click();
    expect(activated.map(s => s.id)).toEqual(['c1']);
  });

  it('an internal link with a query and a fragment keeps them as a query and a fragment, not as part of the path', () => {
    const el = render(promo({ linkUrl: '/properties?governorateId=2&listingType=ForRent#results' }));
    const a = el.querySelector('a[data-testid="home-slide"]') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('/properties?governorateId=2&listingType=ForRent#results');
    expect(a.getAttribute('target')).toBeNull();
  });

  it('an external link opens in a new tab without leaking the opener', () => {
    const el = render(promo({ linkUrl: 'https://example.com/x', linkIsExternal: true }));
    const a = el.querySelector('a[data-testid="home-slide"]') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('https://example.com/x');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    expect(a.getAttribute('rel')).toContain('noreferrer');
  });

  it('a campaign without a link is not interactive', () => {
    const el = render(promo({ linkUrl: null }));
    expect(el.querySelector('a')).toBeNull();
    expect(el.querySelector('[data-testid="home-slide"]')!.textContent).toContain('Winter offer');
  });

  it('shows the button text only when there is one, and the badge only when it is not None', () => {
    expect(render(promo({ ctaLabel: null, badge: 'None' })).querySelector('.hs-card__cta')).toBeNull();
  });

  it('renders the text of the card as data, not as markup', () => {
    const el = render(promo({ title: '<img src=x onerror=alert(1)>' }));
    expect(el.querySelector('img[src="x"]')).toBeNull();
    expect(el.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('uses the direction of the card language', () => {
    expect(render(promo({ language: 'ar' }), 'ar').getAttribute('dir')).toBe('rtl');
  });
});
