// =============================================================
// src/app/features/home/home-smart-cards.component.ts
//
// The smart carousel of the home page. It asks the server for cards matched to what the visitor is looking for and shows
// them in the shared carousel. The server decides everything (which interest wins: current search, then saved search, then
// the last searched area, then the device location, then the default area; which listings; which campaigns). The page only
// sends what it knows and never blocks on it:
//
//   - the hero form's choices (debounced, so typing and picking do not fire a request per change),
//   - the last governorate searched on this device (RecentAreasService, never stored on the server),
//   - the device position ONLY after the visitor allowed it: the browser permission is read without prompting, a position is
//     requested only when the visitor taps "show listings near me", a refusal is remembered (hn.homeGeo) so the page never
//     asks again, and the point is rounded to about 1 km and sent only when nothing stronger decides the area,
//   - nothing precise is kept: the position lives in memory for the page only.
//
// While the first answer is on its way a placeholder of the card's height is kept (so a card that arrives does not push the
// page down), unless the last answer on this device was "no cards" (hn.homeCards.last): then nothing is reserved. When there
// is nothing to show, or the request fails, the card is simply absent: no stand-in "browse properties" card (the page already
// has its own "view all" link, and a second call to action for the same goal is what the home must not have). The hero then
// closes up on the search (see `cardsPresent`).
// A campaign card is counted as shown once per page view, only while it is on screen and the tab is visible, and as clicked
// when the visitor opens it; counting is best-effort and silent.
// =============================================================

import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, PLATFORM_ID, afterNextRender, computed, effect, inject, input, output, signal
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { TranslateModule } from '@ngx-translate/core';
import { catchError, distinctUntilChanged, map, of, switchMap, timer } from 'rxjs';

import { HomeCardsApiService } from '../../core/api/home-cards-api.service';
import { HomeCardsQuery, HomeCardsResponse, HomeSlide } from '../../core/models/home-cards.model';
import { LanguageService } from '../../core/services/language.service';
import { RecentAreasService } from '../../core/services/recent-areas.service';
import { safeGetItem, safeSetItem } from '../../core/services/safe-storage';
import { HomeCarouselComponent } from '../../shared/ui/home-carousel.component';

export const HOME_GEO_STORAGE_KEY = 'hn.homeGeo';
/** 'cards' | 'none': what the last answer held. Only a layout hint (reserve the card's height or not); no personal data. */
export const HOME_CARDS_LAST_STORAGE_KEY = 'hn.homeCards.last';
const DEFAULT_ROTATION_SECONDS = 7;
const REQUERY_DELAY_MS = 500;

/** About 1 km. The server rounds again; the page never sends a finer point. */
export function roundCoordinate(value: number): number {
  return Math.round(value * 100) / 100;
}

export function deviceKind(width: number): 'mobile' | 'tablet' | 'desktop' {
  return width <= 640 ? 'mobile' : width <= 980 ? 'tablet' : 'desktop';
}

/** The hero form's listing type as the API's enum value (ForRent = 1, ForSale = 2). */
export function listingTypeValue(value: string | null | undefined): number | null {
  return value === 'ForRent' ? 1 : value === 'ForSale' ? 2 : null;
}

@Component({
  selector: 'app-home-smart-cards',
  standalone: true,
  imports: [HomeCarouselComponent, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.hsc--bare]': '!cardArea()' },
  template: `
    @if (slides().length > 0 || reserving()) {
      <app-home-carousel
        [slides]="slides()"
        [language]="language()"
        [rotationSeconds]="rotationSeconds()"
        [loading]="loading()"
        (slideShown)="onShown($event)"
        (slideActivated)="onActivated($event)" />
    }

    @if (canOfferLocation()) {
      <button type="button" class="hsc__near" data-testid="home-near-me" [disabled]="locating()" (click)="useMyLocation()">
        {{ (locating() ? 'HOME.cards.NEAR_ME_BUSY' : 'HOME.cards.NEAR_ME') | translate }}
      </button>
    }
    @if (locationUnavailable()) {
      <p class="hsc__note" role="status">{{ 'HOME.cards.NEAR_ME_UNAVAILABLE' | translate }}</p>
    }
  `,
  styles: [`
    :host { display: block; width: 100%; margin-bottom: 1.5rem; }
    /* No card: the host keeps no height of its own (the optional "near me" chip carries its own margin). */
    :host(.hsc--bare) { margin-bottom: 0; }
    .hsc__near {
      display: block; margin: .6rem auto 0; padding: .3rem .9rem; border-radius: var(--r-pill);
      border: 1px solid var(--border); background: var(--surface); color: var(--text-secondary);
      font-size: .8rem; font-weight: 600; cursor: pointer;
    }
    .hsc__near:hover:not([disabled]) { background: var(--gray-100); color: var(--text-strong); }
    .hsc__near:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
    .hsc__note { margin: .5rem 0 0; text-align: center; font-size: .8rem; color: var(--text-muted); }
  `]
})
export class HomeSmartCardsComponent {
  // What the hero form currently holds (all optional: an untouched form sends nothing).
  readonly governorateId = input<number | null>(null);
  readonly propertyTypeId = input<number | null>(null);
  readonly listingType = input<string | null>('');
  readonly maxPrice = input<number | null>(null);

