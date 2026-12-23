import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateLoader, TranslateModule, TranslateService, TranslationObject } from '@ngx-translate/core';
import { BehaviorSubject, Observable, Subject } from 'rxjs';

import ar from '../../../../public/i18n/ar.json';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import tr from '../../../../public/i18n/tr.json';
import { VisitorIdService } from '../listing-views/visitor-id.service';
import { GeoCountryService } from '../services/geo-country.service';
import { LangCode, LanguageService } from '../services/language.service';
import { BottomOverlayInsetService } from '../ui/bottom-overlay-inset.service';
import { MEASUREMENT_BANNER_FALLBACK_TEXTS } from './measurement-consent-fallback-texts';
import { MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS, MeasurementConsentBannerComponent } from './measurement-consent-banner.component';
import { MEASUREMENT_CONSENT_STORAGE_KEY, MEASUREMENT_STORAGE_KEYS, MeasurementConsentService } from './measurement-consent.service';

const KEYS = ['TITLE', 'BANNER_TEXT', 'LEARN_MORE', 'ACCEPT', 'DECLINE'] as const;
const FILES: Record<string, { MEASUREMENT: Record<string, string> }> = { ar, en, de, tr };
const LANGS: readonly LangCode[] = ['ar', 'en', 'de', 'tr'];

/** A language file that answers when the test says so (or fails when the test says so). */
class ControlledLoader implements TranslateLoader {
  static pending: Record<string, Subject<TranslationObject>> = {};
  static requested: string[] = [];
  getTranslation(lang: string): Observable<TranslationObject> {
    ControlledLoader.requested.push(lang);
    const subject = new Subject<TranslationObject>();
    ControlledLoader.pending[lang] = subject;
    return subject.asObservable();
  }
  static answer(lang: string): void {
    const s = ControlledLoader.pending[lang];
    s.next(FILES[lang] as unknown as TranslationObject);
    s.complete();
  }
  static fail(lang: string): void {
    ControlledLoader.pending[lang].error(new Error('network'));
  }
}

