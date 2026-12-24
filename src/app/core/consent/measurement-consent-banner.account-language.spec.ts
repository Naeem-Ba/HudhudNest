import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateLoader, TranslateModule, TranslationObject } from '@ngx-translate/core';
import { BehaviorSubject, Observable, Subject, of, throwError } from 'rxjs';

import ar from '../../../../public/i18n/ar.json';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import tr from '../../../../public/i18n/tr.json';
import { BackendApiService } from '../api/backend-api.service';
import { ProfileService, UserProfile } from '../api/profile.service';
import { AuthService } from '../auth/auth.service';
import { GeoCountryService } from '../services/geo-country.service';
import { LanguageService } from '../services/language.service';
import { PreferencesService } from '../services/preferences.service';
import { MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS, MeasurementConsentBannerComponent } from './measurement-consent-banner.component';
import { MEASUREMENT_CONSENT_STORAGE_KEY } from './measurement-consent.service';

const FILES: Record<string, unknown> = { ar, en, de, tr };
let pending: Record<string, Subject<TranslationObject>> = {};

class ControlledLoader implements TranslateLoader {
  getTranslation(lang: string): Observable<TranslationObject> {
    pending[lang] = new Subject<TranslationObject>();
    return pending[lang].asObservable();
  }
}
const answer = (lang: string) => {
  pending[lang].next(FILES[lang] as TranslationObject);
  pending[lang].complete();
};

/**
 * The banner follows LanguageService.currentLang$. After sign-in the language is changed by PreferencesService
 * (the account's language, persistence 'account'), not by the navbar. These tests run that real path: real
 * LanguageService, real PreferencesService, real TranslateService, only the HTTP and auth edges are stubs.
 */