  private readonly api = inject(HomeCardsApiService);
  private readonly languageService = inject(LanguageService);
  private readonly recentAreas = inject(RecentAreasService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly language = toSignal(this.languageService.currentLang$, { initialValue: this.languageService.getCurrent() });
  private readonly recent = toSignal(this.recentAreas.areas$, { initialValue: this.recentAreas.list() });

  // The visitor's device position: memory only, rounded, set after they allowed it.
  private readonly point = signal<{ latitude: number; longitude: number } | null>(null);
  readonly locating = signal(false);
  readonly locationUnavailable = signal(false);
  private readonly geoSupported = signal(false);
  private readonly geoBlocked = signal(safeGetItem(HOME_GEO_STORAGE_KEY) === 'denied');

  private readonly response = signal<HomeCardsResponse | null>(null);
  readonly loading = signal(true);
  private readonly failed = signal(false);

  private readonly hasCurrentSearch = computed(() =>
    !!(this.governorateId() || this.propertyTypeId() || this.listingType() || this.maxPrice()));

  /** The area decided by something stronger than the device position (a search of this visit, or the last area searched). */
  private readonly hasAreaSignal = computed(() => this.hasCurrentSearch() || this.recent().length > 0);

  private readonly query = computed<HomeCardsQuery>(() => {
    const point = !this.hasAreaSignal() ? this.point() : null;
    return {
      language: this.language(),
      device: deviceKind(isPlatformBrowser(this.platformId) ? window.innerWidth : 1024),
      governorateId: this.governorateId(),
      propertyTypeId: this.propertyTypeId(),
      listingType: listingTypeValue(this.listingType()),
      maxPrice: this.maxPrice(),
      lastGovernorateId: this.recent()[0] ?? null,
      latitude: point?.latitude ?? null,
      longitude: point?.longitude ?? null
    };
  });

  readonly rotationSeconds = computed(() => this.response()?.rotationSeconds ?? DEFAULT_ROTATION_SECONDS);

  /** The server's cards. Empty (nothing matched, no campaign, or the request failed) means no card is drawn. */
  readonly slides = computed<readonly HomeSlide[]>(() => this.response()?.slides ?? []);

  /** The last answer on this device held no cards: do not reserve space for one while waiting. */
  private readonly expectCards = safeGetItem(HOME_CARDS_LAST_STORAGE_KEY) !== 'none';
  /** Waiting for the first answer and a card is likely: keep a placeholder of its height. */
  readonly reserving = computed(() => this.loading() && this.slides().length === 0 && this.expectCards);
  /** A card, or the placeholder for one, takes room on the page. */
  readonly cardArea = computed(() => this.slides().length > 0 || this.reserving());

  /** Tells the hero whether a card is on the page, so it can close up on the search when there is none. */
  readonly cardsPresent = output<boolean>();

  /** Offered only where it can matter and cannot nag: nothing stronger decided the area and the visitor never refused. */
  readonly canOfferLocation = computed(() =>
    this.geoSupported() && !this.geoBlocked() && !this.point() && !this.hasAreaSignal() && !this.loading()
    && ['None', 'DefaultArea'].includes(this.response()?.interestSource ?? 'None'));

  // ── impression tracking ───────────────────────────────────────────────────────
  private readonly counted = new Set<string>();
  private shownPromoId: string | null = null;
  private onScreen = false;

  constructor() {
    effect(() => {
      const present = this.cardArea();
      // Outputs are emitted outside the change-detection pass that is running (the parent has already been checked).
      queueMicrotask(() => this.cardsPresent.emit(present));
    });

    toObservable(this.query)
      .pipe(
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        // The first request goes at once; later ones wait for the visitor to stop changing the form.
        switchMap((q, i) =>
          timer(i === 0 ? 0 : REQUERY_DELAY_MS).pipe(
            switchMap(() => this.api.get(q).pipe(map(r => ({ ok: true as const, r })), catchError(() => of({ ok: false as const, r: null }))))
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(result => {
        this.loading.set(false);
        this.failed.set(!result.ok);
        // A failed refresh keeps what was already on screen; the first failure leaves no card.
        if (result.ok) {
          this.response.set(result.r);
          safeSetItem(HOME_CARDS_LAST_STORAGE_KEY, result.r.slides.length > 0 ? 'cards' : 'none');
        }
      });

    afterNextRender(() => {
      this.watchVisibility();
      void this.initGeolocation();
    });
  }

  onShown(slide: HomeSlide): void {
    this.shownPromoId = slide.kind === 'promo' ? slide.id : null;
    this.trackImpression();
  }

  onActivated(slide: HomeSlide): void {
    if (slide.kind !== 'promo') return;
    this.api.track('click', slide.id, this.eventContext()).pipe(catchError(() => of(null))).subscribe();
  }

  /** The visitor tapped "show listings near me": the one place that may trigger the browser's permission prompt. */
  useMyLocation(): void {
    this.locationUnavailable.set(false);
    this.locate();
  }

  private trackImpression(): void {
    const id = this.shownPromoId;
    if (!id || !this.onScreen || this.counted.has(id)) return;
    if (isPlatformBrowser(this.platformId) && document.hidden) return;
    this.counted.add(id);
    this.api.track('impression', id, this.eventContext()).pipe(catchError(() => of(null))).subscribe();
  }

  private eventContext() {
    const q = this.query();
    return { language: q.language, device: q.device, governorateId: q.governorateId ?? q.lastGovernorateId ?? null };
  }

  private watchVisibility(): void {
    if (typeof IntersectionObserver === 'undefined') {
      // No observer (very old browsers): the card is treated as on screen once the page is rendered.
      this.onScreen = true;
      this.trackImpression();
      return;
    }

    const observer = new IntersectionObserver(entries => {
      this.onScreen = entries.some(e => e.isIntersecting);
      this.trackImpression();
    }, { threshold: 0.5 });
    observer.observe(this.host.nativeElement);

    const onVisibility = () => this.trackImpression();
    document.addEventListener('visibilitychange', onVisibility);
    this.destroyRef.onDestroy(() => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    });
  }

  // ── device location (consent first) ───────────────────────────────────────────

  private async initGeolocation(): Promise<void> {
    if (!isPlatformBrowser(this.platformId) || !('geolocation' in navigator)) return;
    this.geoSupported.set(true);
    if (this.geoBlocked()) return;

    try {
      // Reading the permission never prompts. Only an already granted permission is used without the visitor asking.
      const status = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
      if (status?.state === 'denied') this.blockLocation();
      else if (status?.state === 'granted') this.locate();
    } catch {
      // Permissions API missing: the visitor can still tap the button.
    }
  }

  private locate(): void {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    this.locating.set(true);
    navigator.geolocation.getCurrentPosition(
      position => {
        this.locating.set(false);
        this.point.set({ latitude: roundCoordinate(position.coords.latitude), longitude: roundCoordinate(position.coords.longitude) });
      },
      error => {
        this.locating.set(false);
        this.locationUnavailable.set(true);
        // A refusal is final for this device: the page never asks again (the visitor can allow it in the browser's settings).
        if (error.code === 1) this.blockLocation();
      },
      { enableHighAccuracy: false, timeout: 8_000, maximumAge: 600_000 }
    );
  }

  private blockLocation(): void {
    this.geoBlocked.set(true);
    safeSetItem(HOME_GEO_STORAGE_KEY, 'denied');
  }
}
