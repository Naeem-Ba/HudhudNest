import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslateModule, TranslateService, TranslateStore } from '@ngx-translate/core';
import { filter, map, merge, of, switchMap, take, timer } from 'rxjs';

import { BottomOverlayDirective } from '../ui/bottom-overlay.directive';
import { GeoCountryService } from '../services/geo-country.service';
import { LanguageService } from '../services/language.service';
import { MEASUREMENT_BANNER_FALLBACK_TEXTS } from './measurement-consent-fallback-texts';
import { MeasurementConsentService } from './measurement-consent.service';

/**
 * How long a banner that is due may wait for the texts of the page language before it falls back to the built-in
 * wording of that language. It covers a failed or stalled language file (the loader reports no failure, so the two
 * look the same from here). A slow file keeps being waited for: showing the banner late costs nothing (nothing is
 * stored before a choice) while showing it in another language than the page does. Lab runs (PR #421): the file
 * arrived 0 to 5.9 s after the banner was due between 1.6 Mbps and 200 kbps, so a 3 s value would already fire on a
 * plain slow 3G profile; 10 s fires only on a failed or very slow load. It is not a tuned number.
 */
export const MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS = 10_000;

/** waiting: not drawn yet; texts: drawn with the loaded texts; fallback: drawn with the built-in wording of the interface language. */
export type MeasurementBannerTextsState = 'waiting' | 'texts' | 'fallback';

/**
 * Asks, once and only where the law requires it (EU/EEA, UK, CH, TR or unknown country), whether the first-party
 * measurement values may be kept on this device. "Decline" is as prominent as "Allow" and declining blocks nothing:
 * the values then live in memory for this page only. The choice can be changed in Settings.
 */
