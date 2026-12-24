import { Component } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateLoader, TranslateModule, TranslateService, TranslationObject } from '@ngx-translate/core';
import { BehaviorSubject, Observable, Subject, of } from 'rxjs';

import ar from '../../../../public/i18n/ar.json';
import en from '../../../../public/i18n/en.json';
import { ADS_DISABLED } from '../../../environments/environment.model';
import { ADS_ENVIRONMENT, ADS_PLATFORM } from '../ads/ads-config.service';
import { ADS_CONSENT_STORAGE_KEY, AdsConsentService } from '../ads/ads-consent.service';
import { AdsConsentBannerComponent } from '../ads/ads-consent-banner.component';
import { ConsentApiService } from '../api/consent-api.service';
import { AuthService } from '../auth/auth.service';
import { GeoCountryService } from '../services/geo-country.service';
import { LanguageService } from '../services/language.service';
import { BottomOverlayInsetService } from '../ui/bottom-overlay-inset.service';
import { MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS, MeasurementConsentBannerComponent } from './measurement-consent-banner.component';
import { MEASUREMENT_CONSENT_STORAGE_KEY, MeasurementConsentService } from './measurement-consent.service';
import { ReconsentPromptComponent } from './reconsent-prompt.component';

const FILES: Record<string, unknown> = { ar, en };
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

/** The three bars the app puts along the bottom edge, in the order app.component renders them. */
@Component({
  standalone: true,
  imports: [AdsConsentBannerComponent, MeasurementConsentBannerComponent, ReconsentPromptComponent],
  template: `<app-ads-consent-banner /><app-measurement-consent-banner /><app-reconsent-prompt />`
})
class BarsHostComponent {}

