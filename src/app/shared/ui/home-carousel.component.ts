// =============================================================
// src/app/shared/ui/home-carousel.component.ts
//
// The rotating card area of the home page (and the marketing dashboard's preview, which uses this very component).
//
//  - Manual navigation: previous/next buttons, dots, keyboard (arrows follow the reading direction, Home/End) and swipe.
//  - Automatic rotation every `rotationSeconds` (configured by the server), which STOPS while the pointer is over it, while
//    anything inside has focus, while a finger is on it, when the visitor pressed pause, while the tab is hidden, and for good
//    when the system asks for reduced motion (the visitor can still move between cards by hand).
//  - Accessibility: a labelled "carousel" region, each card a labelled "slide" (n of total), controls with real names, the
//    live region is "off" while rotating by itself and "polite" otherwise, so a screen reader is not interrupted by a timer.
//  - Never reloads the page and never changes size when the card changes (the card height is fixed in its own stylesheet).
// =============================================================

import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, PLATFORM_ID, afterNextRender, computed, effect, inject,
  input, output, signal
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { switchMap } from 'rxjs';

import { HomeSlide } from '../../core/models/home-cards.model';
import { HomeCardLabelMap, HomeCardLabelsService, formatLabel } from './home-card-labels.service';
import { HomeSlideCardComponent } from './home-slide-card.component';

const SWIPE_THRESHOLD_PX = 40;

@Component({
  selector: 'app-home-carousel',
  standalone: true,
  imports: [HomeSlideCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.dir]': 'direction()',
    '(mouseenter)': 'hovering.set(true)',
    '(mouseleave)': 'hovering.set(false)',
    '(focusin)': 'focusInside.set(true)',
    '(focusout)': 'onFocusOut($event)',
    '(touchstart)': 'onTouchStart($event)',
    '(touchend)': 'onTouchEnd($event)',
    '(touchcancel)': 'touching.set(false)'
  },
  template: `
    <section class="hc" role="region" aria-roledescription="carousel" [attr.aria-label]="text('REGION')"
             tabindex="0" data-testid="home-carousel" (keydown)="onKeydown($event)">
      @if (loading() && slides().length === 0) {
        <div class="hc__skeleton" aria-busy="true" [attr.aria-label]="text('LOADING')" data-testid="home-carousel-loading"></div>
      } @else if (current(); as slide) {
        <div class="hc__viewport" role="group" aria-roledescription="slide" [attr.aria-label]="text('POSITION', { n: index() + 1, total: slides().length })"
             [attr.aria-live]="live()">
          @for (s of [slide]; track s.id) {
            <app-home-slide-card class="hc__slide" [slide]="s" [language]="language()" (activated)="slideActivated.emit($event)" />
          }
        </div>

        @if (slides().length > 1) {
          <div class="hc__controls">
            <button type="button" class="hc__btn hc__btn--prev" data-testid="carousel-prev" [attr.aria-label]="text('PREV')" (click)="previous()">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>

            <div class="hc__dots">
              @for (s of slides(); track s.id; let i = $index) {
                <button type="button" class="hc__dot" [class.hc__dot--active]="i === index()" data-testid="carousel-dot"
                        [attr.aria-label]="text('GO_TO', { n: i + 1, total: slides().length })"
                        [attr.aria-current]="i === index() ? 'true' : null" (click)="goTo(i)"></button>
              }
            </div>

            <button type="button" class="hc__btn hc__btn--next" data-testid="carousel-next" [attr.aria-label]="text('NEXT')" (click)="next()">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3l5 5-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>

            @if (canAutoplay()) {
              <button type="button" class="hc__btn hc__btn--pause" data-testid="carousel-pause" [attr.aria-pressed]="userPaused()"
                      [attr.aria-label]="userPaused() ? text('PLAY') : text('PAUSE')" (click)="toggleUserPause()">
                @if (userPaused()) {
                  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 2l9 5-9 5z" fill="currentColor"/></svg>
                } @else {
                  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 2h3v10H3zM8 2h3v10H8z" fill="currentColor"/></svg>
                }
              </button>
            }
          </div>
        }
      }
    </section>
  `,
  styleUrl: './home-carousel.component.scss'
})
export class HomeCarouselComponent {
  readonly slides = input<readonly HomeSlide[]>([]);
  readonly language = input<string>('ar');
  /** Seconds each card stays (the server decides; clamped to a sane range here as well). */
  readonly rotationSeconds = input<number>(7);
  /** Off in the dashboard preview, where one card is shown still. */
  readonly autoplay = input<boolean>(true);
  readonly loading = input<boolean>(false);

  /** The card that is now on screen (also fired for the first card), for the impression counter. */
  readonly slideShown = output<HomeSlide>();
  readonly slideActivated = output<HomeSlide>();

