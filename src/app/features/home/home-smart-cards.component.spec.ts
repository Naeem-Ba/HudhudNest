import { ComponentFixture, TestBed, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, Observable, Subject, of, throwError } from 'rxjs';

import { HomeCardsApiService } from '../../core/api/home-cards-api.service';
import { HomeCardsQuery, HomeCardsResponse, HomeSlide } from '../../core/models/home-cards.model';
import { LanguageService } from '../../core/services/language.service';
import { RecentAreasService } from '../../core/services/recent-areas.service';
import {
  HOME_CARDS_LAST_STORAGE_KEY, HOME_GEO_STORAGE_KEY, HomeSmartCardsComponent, deviceKind, listingTypeValue, roundCoordinate
} from './home-smart-cards.component';

const promoSlide = (id: string): HomeSlide => ({
  kind: 'promo', id, reason: 'campaign', property: null,
  promo: { id, badge: 'Offer', imageUrl: null, title: `Promo ${id}`, description: 'd', ctaLabel: null, linkUrl: '/search', linkIsExternal: false, language: 'ar' }
});
const propertySlide = (id: string): HomeSlide => ({
  kind: 'property', id, reason: 'latest', promo: null,
  property: { id, title: `Listing ${id}`, listingType: 'ForRent', propertyTypeId: 1, governorateId: 1, districtId: null, neighborhoodId: null,
    mainImageUrl: null, price: 100, currencyCode: 'USD', priceIsMonthly: true, area: 50, rooms: 2, isFeatured: false, tier: 'General' }
});
const response = (slides: HomeSlide[], rotationSeconds = 7): HomeCardsResponse =>
  ({ slides, rotationSeconds, interestSource: 'None', generatedAtUtc: '2026-12-06T00:00:00Z' });

class FakeObserver {
  static last: FakeObserver | null = null;
  constructor(public cb: (entries: { isIntersecting: boolean }[]) => void) { FakeObserver.last = this; }
  observe(): void { /* test double */ }
  disconnect(): void { /* test double */ }
  show(visible: boolean): void { this.cb([{ isIntersecting: visible }]); }
}

describe('HomeSmartCardsComponent helpers', () => {
  it('rounds coordinates to two decimals (about 1 km)', () => {
    expect(roundCoordinate(33.513807)).toBe(33.51);
    expect(roundCoordinate(36.276528)).toBe(36.28);
    expect(roundCoordinate(-0.004)).toBe(-0);
  });

  it('classifies the device by width with the site breakpoints', () => {
    expect(deviceKind(375)).toBe('mobile');
    expect(deviceKind(640)).toBe('mobile');
    expect(deviceKind(768)).toBe('tablet');
    expect(deviceKind(980)).toBe('tablet');
    expect(deviceKind(1280)).toBe('desktop');
  });

  it('maps the hero form listing type to the API enum', () => {
    expect(listingTypeValue('ForRent')).toBe(1);
    expect(listingTypeValue('ForSale')).toBe(2);
    expect(listingTypeValue('')).toBeNull();
    expect(listingTypeValue(null)).toBeNull();
  });
});

