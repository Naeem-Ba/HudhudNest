import { ListingTitleTranslationService } from '../../core/api/listing-title-translation.service';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateLoader } from '@ngx-translate/core';
import { of } from 'rxjs';

import { HomeSlide } from '../../core/models/home-cards.model';
import { HomeCarouselComponent } from './home-carousel.component';

const LABELS = {
  HOME: { cards: {
    REGION: 'Featured', PREV: 'Previous', NEXT: 'Next', PAUSE: 'Pause', PLAY: 'Play', GO_TO: 'Card {{n}} of {{total}}',
    POSITION: '{{n}} of {{total}}', LOADING: 'Loading', FEATURED: 'Featured', VIEW_LISTING: 'View', ROOMS: '{{n}} rooms', AREA: '{{n}} m²',
    TYPE: { ForRent: 'Rent', ForSale: 'Sale' }, REASON: { campaign: 'Campaign' }
  } }
};

function promo(id: string, title = `Title ${id}`): HomeSlide {
  return {
    kind: 'promo', id, reason: 'campaign', property: null,
    promo: { id, badge: 'Offer', imageUrl: null, title, description: 'd', ctaLabel: null, linkUrl: null, linkIsExternal: false, language: 'ar' }
  };
}

function mockMotion(reduce: boolean): void {
  spyOn(window, 'matchMedia').and.callFake(((q: string) => ({
    matches: q.includes('reduce') ? reduce : false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined
  })) as unknown as typeof window.matchMedia);
}