  private readonly platformId = inject(PLATFORM_ID);
  private readonly labelsService = inject(HomeCardLabelsService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly index = signal(0);
  readonly hovering = signal(false);
  readonly focusInside = signal(false);
  readonly touching = signal(false);
  readonly userPaused = signal(false);
  private readonly tabHidden = signal(false);
  private readonly reducedMotion = signal(false);

  readonly direction = computed(() => (this.language().startsWith('ar') ? 'rtl' : 'ltr'));
  readonly current = computed(() => this.slides()[this.index()] ?? null);
  readonly canAutoplay = computed(() => this.autoplay() && !this.reducedMotion() && this.slides().length > 1);

  /** True while nothing asks the carousel to hold still. */
  readonly running = computed(() =>
    this.canAutoplay() && !this.userPaused() && !this.hovering() && !this.focusInside() && !this.touching() && !this.tabHidden());

  readonly live = computed(() => (this.running() ? 'off' : 'polite'));

  private readonly labels = toSignal(
    toObservable(this.language).pipe(switchMap(lang => this.labelsService.labels(lang))),
    { initialValue: {} as HomeCardLabelMap }
  );

  private timer: ReturnType<typeof setTimeout> | null = null;
  private touchStartX = 0;
  private lastShownId: string | null = null;

  constructor() {
    // A new list (a new search, a new language) starts from its first card; a shorter list never leaves the index outside it.
    effect(() => {
      const list = this.slides();
      if (this.index() >= list.length) this.index.set(0);
    });

    // Tell the page which card is on screen (once per change), so it can count the impression of a campaign.
    effect(() => {
      const slide = this.current();
      if (slide && slide.id !== this.lastShownId) {
        this.lastShownId = slide.id;
        this.slideShown.emit(slide);
      } else if (!slide) {
        this.lastShownId = null;
      }
    });

    // The timer follows the state: it runs only while `running`, and restarts from zero after any change (a manual move,
    // leaving the card, resuming), so a card is never cut short by an old timer.
    effect(() => {
      this.index();
      const running = this.running();
      const seconds = Math.min(Math.max(this.rotationSeconds() || 7, 4), 30);
      this.clearTimer();
      if (running && isPlatformBrowser(this.platformId)) {
        this.timer = setTimeout(() => this.next(), seconds * 1000);
      }
    });

    afterNextRender(() => {
      const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
      if (motion) {
        this.reducedMotion.set(motion.matches);
        const onChange = (e: MediaQueryListEvent) => this.reducedMotion.set(e.matches);
        motion.addEventListener?.('change', onChange);
        this.destroyRef.onDestroy(() => motion.removeEventListener?.('change', onChange));
      }

      const onVisibility = () => this.tabHidden.set(document.hidden);
      document.addEventListener('visibilitychange', onVisibility);
      onVisibility();
      this.destroyRef.onDestroy(() => document.removeEventListener('visibilitychange', onVisibility));
    });

    this.destroyRef.onDestroy(() => this.clearTimer());
  }

  text(key: string, params?: Record<string, string | number>): string {
    return formatLabel(this.labels(), key, params);
  }

  next(): void { this.move(1); }
  previous(): void { this.move(-1); }

  goTo(i: number): void {
    const count = this.slides().length;
    if (count > 0 && i >= 0 && i < count) this.index.set(i);
  }

  toggleUserPause(): void { this.userPaused.update(v => !v); }

  onKeydown(event: KeyboardEvent): void {
    // Arrows follow the reading direction: in a right-to-left page the left arrow goes forward.
    const rtl = this.direction() === 'rtl';
    switch (event.key) {
      case 'ArrowRight': rtl ? this.previous() : this.next(); break;
      case 'ArrowLeft': rtl ? this.next() : this.previous(); break;
      case 'Home': this.goTo(0); break;
      case 'End': this.goTo(this.slides().length - 1); break;
      default: return;
    }
    event.preventDefault();
  }

  onFocusOut(event: FocusEvent): void {
    const to = event.relatedTarget as Node | null;
    if (!to || !this.host.nativeElement.contains(to)) this.focusInside.set(false);
  }

  onTouchStart(event: TouchEvent): void {
    this.touching.set(true);
    this.touchStartX = event.changedTouches?.[0]?.clientX ?? 0;
  }

  onTouchEnd(event: TouchEvent): void {
    this.touching.set(false);
    const delta = (event.changedTouches?.[0]?.clientX ?? 0) - this.touchStartX;
    if (Math.abs(delta) < SWIPE_THRESHOLD_PX) return;
    // Dragging the content towards the start edge reveals the next card in either direction.
    const towardsStart = this.direction() === 'rtl' ? delta > 0 : delta < 0;
    towardsStart ? this.next() : this.previous();
  }

  private move(step: number): void {
    const count = this.slides().length;
    if (count < 2) return;
    this.index.update(i => (i + step + count) % count);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