describe('MeasurementConsentBannerComponent (B2: drawn once, with its texts)', () => {
  let country: Promise<string | null>;

  beforeEach(() => {
    localStorage.removeItem(MEASUREMENT_CONSENT_STORAGE_KEY);
    ControlledLoader.pending = {};
    ControlledLoader.requested = [];
    country = Promise.resolve('DE');
  });
  afterEach(() => {
    localStorage.removeItem(MEASUREMENT_CONSENT_STORAGE_KEY);
    document.documentElement.style.removeProperty(BottomOverlayInsetService.CssVariable);
  });

  function setup(
    lang: LangCode = 'en',
    opts: { arabicFirst?: boolean } = {}
  ): { fixture: ComponentFixture<MeasurementConsentBannerComponent>; translate: TranslateService; language: BehaviorSubject<LangCode> } {
    // The interface language, as LanguageService publishes it: it changes at once, before the file of the new language is loaded.
    const language = new BehaviorSubject<LangCode>(lang);
    TestBed.configureTestingModule({
      imports: [MeasurementConsentBannerComponent, TranslateModule.forRoot({ loader: { provide: TranslateLoader, useClass: ControlledLoader } })],
      providers: [
        provideRouter([]),
        { provide: GeoCountryService, useValue: { fetchCountryCode: () => country } },
        { provide: LanguageService, useValue: { currentLang$: language.asObservable(), getCurrent: () => language.value } }
      ]
    });
    const translate = TestBed.inject(TranslateService);
    // Same order as the app: the languages are requested first, the banner is created later.
    translate.setFallbackLang('ar');
    translate.use(lang);
    // As in the running app, where the banner is created late (after the page is idle): the Arabic file, which every
    // visit loads as the fallback language, is often already there while the file of the page language is not.
    if (opts.arabicFirst) ControlledLoader.answer('ar');
    const fixture = TestBed.createComponent(MeasurementConsentBannerComponent);
    return { fixture, translate, language };
  }

  /** Country answered (consent required) and the timeout elapsed with no texts. */
  const stall = (f: ComponentFixture<unknown>) => {
    f.detectChanges();
    tick();
    f.detectChanges();
    tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS);
    f.detectChanges();
  };
  const sections = (f: ComponentFixture<unknown>) => (f.nativeElement as HTMLElement).querySelectorAll('section.m-consent');
  const section = (f: ComponentFixture<unknown>) => (f.nativeElement as HTMLElement).querySelector('section.m-consent') as HTMLElement | null;
  const settle = async (f: ComponentFixture<unknown>) => {
    await f.whenStable();
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
  };
  /** Every visible piece of text of the banner is filled in: it must never be drawn as an empty card. */
  const expectComplete = (el: HTMLElement) => {
    for (const sel of ['.m-consent__title', '.m-consent__text a', '.m-consent__btn']) {
      for (const node of Array.from(el.querySelectorAll(sel))) expect((node.textContent ?? '').trim().length).withContext(sel).toBeGreaterThan(0);
    }
    expect((el.querySelector('.m-consent__text')?.textContent ?? '').trim().length).toBeGreaterThan(20);
  };

  it('normal load: nothing is drawn until the texts arrive, then the full banner appears once', fakeAsync(() => {
    const { fixture } = setup('en');
    fixture.detectChanges();
    tick(); // the country answers: consent is required, but the texts are still on the way
    fixture.detectChanges();
    expect(fixture.componentInstance.textsState()).toBe('waiting');
    expect(section(fixture)).toBeNull();
    expect(TestBed.inject(BottomOverlayInsetService).inset).toBe(0);

    ControlledLoader.answer('ar');
    ControlledLoader.answer('en');
    tick();
    fixture.detectChanges();
    expect(sections(fixture).length).toBe(1);
    const el = section(fixture)!;
    expect(el.textContent).toContain(en.MEASUREMENT.TITLE);
    expect(el.getAttribute('lang')).toBeNull();
    expectComplete(el);
    expect(TestBed.inject(BottomOverlayInsetService).inset).toBeGreaterThan(0);
    flush();
  }));

  it('the banner is never drawn with an empty piece of text at any step of a load', fakeAsync(() => {
    const { fixture } = setup('de');
    const seen: number[] = [];
    const check = () => {
      fixture.detectChanges();
      const el = section(fixture);
      if (el) {
        expectComplete(el);
        seen.push(sections(fixture).length);
      }
    };
    check();
    tick();
    check();
    ControlledLoader.answer('ar');
    tick();
    check();
    ControlledLoader.answer('de');
    tick();
    check();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(n => n === 1)).toBeTrue();
    flush();
  }));

  it('slow load: waits (no banner, no empty card) well past the old moment of growth and draws the real texts when they come', fakeAsync(() => {
    const { fixture } = setup('en', { arabicFirst: true });
    fixture.detectChanges();
    tick(5_000);
    fixture.detectChanges();
    expect(section(fixture)).toBeNull();
    tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS - 6_000); // 9 s in: still inside the wait
    fixture.detectChanges();
    expect(section(fixture)).toBeNull();
    ControlledLoader.answer('en');
    tick();
    fixture.detectChanges();
    expect(section(fixture)!.textContent).toContain(en.MEASUREMENT.TITLE);
    expect(fixture.componentInstance.textsState()).toBe('texts');
    // The timeout was cancelled by the arrival: nothing is left to fire (fakeAsync fails on leftover timers).
    flush();
  }));

  it('regression: the Arabic fallback file being loaded is not "texts ready" while the file of the page language is still missing', fakeAsync(() => {
    const { fixture } = setup('en', { arabicFirst: true });
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(TestBed.inject(TranslateService).instant('MEASUREMENT.TITLE')).toBe(ar.MEASUREMENT.TITLE); // the pipe would already print Arabic
    expect(fixture.componentInstance.textsState()).toBe('waiting');
    expect(section(fixture)).toBeNull(); // so the banner is not drawn from it: it would change when the English file arrives
    tick(4_000);
    ControlledLoader.answer('en');
    tick();
    fixture.detectChanges();
    expect(fixture.componentInstance.textsState()).toBe('texts');
    expect(section(fixture)!.textContent).toContain(en.MEASUREMENT.TITLE);
    expectComplete(section(fixture)!);
    flush();
  }));

  it('failed load of the page language: nothing is drawn from the Arabic fallback file, the complete wording in the interface language follows at the timeout', fakeAsync(() => {
    const { fixture } = setup('en', { arabicFirst: true });
    fixture.detectChanges();
    tick();
    fixture.detectChanges(); // the banner is due: its timeout starts
    ControlledLoader.fail('en');
    tick();
    fixture.detectChanges();
    expect(section(fixture)).toBeNull();
    tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS);
    fixture.detectChanges();
    expect(fixture.componentInstance.textsState()).toBe('fallback');
    const el = section(fixture)!;
    expect(sections(fixture).length).toBe(1);
    expect(el.getAttribute('lang')).toBe('en');
    expect(el.getAttribute('dir')).toBe('ltr');
    expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(en.MEASUREMENT.TITLE);
    expect(el.querySelector('.m-consent__text')!.textContent).toContain(en.MEASUREMENT.BANNER_TEXT);
    expect(el.querySelector('.m-consent__text a')!.textContent!.trim()).toBe(en.MEASUREMENT.LEARN_MORE);
    const buttons = Array.from(el.querySelectorAll('button')).map(b => b.textContent!.trim());
    expect(buttons).toEqual([en.MEASUREMENT.DECLINE, en.MEASUREMENT.ACCEPT]);
    expectComplete(el);
    flush();
  }));

  it('both the page language and the Arabic file fail: the complete built-in wording of the interface language at the timeout, never an empty card or raw keys', fakeAsync(() => {
    const { fixture } = setup('en');
    fixture.detectChanges();
    tick();
    fixture.detectChanges(); // the banner is due: its timeout starts
    ControlledLoader.fail('ar');
    ControlledLoader.fail('en');
    tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS - 1);
    fixture.detectChanges();
    expect(section(fixture)).toBeNull();
    tick(1);
    fixture.detectChanges();
    const el = section(fixture)!;
    expect(el.textContent).not.toContain('MEASUREMENT.');
    expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(en.MEASUREMENT.TITLE);
    expectComplete(el);
    flush();
  }));

  it('the Arabic file (the fallback language of the translate service) failing while the page-language file loads: drawn at once with the page language texts, no wait, no fallback', fakeAsync(() => {
    const { fixture } = setup('de');
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    ControlledLoader.fail('ar');
    ControlledLoader.answer('de');
    tick();
    fixture.detectChanges();
    expect(fixture.componentInstance.textsState()).toBe('texts');
    const el = section(fixture)!;
    expect(el.getAttribute('lang')).toBeNull();
    expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(de.MEASUREMENT.TITLE);
    expectComplete(el);
    flush(); // the timeout was cancelled by the arrival
  }));

  it('stalled load: nothing before the timeout, the complete Arabic wording exactly at the timeout', fakeAsync(() => {
    const { fixture } = setup('en');
    fixture.detectChanges();
    tick(); // the country answers: the banner is due and its timeout starts at the next change detection
    fixture.detectChanges();
    tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS - 1);
    fixture.detectChanges();
    expect(section(fixture)).toBeNull();
    tick(1);
    fixture.detectChanges();
    expect(fixture.componentInstance.textsState()).toBe('fallback');
    expectComplete(section(fixture)!);
    flush();
  }));

  it('the timeout counts from the moment the banner is due, not from page start (a slow country lookup does not eat it)', fakeAsync(() => {
    let resolveCountry!: (c: string | null) => void;
    country = new Promise(r => (resolveCountry = r));
    const { fixture } = setup('en');
    fixture.detectChanges();
    tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS + 5_000); // country still unknown: no prompt is due, so no timeout is running
    fixture.detectChanges();
    expect(section(fixture)).toBeNull();
    expect(fixture.componentInstance.textsState()).toBe('waiting');
    resolveCountry('DE');
    tick();
    fixture.detectChanges(); // due now: the timeout starts here
    tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS - 1);
    fixture.detectChanges();
    expect(section(fixture)).toBeNull();
    tick(1);
    fixture.detectChanges();
    expect(fixture.componentInstance.textsState()).toBe('fallback');
    flush();
  }));

  it('a language file arriving after the fallback was drawn changes nothing: same element, same text, still one banner', fakeAsync(() => {
    const { fixture } = setup('en');
    stall(fixture);
    const before = section(fixture)!;
    const textBefore = before.textContent;
    const heightRelevantHtml = before.innerHTML;

    ControlledLoader.answer('ar');
    ControlledLoader.answer('en');
    tick();
    fixture.detectChanges();
    expect(sections(fixture).length).toBe(1);
    expect(section(fixture)).toBe(before);
    expect(section(fixture)!.textContent).toBe(textBefore);
    expect(section(fixture)!.innerHTML).toBe(heightRelevantHtml);
    expect(fixture.componentInstance.textsState()).toBe('fallback');
    flush();
  }));

  it('a language switch after the first draw keeps the banner (never hidden, never empty) and swaps wording only when the new file is there', fakeAsync(() => {
    const { fixture, translate } = setup('en');
    fixture.detectChanges();
    tick();
    ControlledLoader.answer('ar');
    ControlledLoader.answer('en');
    tick();
    fixture.detectChanges();
    const el = section(fixture)!;
    expect(el.textContent).toContain(en.MEASUREMENT.TITLE);

    translate.use('de'); // file not here yet
    tick();
    fixture.detectChanges();
    expect(section(fixture)).toBe(el);
    expect(el.textContent).toContain(en.MEASUREMENT.TITLE); // old wording stays, no blank in between
    expectComplete(el);

    ControlledLoader.answer('de');
    tick();
    fixture.detectChanges();
    expect(section(fixture)).toBe(el);
    expect(sections(fixture).length).toBe(1);
    expect(el.textContent).toContain(de.MEASUREMENT.TITLE);
    expectComplete(el);

    // A failed switch leaves the last wording in place as well.
    translate.use('tr');
    tick();
    ControlledLoader.fail('tr');
    tick();
    fixture.detectChanges();
    expect(section(fixture)).toBe(el);
    expectComplete(el);
    flush();
  }));

  it('no timer and no banner where consent is not required, or after a choice was stored', fakeAsync(() => {
    country = Promise.resolve('SY');
    const { fixture } = setup('en');
    fixture.detectChanges();
    tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS * 2);
    fixture.detectChanges();
    expect(section(fixture)).toBeNull();
    ControlledLoader.answer('ar');
    ControlledLoader.answer('en');
    tick();
    fixture.detectChanges();
    expect(section(fixture)).toBeNull();
    flush();
  }));

  it('answering removes the banner and releases its space, in loaded and in fallback mode', fakeAsync(() => {
    for (const mode of ['texts', 'fallback'] as const) {
      TestBed.resetTestingModule();
      localStorage.removeItem(MEASUREMENT_CONSENT_STORAGE_KEY);
      ControlledLoader.pending = {};
      const { fixture } = setup('en');
      fixture.detectChanges();
      tick();
      if (mode === 'texts') {
        ControlledLoader.answer('ar');
        ControlledLoader.answer('en');
        tick();
      } else {
        fixture.detectChanges();
        tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS);
      }
      fixture.detectChanges();
      const buttons = (section(fixture) as HTMLElement).querySelectorAll('button');
      buttons[0].click(); // decline
      fixture.detectChanges();
      expect(section(fixture)).withContext(mode).toBeNull();
      expect(TestBed.inject(MeasurementConsentService).choice()).toBe('denied');
      expect(TestBed.inject(BottomOverlayInsetService).inset).toBe(0);
      flush();
    }
  }));

  describe('accessibility', () => {
    for (const mode of ['texts', 'fallback'] as const) {
      it(`${mode}: a labelled region with a heading, a link and two real buttons in reading order`, fakeAsync(() => {
        const { fixture } = setup('en');
        fixture.detectChanges();
        tick();
        if (mode === 'texts') {
          ControlledLoader.answer('ar');
          ControlledLoader.answer('en');
          tick();
        } else {
          fixture.detectChanges();
          tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS);
        }
        fixture.detectChanges();
        const el = section(fixture)!;
        const title = en.MEASUREMENT.TITLE;
        expect(el.getAttribute('role')).toBe('region');
        expect(el.getAttribute('aria-label')).toBe(title);
        expect(el.querySelector('h2')!.textContent!.trim()).toBe(title);
        const focusables = Array.from(el.querySelectorAll<HTMLElement>('a[href], button'));
        expect(focusables.map(n => n.tagName)).toEqual(['A', 'BUTTON', 'BUTTON']); // link, decline, accept: DOM order = focus order
        expect(focusables.every(n => !n.hasAttribute('tabindex') && !n.hasAttribute('aria-hidden'))).toBeTrue();
        const names = focusables.map(n => (n.textContent ?? '').trim());
        expect(names.every(n => n.length > 0)).toBeTrue();
        expect(new Set(names).size).toBe(names.length); // decline and accept are told apart by name
        for (const n of focusables) {
          n.focus();
          expect(document.activeElement).toBe(n);
        }
        expect(el.querySelector('a')!.getAttribute('href')).toBe('/privacy-policy');
        expect(el.hasAttribute('aria-hidden')).toBeFalse();
        flush();
      }));
    }

    it('decline is as reachable and as prominent as accept (same class, same size, same type)', fakeAsync(() => {
      const { fixture } = setup('en');
      fixture.detectChanges();
      tick();
      ControlledLoader.answer('ar');
      ControlledLoader.answer('en');
      tick();
      fixture.detectChanges();
      const [decline, accept] = Array.from(section(fixture)!.querySelectorAll('button'));
      expect(decline.className).toBe(accept.className);
      expect(decline.getAttribute('type')).toBe('button');
      expect(accept.getAttribute('type')).toBe('button');
      flush();
    }));
  });

  describe('the other two bottom bars share the same inset service and are not affected', () => {
    it('the bar that is not drawn yet reports nothing, so another bar (or none) decides the inset; once drawn both are counted by the largest', fakeAsync(() => {
      const { fixture } = setup('en');
      const inset = TestBed.inject(BottomOverlayInsetService);
      inset.report('ads-consent', 130);
      fixture.detectChanges();
      tick();
      expect(inset.inset).toBe(130); // measurement banner waiting: no empty-card height is reported
      ControlledLoader.answer('ar');
      ControlledLoader.answer('en');
      tick();
      fixture.detectChanges();
      const own = inset.inset;
      expect(own).toBeGreaterThanOrEqual(130);
      fixture.destroy();
      expect(inset.inset).toBe(130); // the other bar stays; ours cleared its own key only
      inset.clear('ads-consent');
      expect(inset.inset).toBe(0);
      flush();
    }));
  });

  describe('the text path never touches the consent state (waiting, loaded, failed, stalled, switched all leave it unset)', () => {
    const storedKeys = () => [MEASUREMENT_CONSENT_STORAGE_KEY, ...MEASUREMENT_STORAGE_KEYS].filter(k => localStorage.getItem(k) !== null);

    for (const path of ['waiting', 'texts', 'stalled', 'failed', 'switched'] as const) {
      it(`${path}: no choice is made or stored, nothing is persisted, grant/deny are not called`, fakeAsync(() => {
        MEASUREMENT_STORAGE_KEYS.forEach(k => localStorage.removeItem(k));
        const { fixture, language } = setup('en', { arabicFirst: true });
        const consent = TestBed.inject(MeasurementConsentService);
        const grant = spyOn(consent, 'grant').and.callThrough();
        const deny = spyOn(consent, 'deny').and.callThrough();
        fixture.detectChanges();
        tick();
        fixture.detectChanges();
        expect(consent.showPrompt()).toBeTrue(); // required (DE) and unanswered: this is what the banner asks about

        if (path === 'texts' || path === 'switched') {
          ControlledLoader.answer('en');
          tick();
        } else if (path === 'failed') {
          ControlledLoader.fail('en');
          tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS);
        } else if (path === 'stalled') {
          tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS);
        } else {
          tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS - 1_000); // still waiting: no banner at all
        }
        if (path === 'switched') language.next('de');
        fixture.detectChanges();

        expect(section(fixture) === null).toBe(path === 'waiting');
        // Not drawn is not "agreed", and drawn in any form is not "agreed" either.
        expect(consent.choice()).toBe('unset');
        expect(consent.canPersist()).toBeFalse();
        expect(consent.showPrompt()).toBeTrue();
        expect(storedKeys()).toEqual([]);
        expect(grant).not.toHaveBeenCalled();
        expect(deny).not.toHaveBeenCalled();
        // The visitor id exists for this page (documented design) but is not written to the device.
        expect(TestBed.inject(VisitorIdService).get().length).toBeGreaterThan(15);
        expect(localStorage.getItem('hn.visitorId')).toBeNull();
        flush();
      }));
    }

    it('a choice is stored only by a click on one of the two buttons, in fallback mode as well', fakeAsync(() => {
      const { fixture } = setup('en');
      stall(fixture);
      const consent = TestBed.inject(MeasurementConsentService);
      expect(consent.choice()).toBe('unset');
      (section(fixture)!.querySelectorAll('button')[1] as HTMLButtonElement).click(); // Allow
      fixture.detectChanges();
      expect(consent.choice()).toBe('granted');
      expect(consent.canPersist()).toBeTrue();
      expect(JSON.parse(localStorage.getItem(MEASUREMENT_CONSENT_STORAGE_KEY)!).choice).toBe('granted');
      expect(section(fixture)).toBeNull();
      flush();
    }));
  });

  describe('built-in wording in the interface language', () => {
    for (const lang of LANGS) {
      const dir = lang === 'ar' ? 'rtl' : 'ltr';

      it(`${lang}: a stalled load draws the complete ${lang} wording (lang="${lang}", dir="${dir}") at the timeout, never earlier`, fakeAsync(() => {
        const { fixture } = setup(lang);
        stall(fixture); // country answers, then the whole timeout passes with no file at all
        const el = section(fixture)!;
        expect(fixture.componentInstance.textsState()).toBe('fallback');
        expect(sections(fixture).length).toBe(1);
        expect(el.getAttribute('lang')).toBe(lang);
        expect(el.getAttribute('dir')).toBe(dir);
        const m = FILES[lang].MEASUREMENT;
        expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(m['TITLE']);
        expect(el.querySelector('.m-consent__text')!.textContent).toContain(m['BANNER_TEXT']);
        expect(el.querySelector('.m-consent__text a')!.textContent!.trim()).toBe(m['LEARN_MORE']);
        expect(Array.from(el.querySelectorAll('button')).map(b => b.textContent!.trim())).toEqual([m['DECLINE'], m['ACCEPT']]);
        expect(el.getAttribute('aria-label')).toBe(m['TITLE']);
        expectComplete(el);
        flush();
      }));

      it(`${lang}: nothing is drawn one millisecond before the timeout`, fakeAsync(() => {
        const { fixture } = setup(lang);
        fixture.detectChanges();
        tick();
        fixture.detectChanges();
        tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS - 1);
        fixture.detectChanges();
        expect(section(fixture)).toBeNull();
        tick(1);
        fixture.detectChanges();
        expect(section(fixture)).not.toBeNull();
        flush();
      }));

      it(`${lang}: a failed file of the page language gives the ${lang} wording, and the file arriving later changes nothing`, fakeAsync(() => {
        const { fixture } = setup(lang, { arabicFirst: lang !== 'ar' });
        fixture.detectChanges();
        tick();
        fixture.detectChanges();
        ControlledLoader.fail(lang);
        tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS);
        fixture.detectChanges();
        const el = section(fixture)!;
        expect(el.getAttribute('lang')).toBe(lang);
        expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(FILES[lang].MEASUREMENT['TITLE']);
        const html = el.innerHTML;

        // The file turns up late (here: handed to the translate service directly): the card must not change.
        TestBed.inject(TranslateService).setTranslation(lang, FILES[lang] as unknown as TranslationObject);
        tick();
        fixture.detectChanges();
        expect(section(fixture)).toBe(el);
        expect(el.innerHTML).toBe(html);
        expect(sections(fixture).length).toBe(1);
        flush();
      }));
    }

    it('a language file arriving after the fallback was drawn changes neither the text nor the height-relevant markup (per language, real arrival)', fakeAsync(() => {
      for (const lang of ['en', 'de', 'tr'] as const) {
        TestBed.resetTestingModule();
        ControlledLoader.pending = {};
        const { fixture } = setup(lang);
        stall(fixture);
        const el = section(fixture)!;
        const html = el.innerHTML;
        const oldHeightRelevant = el.getAttribute('lang') + el.getAttribute('dir');
        ControlledLoader.answer('ar');
        ControlledLoader.answer(lang);
        tick();
        fixture.detectChanges();
        expect(section(fixture)).withContext(lang).toBe(el);
        expect(el.innerHTML).withContext(lang).toBe(html);
        expect(el.getAttribute('lang') + el.getAttribute('dir')).withContext(lang).toBe(oldHeightRelevant);
        flush();
      }
    }));

    it('the visitor switching the language after the fallback is drawn gets the wording of the new language at once, from code, without waiting for its file', fakeAsync(() => {
      const { fixture, language } = setup('en');
      stall(fixture);
      const el = section(fixture)!;
      expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(en.MEASUREMENT.TITLE);

      language.next('de'); // LanguageService.use('de'): published at once; the German file is not requested here at all
      fixture.detectChanges();
      expect(section(fixture)).toBe(el); // same card, not hidden, not re-created
      expect(sections(fixture).length).toBe(1);
      expect(el.getAttribute('lang')).toBe('de');
      expect(el.getAttribute('dir')).toBe('ltr');
      expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(de.MEASUREMENT.TITLE);
      expectComplete(el);
      expect(fixture.componentInstance.textsState()).toBe('fallback'); // still the built-in wording, not "texts"

      language.next('ar');
      fixture.detectChanges();
      expect(section(fixture)).toBe(el);
      expect(el.getAttribute('lang')).toBe('ar');
      expect(el.getAttribute('dir')).toBe('rtl');
      expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(ar.MEASUREMENT.TITLE);

      language.next('tr');
      fixture.detectChanges();
      expect(el.getAttribute('lang')).toBe('tr');
      expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(tr.MEASUREMENT.TITLE);
      expectComplete(el);
      flush();
    }));

    it('a switch before the fallback is needed changes nothing about the state: the state is still decided once', fakeAsync(() => {
      const { fixture, language } = setup('en');
      fixture.detectChanges();
      tick();
      fixture.detectChanges();
      language.next('de'); // while still waiting: nothing is drawn because of it
      fixture.detectChanges();
      expect(section(fixture)).toBeNull();
      expect(fixture.componentInstance.textsState()).toBe('waiting');
      tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS);
      fixture.detectChanges();
      expect(section(fixture)!.getAttribute('lang')).toBe('de'); // the interface language at that moment
      flush();
    }));

    it('each entry equals the MEASUREMENT entries of its language file word for word, and all four have the five keys', () => {
      for (const lang of LANGS) {
        for (const key of KEYS) {
          expect((FILES[lang].MEASUREMENT[key] ?? '').length).withContext(`${lang}.${key} exists`).toBeGreaterThan(0);
          expect(MEASUREMENT_BANNER_FALLBACK_TEXTS[lang][key]).withContext(`${lang}.${key}`).toBe(FILES[lang].MEASUREMENT[key]);
        }
      }
    });
  });
});