@Component({
  selector: 'app-measurement-consent-banner',
  standalone: true,
  imports: [RouterLink, TranslateModule, BottomOverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (consent.showPrompt() && textsState() !== 'waiting') {
      <section
        class="m-consent"
        appBottomOverlay="measurement-consent"
        role="region"
        [attr.lang]="fallback() ? interfaceLang() : null"
        [attr.dir]="fallback() ? (interfaceLang() === 'ar' ? 'rtl' : 'ltr') : null"
        [attr.aria-label]="fallback() ? fallbackTexts().TITLE : ('MEASUREMENT.TITLE' | translate)"
        data-testid="measurement-consent"
      >
        <h2 class="m-consent__title">{{ fallback() ? fallbackTexts().TITLE : ('MEASUREMENT.TITLE' | translate) }}</h2>
        <p class="m-consent__text">
          {{ fallback() ? fallbackTexts().BANNER_TEXT : ('MEASUREMENT.BANNER_TEXT' | translate) }}
          <a routerLink="/privacy-policy">{{ fallback() ? fallbackTexts().LEARN_MORE : ('MEASUREMENT.LEARN_MORE' | translate) }}</a>
        </p>
        <div class="m-consent__actions">
          <button type="button" class="m-consent__btn" (click)="consent.deny()">{{ fallback() ? fallbackTexts().DECLINE : ('MEASUREMENT.DECLINE' | translate) }}</button>
          <button type="button" class="m-consent__btn" (click)="consent.grant()">{{ fallback() ? fallbackTexts().ACCEPT : ('MEASUREMENT.ACCEPT' | translate) }}</button>
        </div>
      </section>
    }
  `,
  styles: [
    // Above page content and sticky bars, below overlays, drawers and dialogs (--z-overlay and up): at 999 it covered
    // the Apply button of the mobile filter panel on a first visit (UI performance audit 2026-11-17, U-3).
    `
      .m-consent { position: fixed; inset-inline: 1rem; inset-block-end: calc(1rem + env(safe-area-inset-bottom, 0px)); z-index: calc(var(--z-overlay, 300) - 1); max-width: 34rem; margin-inline: auto; padding: 1rem 1.1rem; border-radius: 14px; background: var(--card-bg, #fff); color: var(--gray-900, #111827); border: 1px solid var(--gray-300, #d1d5db); box-shadow: var(--shadow-lg); }
      .m-consent__title { margin: 0 0 .35rem; font-size: 1rem; }
      .m-consent__text { margin: 0 0 .75rem; font-size: .88rem; line-height: 1.5; }
      .m-consent__text a { color: inherit; text-decoration: underline; }
      .m-consent__actions { display: flex; gap: .6rem; justify-content: flex-end; flex-wrap: wrap; }
      .m-consent__btn { min-height: 44px; padding: .5rem 1.1rem; border-radius: 10px; border: 1px solid var(--gray-400, #9ca3af); background: transparent; color: inherit; font: inherit; font-weight: 600; cursor: pointer; }
    `
  ]
})
export class MeasurementConsentBannerComponent implements OnInit {
  protected readonly consent = inject(MeasurementConsentService);
  private readonly geo = inject(GeoCountryService);
  private readonly translate = inject(TranslateService);
  private readonly translations = inject(TranslateStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly language = inject(LanguageService);
  /** The language of the interface, as the visitor (or their account) set it; it changes at once, before its file is loaded. */
  protected readonly interfaceLang = toSignal(this.language.currentLang$, { initialValue: this.language.getCurrent() });
  protected readonly fallbackTexts = computed(() => MEASUREMENT_BANNER_FALLBACK_TEXTS[this.interfaceLang()] ?? MEASUREMENT_BANNER_FALLBACK_TEXTS.ar);
  private readonly textsStateSignal = signal<MeasurementBannerTextsState>('waiting');
  /**
   * The banner is first drawn only once its texts exist, so it appears once, at its final height, instead of as an
   * empty card that grows when the language file arrives (that growth moved the whole page: layout shift, B2 audit).
   * The state is decided exactly once and never goes back: a later language switch re-translates the drawn banner
   * (the pipe keeps the old wording until the new one is loaded). In fallback mode the built-in wording follows the
   * interface language (a visitor's own switch changes it at once, from code, no file needed), but a late language
   * file does not swap it for the loaded one: that would be a second shift nobody asked for.
   */
  readonly textsState = this.textsStateSignal.asReadonly();
  protected readonly fallback = computed(() => this.textsStateSignal() === 'fallback');
  private readonly promptDue$ = toObservable(this.consent.showPrompt);

  ngOnInit(): void {
    // The country matters only while nothing was chosen; a stored choice decides on its own.
    if (this.consent.choice() !== 'unset') return;
    this.decideTextsState();
    void this.geo.fetchCountryCode().then(code => this.consent.setCountry(code));
  }
  /** The first of: the texts of the page language are loaded (texts), or the timeout after the banner is due (fallback, in the interface language). */
  private decideTextsState(): void {
    // "Loaded" means the file of the language in use, not just any text: while that file is still on the way the
    // pipe already answers with the Arabic fallback language, and a banner drawn from that would change (and shift
    // the page) when the real file arrives.
    const loaded = () => {
      const lang = this.translate.getCurrentLang();
      return !!lang && this.translations.hasTranslationFor(lang);
    };
    const loaded$ = merge(of(null), this.translate.onTranslationChange, this.translate.onLangChange).pipe(
      filter(loaded),
      map((): MeasurementBannerTextsState => 'texts')
    );
    const stalled$ = this.promptDue$.pipe(
      filter(Boolean),
      switchMap(() => timer(MEASUREMENT_BANNER_TEXTS_TIMEOUT_MS)),
      map((): MeasurementBannerTextsState => 'fallback')
    );
    // take(1) unsubscribes the loser, so the state is set once and a late arrival cannot change it.
    merge(loaded$, stalled$)
      .pipe(take(1), takeUntilDestroyed(this.destroyRef))
      .subscribe(state => this.textsStateSignal.set(state));
  }
}