describe('the three bottom bars sharing one inset service (B2: the measurement banner waiting for its texts must not disturb the other two)', () => {
  let fixture: ComponentFixture<BarsHostComponent>;
  const ads = () => (fixture.nativeElement as HTMLElement).querySelector('section.ads-consent') as HTMLElement | null;
  const measurement = () => (fixture.nativeElement as HTMLElement).querySelector('section.m-consent') as HTMLElement | null;
  const reconsent = () => (fixture.nativeElement as HTMLElement).querySelector('[data-testid="reconsent-prompt"]') as HTMLElement | null;
  const inset = () => TestBed.inject(BottomOverlayInsetService);

  beforeEach(() => {
    pending = {};
    localStorage.removeItem(ADS_CONSENT_STORAGE_KEY);
    localStorage.removeItem(MEASUREMENT_CONSENT_STORAGE_KEY);
    TestBed.configureTestingModule({
      imports: [BarsHostComponent, TranslateModule.forRoot({ loader: { provide: TranslateLoader, useClass: ControlledLoader } })],
      providers: [
        provideRouter([]),
        { provide: ADS_ENVIRONMENT, useValue: { ...ADS_DISABLED, enabled: true, webEnabled: true } },
        { provide: ADS_PLATFORM, useValue: 'web' },
        { provide: LanguageService, useValue: { currentLang$: new BehaviorSubject('en').asObservable(), getCurrent: () => 'en' } },
        { provide: GeoCountryService, useValue: { fetchCountryCode: () => Promise.resolve('DE') } },
        { provide: AuthService, useValue: { currentUser$: of({ id: 'u1' }) } },
        { provide: ConsentApiService, useValue: { getMine: () => of([]), record: () => of(void 0) } }
      ]
    });
    const translate = TestBed.inject(TranslateService);
    translate.setFallbackLang('ar');
    translate.use('en');
    answer('ar'); // the fallback language arrives first, as it does in the app; the page language is still on its way
    fixture = TestBed.createComponent(BarsHostComponent);
  });
  afterEach(() => {
    localStorage.removeItem(ADS_CONSENT_STORAGE_KEY);
    localStorage.removeItem(MEASUREMENT_CONSENT_STORAGE_KEY);
    document.documentElement.style.removeProperty(BottomOverlayInsetService.CssVariable);
  });

  it('the ads banner and the re-consent prompt are untouched while the measurement banner waits, and keep the same elements when it appears', fakeAsync(() => {
    fixture.detectChanges();
    tick(2_000); // country known, the re-consent card's own 1.5 s wait is over
    fixture.detectChanges();
    expect(measurement()).toBeNull(); // waiting for the English file
    const adsBefore = ads();
    const reconsentBefore = reconsent();
    expect(adsBefore).not.toBeNull();
    expect(reconsentBefore).not.toBeNull();
    const insetWhileWaiting = inset().inset;
    expect(insetWhileWaiting).toBeGreaterThan(0); // the two drawn bars reserve their space; the waiting one reserves none

    answer('en');
    tick();
    fixture.detectChanges();
    expect(measurement()).not.toBeNull();
    expect(measurement()!.textContent).toContain(en.MEASUREMENT.TITLE);
    // Same elements (never re-created, never hidden). Their own wording changes from the Arabic fallback language to
    // English when the English file arrives: that is how these two bars already behave and B2-A does not change it.
    expect(ads()).toBe(adsBefore);
    expect(reconsent()).toBe(reconsentBefore);
    expect(ads()!.querySelectorAll('button').length).toBe(2);
    expect(reconsent()!.querySelectorAll('button').length).toBe(2);
    expect(inset().inset).toBeGreaterThanOrEqual(insetWhileWaiting); // largest of the bars, never a sum, never lower than before
    flush();
  }));

  it('the same holds when the measurement banner falls back to the built-in wording', fakeAsync(() => {
    fixture.detectChanges();
    tick(2_000);
    fixture.detectChanges();
    const adsBefore = ads();
    const reconsentBefore = reconsent();
    const adsHtml = adsBefore!.innerHTML;
    const reconsentHtml = reconsentBefore!.innerHTML;
    tick(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS);
    fixture.detectChanges();
    expect(measurement()!.getAttribute('lang')).toBe('en');
    // The measurement banner appearing changes nothing in the other two (no file arrived in between).
    expect(ads()).toBe(adsBefore);
    expect(reconsent()).toBe(reconsentBefore);
    expect(ads()!.innerHTML).toBe(adsHtml);
    expect(reconsent()!.innerHTML).toBe(reconsentHtml);
    const measurementHtml = measurement()!.innerHTML;
    answer('en'); // the file that was missing arrives late: the measurement banner stays as drawn
    tick();
    fixture.detectChanges();
    expect(ads()).toBe(adsBefore);
    expect(reconsent()).toBe(reconsentBefore);
    expect(measurement()!.getAttribute('lang')).toBe('en');
    expect(measurement()!.innerHTML).toBe(measurementHtml);
    flush();
  }));

  it('each bar is answered on its own: answering one neither hides nor answers the others, and the space follows', fakeAsync(() => {
    fixture.detectChanges();
    tick(2_000);
    answer('en');
    tick();
    fixture.detectChanges();
    expect(ads()).not.toBeNull();
    expect(measurement()).not.toBeNull();
    expect(reconsent()).not.toBeNull();

    (measurement()!.querySelectorAll('button')[0] as HTMLButtonElement).click(); // decline measurement
    fixture.detectChanges();
    expect(TestBed.inject(MeasurementConsentService).choice()).toBe('denied');
    expect(measurement()).toBeNull();
    expect(ads()).not.toBeNull();
    expect(reconsent()).not.toBeNull();
    expect(TestBed.inject(AdsConsentService).state()).not.toBe('denied'); // the other choice is still open

    (ads()!.querySelectorAll('button')[0] as HTMLButtonElement).click(); // decline ads
    fixture.detectChanges();
    expect(TestBed.inject(AdsConsentService).state()).toBe('denied');
    expect(TestBed.inject(MeasurementConsentService).choice()).toBe('denied');
    expect(ads()).toBeNull();
    expect(reconsent()).not.toBeNull();
    expect(inset().inset).toBeGreaterThan(0); // the re-consent card still reserves its space

    (reconsent()!.querySelectorAll('button')[0] as HTMLButtonElement).click(); // "later"
    fixture.detectChanges();
    expect(reconsent()).toBeNull();
    expect(inset().inset).toBe(0);
    flush();
  }));

  it('every bar keeps its own accessible name and buttons in each state', fakeAsync(() => {
    fixture.detectChanges();
    tick(2_000);
    answer('en');
    tick();
    fixture.detectChanges();
    for (const bar of [ads(), measurement(), reconsent()]) {
      expect(bar).not.toBeNull();
      expect(bar!.querySelectorAll('button').length).toBeGreaterThanOrEqual(2);
      expect(bar!.querySelector('h2')!.textContent!.trim().length).toBeGreaterThan(0);
    }
    flush();
  }));
});