describe('HomeCarouselComponent', () => {
  let fixture: ComponentFixture<HomeCarouselComponent>;
  // Destroying the fixture clears the rotation timer, so no timer is left in the fake clock when a test ends.
  const fa = (body: () => void) => fakeAsync(() => { body(); fixture.destroy(); });
  let shown: string[];

  function create(slides: HomeSlide[], inputs: Record<string, unknown> = {}): HTMLElement {
    TestBed.configureTestingModule({
      imports: [HomeCarouselComponent],
      providers: [
        provideRouter([]),
        { provide: ListingTitleTranslationService, useValue: { display: (_k: string, _id: string, title: string) => title } },
        { provide: TranslateLoader, useValue: { getTranslation: () => of(LABELS) } },
      ]
    });
    fixture = TestBed.createComponent(HomeCarouselComponent);
    shown = [];
    fixture.componentInstance.slideShown.subscribe(s => shown.push(s.id));
    fixture.componentRef.setInput('slides', slides);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const component = () => fixture.componentInstance;
  const title = () => (fixture.nativeElement as HTMLElement).querySelector('.hs-card__title, [data-testid="home-slide"]')?.textContent ?? '';
  const click = (testId: string) => ((fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${testId}"]`) as HTMLElement).click();

  beforeEach(() => mockMotion(false));

  afterEach(() => fixture?.destroy());

  it('renders a labelled carousel region with the card as "n of total"', fa(() => {
    const el = create([promo('a'), promo('b'), promo('c')]);
    flushMicrotasks();
    fixture.detectChanges();
    const region = el.querySelector('[role="region"]')!;
    expect(region.getAttribute('aria-roledescription')).toBe('carousel');
    expect(region.getAttribute('aria-label')).toBe('Featured');
    expect(el.querySelector('[aria-roledescription="slide"]')!.getAttribute('aria-label')).toBe('1 of 3');
    expect(el.querySelectorAll('[data-testid="carousel-dot"]').length).toBe(3);
  }));

  it('shows no controls for a single card and keeps the card', fa(() => {
    const el = create([promo('only')]);
    flushMicrotasks();
    expect(el.querySelector('[data-testid="carousel-next"]')).toBeNull();
    expect(el.querySelector('[data-testid="carousel-dot"]')).toBeNull();
    expect(title()).toContain('Title only');
  }));

  it('shows the loading skeleton while nothing is there yet', () => {
    const el = create([], { loading: true });
    expect(el.querySelector('[data-testid="home-carousel-loading"]')).not.toBeNull();
  });

  it('moves with next/previous/dots and wraps around', fa(() => {
    create([promo('a'), promo('b'), promo('c')], { autoplay: false });
    flushMicrotasks();
    click('carousel-next');
    expect(component().index()).toBe(1);
    click('carousel-prev');
    click('carousel-prev');
    expect(component().index()).toBe(2);
    component().goTo(1);
    expect(component().index()).toBe(1);
    component().goTo(9);
    expect(component().index()).toBe(1);
  }));

  it('rotates by itself every rotationSeconds and restarts the clock after a manual move', fa(() => {
    create([promo('a'), promo('b'), promo('c')], { rotationSeconds: 5 });
    flushMicrotasks();
    tick(4900);
    expect(component().index()).toBe(0);
    tick(200);
    fixture.detectChanges();
    expect(component().index()).toBe(1);

    tick(3000);
    click('carousel-next');
    fixture.detectChanges();
    tick(4900);
    expect(component().index()).toBe(2);
    tick(200);
    fixture.detectChanges();
    expect(component().index()).toBe(0);
    fixture.destroy();
  }));

  it('clamps a silly rotation time to 4–30 seconds', fa(() => {
    create([promo('a'), promo('b')], { rotationSeconds: 1 });
    flushMicrotasks();
    tick(3900);
    expect(component().index()).toBe(0);
    tick(200);
    fixture.detectChanges();
    expect(component().index()).toBe(1);
    fixture.destroy();
  }));

  it('does not rotate while the pointer is over it, and resumes after it leaves', fa(() => {
    const el = create([promo('a'), promo('b')], { rotationSeconds: 5 });
    flushMicrotasks();
    el.dispatchEvent(new Event('mouseenter'));
    fixture.detectChanges();
    tick(20000);
    expect(component().index()).toBe(0);
    el.dispatchEvent(new Event('mouseleave'));
    fixture.detectChanges();
    tick(5100);
    fixture.detectChanges();
    expect(component().index()).toBe(1);
    fixture.destroy();
  }));

  it('does not rotate while anything inside has focus', fa(() => {
    const el = create([promo('a'), promo('b')], { rotationSeconds: 5 });
    flushMicrotasks();
    el.dispatchEvent(new Event('focusin'));
    fixture.detectChanges();
    tick(20000);
    expect(component().index()).toBe(0);
    el.dispatchEvent(new FocusEvent('focusout', { relatedTarget: null }));
    fixture.detectChanges();
    expect(component().focusInside()).toBeFalse();
    fixture.destroy();
  }));

  it('does not rotate while a finger is on it', fa(() => {
    const el = create([promo('a'), promo('b')], { rotationSeconds: 5 });
    flushMicrotasks();
    el.dispatchEvent(new Event('touchstart'));
    fixture.detectChanges();
    tick(20000);
    expect(component().index()).toBe(0);
    expect(component().running()).toBeFalse();
    fixture.destroy();
  }));

  it('the pause button stops and restarts the rotation and says what it does', fa(() => {
    const el = create([promo('a'), promo('b')], { rotationSeconds: 5 });
    flushMicrotasks();
    const pause = () => el.querySelector('[data-testid="carousel-pause"]') as HTMLButtonElement;
    expect(pause().getAttribute('aria-label')).toBe('Pause');
    pause().click();
    fixture.detectChanges();
    expect(pause().getAttribute('aria-label')).toBe('Play');
    expect(pause().getAttribute('aria-pressed')).toBe('true');
    tick(30000);
    expect(component().index()).toBe(0);
    pause().click();
    fixture.detectChanges();
    tick(5100);
    fixture.detectChanges();
    expect(component().index()).toBe(1);
    fixture.destroy();
  }));

  it('keeps the live region quiet while rotating by itself and polite when it is still', fa(() => {
    const el = create([promo('a'), promo('b')]);
    flushMicrotasks();
    const group = () => el.querySelector('[aria-roledescription="slide"]')!;
    expect(group().getAttribute('aria-live')).toBe('off');
    click('carousel-pause');
    fixture.detectChanges();
    expect(group().getAttribute('aria-live')).toBe('polite');
    fixture.destroy();
  }));

  it('never rotates by itself under prefers-reduced-motion, and offers no pause button, but can still be moved by hand', fa(() => {
    (window.matchMedia as jasmine.Spy).and.callFake(((q: string) => ({
      matches: q.includes('reduce'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined
    })) as unknown as typeof window.matchMedia);
    const el = create([promo('a'), promo('b')], { rotationSeconds: 5 });
    flushMicrotasks();
    fixture.detectChanges();
    tick(60000);
    expect(component().index()).toBe(0);
    expect(el.querySelector('[data-testid="carousel-pause"]')).toBeNull();
    click('carousel-next');
    expect(component().index()).toBe(1);
  }));

  it('is not automatic at all when autoplay is off (dashboard preview)', fa(() => {
    create([promo('a'), promo('b')], { autoplay: false, rotationSeconds: 5 });
    flushMicrotasks();
    tick(60000);
    expect(component().index()).toBe(0);
  }));

  describe('keyboard', () => {
    const key = (k: string) => {
      const ev = new KeyboardEvent('keydown', { key: k, cancelable: true });
      ((fixture.nativeElement as HTMLElement).querySelector('[role="region"]') as HTMLElement).dispatchEvent(ev);
      return ev;
    };

    it('follows the reading direction: in Arabic (RTL) the left arrow goes forward', fa(() => {
      create([promo('a'), promo('b'), promo('c')], { language: 'ar', autoplay: false });
      flushMicrotasks();
      key('ArrowLeft');
      expect(component().index()).toBe(1);
      key('ArrowRight');
      expect(component().index()).toBe(0);
    }));

    it('in English (LTR) the right arrow goes forward; Home/End jump; other keys are left alone', fa(() => {
      create([promo('a'), promo('b'), promo('c')], { language: 'en', autoplay: false });
      flushMicrotasks();
      key('ArrowRight');
      expect(component().index()).toBe(1);
      key('End');
      expect(component().index()).toBe(2);
      key('Home');
      expect(component().index()).toBe(0);
      expect(key('Tab').defaultPrevented).toBeFalse();
      expect(key('ArrowRight').defaultPrevented).toBeTrue();
    }));
  });

  describe('swipe', () => {
    const touch = (type: string, x: number) =>
      ((fixture.nativeElement as HTMLElement)).dispatchEvent(new TouchEvent(type, { changedTouches: [new Touch({ identifier: 1, target: fixture.nativeElement, clientX: x })] }));

    it('LTR: dragging left shows the next card, dragging right the previous', fa(() => {
      create([promo('a'), promo('b'), promo('c')], { language: 'en', autoplay: false });
      flushMicrotasks();
      touch('touchstart', 200); touch('touchend', 100);
      expect(component().index()).toBe(1);
      touch('touchstart', 100); touch('touchend', 200);
      expect(component().index()).toBe(0);
    }));

    it('RTL mirrors it, and a tiny drag is ignored', fa(() => {
      create([promo('a'), promo('b'), promo('c')], { language: 'ar', autoplay: false });
      flushMicrotasks();
      touch('touchstart', 100); touch('touchend', 200);
      expect(component().index()).toBe(1);
      touch('touchstart', 100); touch('touchend', 120);
      expect(component().index()).toBe(1);
    }));
  });

  it('announces each card once as it comes on screen (for the impression counter)', fa(() => {
    create([promo('a'), promo('b')], { autoplay: false });
    flushMicrotasks();
    expect(shown).toEqual(['a']);
    click('carousel-next');
    fixture.detectChanges();
    expect(shown).toEqual(['a', 'b']);
    click('carousel-next');
    fixture.detectChanges();
    expect(shown).toEqual(['a', 'b', 'a']);
  }));

  it('falls back to the first card when a shorter list arrives', fa(() => {
    create([promo('a'), promo('b'), promo('c')], { autoplay: false });
    flushMicrotasks();
    component().goTo(2);
    fixture.componentRef.setInput('slides', [promo('x')]);
    fixture.detectChanges();
    flushMicrotasks();
    fixture.detectChanges();
    expect(component().index()).toBe(0);
    expect(title()).toContain('Title x');
  }));

  it('uses the direction of the language', () => {
    create([promo('a')], { language: 'ar', autoplay: false });
    expect((fixture.nativeElement as HTMLElement).getAttribute('dir')).toBe('rtl');
    fixture.componentRef.setInput('language', 'de');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).getAttribute('dir')).toBe('ltr');
  });
});