describe('HomeSmartCardsComponent', () => {
  let fixture: ComponentFixture<HomeSmartCardsComponent>;
  let api: { get: jasmine.Spy; track: jasmine.Spy };
  let recent$: BehaviorSubject<number[]>;
  let getPosition: jasmine.Spy;
  let permission: PermissionState | 'missing';
  let originalObserver: typeof IntersectionObserver;

  function setup(opts: { reply?: () => Observable<HomeCardsResponse>; recent?: number[]; permission?: PermissionState | 'missing'; storedDenied?: boolean } = {}) {
    localStorage.removeItem(HOME_GEO_STORAGE_KEY);
    localStorage.removeItem(HOME_CARDS_LAST_STORAGE_KEY);
    if (opts.storedDenied) localStorage.setItem(HOME_GEO_STORAGE_KEY, 'denied');
    permission = opts.permission ?? 'prompt';
    recent$ = new BehaviorSubject<number[]>(opts.recent ?? []);
    api = {
      get: jasmine.createSpy('get').and.callFake(opts.reply ?? (() => of(response([propertySlide('p1')])))),
      track: jasmine.createSpy('track').and.returnValue(of({ counted: true }))
    };
    getPosition = jasmine.createSpy('getCurrentPosition').and.callFake((ok: PositionCallback) =>
      ok({ coords: { latitude: 33.513807, longitude: 36.276528 } } as GeolocationPosition));

    spyOnProperty(navigator, 'geolocation', 'get').and.returnValue({ getCurrentPosition: getPosition } as unknown as Geolocation);
    if (permission === 'missing') {
      spyOnProperty(navigator, 'permissions', 'get').and.returnValue(undefined as unknown as Permissions);
    } else {
      spyOn(navigator.permissions, 'query').and.callFake(() => Promise.resolve({ state: permission } as PermissionStatus));
    }

    TestBed.configureTestingModule({
      imports: [HomeSmartCardsComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: HomeCardsApiService, useValue: api },
        { provide: LanguageService, useValue: { getCurrent: () => 'ar', currentLang$: of('ar') } },
        { provide: RecentAreasService, useValue: { areas$: recent$.asObservable(), list: () => recent$.value } },
        { provide: TranslateLoader, useValue: { getTranslation: () => of({ HOME: { cards: {} } }) } }
      ]
    });
    fixture = TestBed.createComponent(HomeSmartCardsComponent);
    return fixture;
  }

  const lastQuery = (): HomeCardsQuery => api.get.calls.mostRecent().args[0];
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => {
    originalObserver = window.IntersectionObserver;
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = FakeObserver;
    FakeObserver.last = null;
  });

  afterEach(() => {
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = originalObserver;
    fixture?.destroy();
    localStorage.removeItem(HOME_GEO_STORAGE_KEY);
    localStorage.removeItem(HOME_CARDS_LAST_STORAGE_KEY);
  });

  it('asks the server at once with the language and device, and sends nothing it does not know', fakeAsync(() => {
    setup();
    fixture.detectChanges();
    tick(0);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(lastQuery()).toEqual(jasmine.objectContaining({ language: 'ar', governorateId: null, propertyTypeId: null, listingType: null, maxPrice: null, latitude: null, longitude: null, lastGovernorateId: null }));
    expect(['mobile', 'tablet', 'desktop']).toContain(lastQuery().device);
    flush();
  }));

  it('sends the hero form choices and the last searched area', fakeAsync(() => {
    setup({ recent: [5, 2] });
    fixture.componentRef.setInput('governorateId', 3);
    fixture.componentRef.setInput('propertyTypeId', 7);
    fixture.componentRef.setInput('listingType', 'ForSale');
    fixture.componentRef.setInput('maxPrice', 90000);
    fixture.detectChanges();
    tick(0);
    expect(lastQuery()).toEqual(jasmine.objectContaining({ governorateId: 3, propertyTypeId: 7, listingType: 2, maxPrice: 90000, lastGovernorateId: 5 }));
    flush();
  }));

  it('waits for the visitor to stop changing the form: many changes, one extra request', fakeAsync(() => {
    setup();
    fixture.detectChanges();
    tick(0);
    fixture.componentRef.setInput('maxPrice', 1);
    fixture.detectChanges();
    tick(200);
    fixture.componentRef.setInput('maxPrice', 12);
    fixture.detectChanges();
    tick(200);
    fixture.componentRef.setInput('maxPrice', 123);
    fixture.detectChanges();
    tick(499);
    expect(api.get).toHaveBeenCalledTimes(1);
    tick(2);
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(lastQuery().maxPrice).toBe(123);
    flush();
  }));

  it('shows the server cards (campaign: its own link; listing: that listing)', fakeAsync(() => {
    setup({ reply: () => of(response([promoSlide('c1')])) });
    const present: boolean[] = [];
    fixture.componentInstance.cardsPresent.subscribe(v => present.push(v));
    fixture.detectChanges();
    tick(0);
    flush();
    fixture.detectChanges();
    flushMicrotasks();
    const slide = el().querySelector('[data-testid="home-slide"]') as HTMLAnchorElement;
    expect(slide).not.toBeNull();
    expect(slide.getAttribute('href')).not.toBe('/properties');
    expect(present[present.length - 1]).toBeTrue();
    expect(el().classList).not.toContain('hsc--bare');
  }));

  it('while the first answer is on its way it keeps a placeholder of the card\'s height, then remembers what came', fakeAsync(() => {
    const later = new Subject<HomeCardsResponse>();
    setup({ reply: () => later });
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    expect(el().querySelector('[data-testid="home-carousel-loading"]')).not.toBeNull();
    later.next(response([]));
    later.complete();
    tick(0);
    fixture.detectChanges();
    expect(el().querySelector('[data-testid="home-carousel-loading"]')).toBeNull();
    expect(localStorage.getItem(HOME_CARDS_LAST_STORAGE_KEY)).toBe('none');
  }));

  it('reserves nothing while waiting when the last answer on this device was "no cards"', fakeAsync(() => {
    const later = new Subject<HomeCardsResponse>();
    setup({ reply: () => later });
    localStorage.setItem(HOME_CARDS_LAST_STORAGE_KEY, 'none');
    fixture = TestBed.createComponent(HomeSmartCardsComponent);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();
    expect(el().querySelector('[data-testid="home-carousel-loading"]')).toBeNull();
    expect(el().classList).toContain('hsc--bare');
    flush();
  }));

  it('draws NO card when the server has none: no stand-in "browse properties" link, no skeleton, no height of its own', fakeAsync(() => {
    setup({ reply: () => of(response([])) });
    const present: boolean[] = [];
    fixture.componentInstance.cardsPresent.subscribe(v => present.push(v));
    fixture.detectChanges();
    tick(0);
    flush();
    fixture.detectChanges();
    flushMicrotasks();
    expect(el().querySelector('[data-testid="home-slide"]')).toBeNull();
    expect(el().querySelector('app-home-carousel')).toBeNull();
    expect(el().querySelector('a[href="/properties"]')).toBeNull();
    expect(el().querySelector('[data-testid="home-carousel-loading"]')).toBeNull();
    expect(present[present.length - 1]).toBeFalse();
    expect(el().classList).toContain('hsc--bare');
  }));

  it('draws no card either when the request fails, and does not throw', fakeAsync(() => {
    setup({ reply: () => throwError(() => new Error('down')) });
    fixture.detectChanges();
    tick(0);
    flush();
    fixture.detectChanges();
    flushMicrotasks();
    expect(el().querySelector('[data-testid="home-slide"]')).toBeNull();
    expect(el().querySelector('a[href="/properties"]')).toBeNull();
    expect(el().querySelector('[data-testid="home-carousel-loading"]')).toBeNull();
  }));

  it('keeps the cards already on screen when a later refresh fails', fakeAsync(() => {
    let calls = 0;
    setup({ reply: () => (++calls === 1 ? of(response([propertySlide('first')])) : throwError(() => new Error('down'))) });
    fixture.detectChanges();
    tick(0);
    fixture.componentRef.setInput('maxPrice', 5);
    fixture.detectChanges();
    tick(600);
    flush();
    fixture.detectChanges();
    expect(el().textContent).toContain('Listing first');
  }));

  describe('device location (consent first)', () => {
    it('never asks the browser for a position on its own when the permission is not granted', fakeAsync(() => {
      setup({ permission: 'prompt' });
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      expect(getPosition).not.toHaveBeenCalled();
      expect(lastQuery().latitude).toBeNull();
      expect(el().querySelector('[data-testid="home-near-me"]')).not.toBeNull();
    }));

    it('asks only when the visitor taps the button, then sends the rounded point, never the exact one', fakeAsync(() => {
      setup({ permission: 'prompt' });
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      (el().querySelector('[data-testid="home-near-me"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(getPosition).toHaveBeenCalledTimes(1);
      tick(600);
      flush();
      expect(lastQuery().latitude).toBe(33.51);
      expect(lastQuery().longitude).toBe(36.28);
    }));

    it('uses a position without asking only when the permission is already granted', fakeAsync(() => {
      setup({ permission: 'granted' });
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      tick(600);
      flush();
      expect(getPosition).toHaveBeenCalledTimes(1);
      expect(lastQuery().latitude).toBe(33.51);
    }));

    it('a denied permission is remembered, nothing is asked, and the button is gone', fakeAsync(() => {
      setup({ permission: 'denied' });
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      expect(getPosition).not.toHaveBeenCalled();
      expect(localStorage.getItem(HOME_GEO_STORAGE_KEY)).toBe('denied');
      expect(el().querySelector('[data-testid="home-near-me"]')).toBeNull();
    }));

    it('a remembered refusal is respected on the next visit even if the permission API is missing', fakeAsync(() => {
      setup({ permission: 'missing', storedDenied: true });
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      expect(getPosition).not.toHaveBeenCalled();
      expect(el().querySelector('[data-testid="home-near-me"]')).toBeNull();
    }));

    it('a refusal at the prompt is stored so the page never asks again', fakeAsync(() => {
      setup({ permission: 'prompt' });
      getPosition.and.callFake((_ok: PositionCallback, fail: PositionErrorCallback) => fail({ code: 1 } as GeolocationPositionError));
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      (el().querySelector('[data-testid="home-near-me"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(localStorage.getItem(HOME_GEO_STORAGE_KEY)).toBe('denied');
      expect(el().querySelector('[data-testid="home-near-me"]')).toBeNull();
      expect(el().querySelector('[role="status"]')).not.toBeNull();
    }));

    it('does not send the position when a stronger signal (a current search) decides the area', fakeAsync(() => {
      setup({ permission: 'granted' });
      fixture.componentRef.setInput('governorateId', 4);
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      tick(600);
      flush();
      expect(lastQuery().governorateId).toBe(4);
      expect(lastQuery().latitude).toBeNull();
      expect(lastQuery().longitude).toBeNull();
    }));

    it('does not send the position when the last searched area is known either', fakeAsync(() => {
      setup({ permission: 'granted', recent: [2] });
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      tick(600);
      flush();
      expect(lastQuery().latitude).toBeNull();
      expect(lastQuery().lastGovernorateId).toBe(2);
    }));
  });

  describe('counting', () => {
    function showCard(visible: boolean) {
      FakeObserver.last!.show(visible);
    }

    it('counts a campaign impression once, only while it is on screen', fakeAsync(() => {
      setup({ reply: () => of(response([promoSlide('c1'), propertySlide('p1')])) });
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      flush();
      expect(api.track).not.toHaveBeenCalled();
      showCard(true);
      expect(api.track).toHaveBeenCalledOnceWith('impression', 'c1', jasmine.objectContaining({ language: 'ar' }));
      showCard(false);
      showCard(true);
      expect(api.track).toHaveBeenCalledTimes(1);
    }));

    it('does not count a listing card', fakeAsync(() => {
      setup({ reply: () => of(response([propertySlide('p1')])) });
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      showCard(true);
      expect(api.track).not.toHaveBeenCalled();
    }));

    it('counts a click on a campaign and survives a failing counter', fakeAsync(() => {
      setup({ reply: () => of(response([promoSlide('c1')])) });
      api.track.and.returnValue(throwError(() => new Error('429')));
      fixture.detectChanges();
      tick(0);
      flush();
      fixture.detectChanges();
      expect(() => fixture.componentInstance.onActivated(promoSlide('c1'))).not.toThrow();
      expect(api.track).toHaveBeenCalledWith('click', 'c1', jasmine.objectContaining({ device: jasmine.any(String) }));
    }));
  });
});