describe('MeasurementConsentBannerComponent and the account language path (B2)', () => {
  const KEYS = ['lang', 'lang_auto', 'currency', 'prefs:u1'];
  let api: jasmine.SpyObj<BackendApiService>;
  let profiles: BehaviorSubject<UserProfile | null>;
  let users: BehaviorSubject<{ id: string } | null>;
  let fixture: ComponentFixture<MeasurementConsentBannerComponent>;
  let preferences: PreferencesService;
  let languageService: LanguageService;

  const profile = (over: Partial<UserProfile> = {}): UserProfile => ({
    Id: 'u1',
    PreferredLanguage: 'de',
    PreferredCurrency: 'EUR',
    HasChosenLanguage: true,
    HasChosenCurrency: false,
    ...over
  });
  const sections = () => (fixture.nativeElement as HTMLElement).querySelectorAll('section.m-consent');
  const card = () => (fixture.nativeElement as HTMLElement).querySelector('section.m-consent') as HTMLElement | null;
  const expectCompleteCard = (el: HTMLElement) => {
    for (const sel of ['.m-consent__title', '.m-consent__text a', '.m-consent__btn']) {
      for (const node of Array.from(el.querySelectorAll(sel))) expect((node.textContent ?? '').trim().length).withContext(sel).toBeGreaterThan(0);
    }
    expect((el.querySelector('.m-consent__text')?.textContent ?? '').trim().length).toBeGreaterThan(20);
  };

  beforeEach(() => {
    KEYS.forEach(k => localStorage.removeItem(k));
    localStorage.removeItem(MEASUREMENT_CONSENT_STORAGE_KEY);
    pending = {};
    api = jasmine.createSpyObj<BackendApiService>('BackendApiService', ['put', 'post', 'get']);
    api.put.and.returnValue(of(void 0));
    profiles = new BehaviorSubject<UserProfile | null>(null);
    users = new BehaviorSubject<{ id: string } | null>(null);
    spyOnProperty(navigator, 'languages', 'get').and.returnValue(['en-US']);

    TestBed.configureTestingModule({
      imports: [MeasurementConsentBannerComponent, TranslateModule.forRoot({ loader: { provide: TranslateLoader, useClass: ControlledLoader } })],
      providers: [
        provideRouter([]),
        { provide: GeoCountryService, useValue: { fetchCountryCode: () => Promise.resolve('DE') } },
        { provide: BackendApiService, useValue: api },
        { provide: ProfileService, useValue: { profile$: profiles.asObservable(), refresh: () => of(profile()) } },
        { provide: AuthService, useValue: { currentUser$: users.asObservable() } }
      ]
    });
    languageService = TestBed.inject(LanguageService); // device language en-US: requests ar (fallback) and en
    preferences = TestBed.inject(PreferencesService);
    preferences.start();
    fixture = TestBed.createComponent(MeasurementConsentBannerComponent);
  });
  afterEach(() => {
    KEYS.forEach(k => localStorage.removeItem(k));
    localStorage.removeItem(MEASUREMENT_CONSENT_STORAGE_KEY);
    document.documentElement.removeAttribute('dir');
    document.documentElement.removeAttribute('lang');
    document.body.classList.remove('rtl', 'ltr');
  });

  /** English visitor, no files at all: the fallback is drawn after the timeout. */
  function showFallbackInEnglish(): HTMLElement {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS);
    fixture.detectChanges();
    const el = card()!;
    expect(el.getAttribute('lang')).toBe('en');
    expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(en.MEASUREMENT.TITLE);
    return el;
  }

  it('signing in to an account whose language differs: the same card follows the account language at once, one card, never empty', fakeAsync(() => {
    const el = showFallbackInEnglish();
    users.next({ id: 'u1' });
    profiles.next(profile({ PreferredLanguage: 'de' })); // reconcile -> languageService.use('de', 'account')
    fixture.detectChanges();
    expect(languageService.getCurrent()).toBe('de');
    expect(card()).toBe(el);
    expect(sections().length).toBe(1);
    expect(el.getAttribute('lang')).toBe('de');
    expect(el.getAttribute('dir')).toBe('ltr');
    expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(de.MEASUREMENT.TITLE);
    expectCompleteCard(el);
    flush();
  }));

  it('an account in Arabic: the card turns right-to-left with the Arabic text, still one card', fakeAsync(() => {
    const el = showFallbackInEnglish();
    users.next({ id: 'u1' });
    profiles.next(profile({ PreferredLanguage: 'ar' }));
    fixture.detectChanges();
    expect(card()).toBe(el);
    expect(el.getAttribute('lang')).toBe('ar');
    expect(el.getAttribute('dir')).toBe('rtl');
    expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(ar.MEASUREMENT.TITLE);
    expectCompleteCard(el);
    flush();
  }));

  it('an account that already has the interface language: nothing changes at all', fakeAsync(() => {
    const el = showFallbackInEnglish();
    const html = el.innerHTML;
    users.next({ id: 'u1' });
    profiles.next(profile({ PreferredLanguage: 'en' }));
    fixture.detectChanges();
    expect(card()).toBe(el);
    expect(el.innerHTML).toBe(html);
    expect(el.getAttribute('lang')).toBe('en');
    flush();
  }));

  it('changing the language in the account settings (PreferencesService.setLanguage): saved first, then the card follows; a failed save changes nothing', fakeAsync(() => {
    users.next({ id: 'u1' });
    profiles.next(profile({ PreferredLanguage: 'en' }));
    const el = showFallbackInEnglish();

    api.put.and.returnValue(throwError(() => new Error('offline')));
    preferences.setLanguage('tr').subscribe({ error: () => undefined });
    tick();
    fixture.detectChanges();
    expect(languageService.getCurrent()).toBe('en'); // not saved: the old value stays
    expect(card()).toBe(el);
    expect(el.getAttribute('lang')).toBe('en');
    expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(en.MEASUREMENT.TITLE);

    api.put.and.returnValue(of(void 0));
    preferences.setLanguage('tr').subscribe();
    tick();
    fixture.detectChanges();
    expect(languageService.getCurrent()).toBe('tr');
    expect(card()).toBe(el);
    expect(sections().length).toBe(1);
    expect(el.getAttribute('lang')).toBe('tr');
    expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(tr.MEASUREMENT.TITLE);
    expectCompleteCard(el);
    flush();
  }));

  it('signing out returns to the device language: the same card follows back, never empty', fakeAsync(() => {
    users.next({ id: 'u1' });
    profiles.next(profile({ PreferredLanguage: 'de' }));
    const el = (() => {
      fixture.detectChanges();
      tick();
      fixture.detectChanges();
      tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS);
      fixture.detectChanges();
      return card()!;
    })();
    expect(el.getAttribute('lang')).toBe('de');
    users.next(null); // restoreGuestLanguage(): device language en-US
    fixture.detectChanges();
    expect(languageService.getCurrent()).toBe('en');
    expect(card()).toBe(el);
    expect(sections().length).toBe(1);
    expect(el.getAttribute('lang')).toBe('en');
    expect(el.querySelector('.m-consent__title')!.textContent!.trim()).toBe(en.MEASUREMENT.TITLE);
    expectCompleteCard(el);
    flush();
  }));

  it('loaded-texts mode: the account language arrives through the pipe, old wording stays until its file is there, one card, never empty', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    answer('ar');
    answer('en');
    tick();
    fixture.detectChanges();
    const el = card()!;
    expect(el.textContent).toContain(en.MEASUREMENT.TITLE);

    users.next({ id: 'u1' });
    profiles.next(profile({ PreferredLanguage: 'de' })); // German file requested, not here yet
    tick();
    fixture.detectChanges();
    expect(card()).toBe(el);
    expect(el.textContent).toContain(en.MEASUREMENT.TITLE);
    expect(el.getAttribute('lang')).toBeNull(); // still the loaded-texts mode
    expectCompleteCard(el);

    answer('de');
    tick();
    fixture.detectChanges();
    expect(card()).toBe(el);
    expect(sections().length).toBe(1);
    expect(el.textContent).toContain(de.MEASUREMENT.TITLE);
    expectCompleteCard(el);
    flush();
  }));
});
