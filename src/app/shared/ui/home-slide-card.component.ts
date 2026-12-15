// =============================================================
// src/app/shared/ui/home-slide-card.component.ts
//
// One card of the home carousel: a listing ("property") or a platform campaign ("promo"). Purely presentational: it gets the
// slide and the language and draws it; the carousel and the marketing dashboard's preview both use this very component, so
// what the team previews is what visitors get. The whole card is one link (a real <a>, so keyboard, middle-click and
// crawlers work); a promo without a link is not interactive. Colours come from the design tokens only (light and dark).
// =============================================================

import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink, UrlTree } from '@angular/router';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { of, switchMap } from 'rxjs';

import { HomePromoSlide, HomePropertySlide, HomeSlide } from '../../core/models/home-cards.model';
import { UrlService } from '../../core/services/url.service';
import { formatListingPrice } from '../utils/listing-price';
import { ImageFallbackDirective } from '../directives/image-fallback.directive';
import { ListingTitlePipe } from '../pipes/listing-title.pipe';
import { HomeCardLabelMap, HomeCardLabelsService, formatLabel } from './home-card-labels.service';

@Component({
  selector: 'app-home-slide-card',
  standalone: true,
  imports: [RouterLink, NgTemplateOutlet, ImageFallbackDirective, ListingTitlePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.dir]': 'direction()', '[attr.lang]': 'language()' },
  template: `
    @if (slide(); as s) {
      @if (s.kind === 'property' && s.property; as p) {
        <a class="hs-card hs-card--property" data-testid="home-slide" data-kind="property"
           [routerLink]="['/properties', p.id]" [attr.aria-label]="p.title | listingTitle: 'property' : p.id" (click)="activated.emit(s)">
          <span class="hs-card__media">
            <img [src]="propertyImage(p)" [alt]="''" loading="eager" decoding="async" appImageFallback="/images/no-image.svg" />
          </span>
          <span class="hs-card__body">
            <span class="hs-card__badges">
              <span class="hs-badge" [class.hs-badge--rent]="p.listingType === 'ForRent'" [class.hs-badge--sale]="p.listingType === 'ForSale'">{{ text('TYPE.' + p.listingType) }}</span>
              @if (p.isFeatured) { <span class="hs-badge hs-badge--featured">{{ text('FEATURED') }}</span> }
            </span>
            <span class="hs-card__reason">{{ text('REASON.' + s.reason) }}</span>
            <!-- The same translated title as every other listing list (home, search): stored translation at once, else the
                 original while one batched request asks the API; the original stays one tap away in the lists' bar. -->
            <strong class="hs-card__title">{{ p.title | listingTitle: 'property' : p.id }}</strong>
            <span class="hs-card__meta">
              @if (p.rooms) { <span>{{ text('ROOMS', { n: p.rooms }) }}</span> }
              @if (p.area) { <span>{{ text('AREA', { n: p.area }) }}</span> }
            </span>
            <span class="hs-card__foot">
              <span class="hs-card__price">{{ price(p) }}</span>
              <span class="hs-card__cta">{{ text('VIEW_LISTING') }}</span>
            </span>
          </span>
        </a>
      } @else if (s.promo; as promo) {
        @if (promo.linkUrl; as link) {
          @if (promo.linkIsExternal) {
            <a class="hs-card hs-card--promo" data-testid="home-slide" data-kind="promo" [attr.href]="link" target="_blank"
               rel="noopener noreferrer" (click)="activated.emit(s)">
              <ng-container [ngTemplateOutlet]="promoInner" [ngTemplateOutletContext]="{ $implicit: promo }" />
            </a>
          } @else {
            <a class="hs-card hs-card--promo" data-testid="home-slide" data-kind="promo" [routerLink]="internalTree()" (click)="activated.emit(s)">
              <ng-container [ngTemplateOutlet]="promoInner" [ngTemplateOutletContext]="{ $implicit: promo }" />
            </a>
          }
        } @else {
          <div class="hs-card hs-card--promo hs-card--static" data-testid="home-slide" data-kind="promo">
            <ng-container [ngTemplateOutlet]="promoInner" [ngTemplateOutletContext]="{ $implicit: promo }" />
          </div>
        }
      }
    }

    <ng-template #promoInner let-promo>
      <span class="hs-card__media" [class.hs-card__media--empty]="!promo.imageUrl">
        @if (promo.imageUrl) {
          <img [src]="promoImage(promo)" [alt]="''" loading="eager" decoding="async" appImageFallback="/images/no-image.svg" />
        } @else {
          <span class="hs-card__mark" aria-hidden="true">HN</span>
        }
      </span>
      <span class="hs-card__body">
        <span class="hs-card__badges">
          @if (promo.badge && promo.badge !== 'None') { <span class="hs-badge hs-badge--promo">{{ text('BADGE.' + promo.badge) }}</span> }
        </span>
        <strong class="hs-card__title">{{ promo.title }}</strong>
        <span class="hs-card__desc">{{ promo.description }}</span>
        @if (promo.ctaLabel) {
          <span class="hs-card__foot"><span class="hs-card__cta hs-card__cta--solid">{{ promo.ctaLabel }}</span></span>
        }
      </span>
    </ng-template>
  `,
  styleUrl: './home-slide-card.component.scss'
})
export class HomeSlideCardComponent {
  readonly slide = input.required<HomeSlide>();
  /** The language the card is drawn in (the app language for visitors; the card's language in the dashboard preview). */
  readonly language = input<string>('ar');

  /** The visitor opened the card (used for the click counter of a campaign). */
  readonly activated = output<HomeSlide>();

  private readonly urls = inject(UrlService);
  private readonly router = inject(Router);
  private readonly labelsService = inject(HomeCardLabelsService);

  /**
   * The address of an internal campaign link as the router understands it. The server stores it as one string that may carry a
   * query and a fragment ("/properties?governorateId=2"); handing that string to routerLink would encode the "?" into the path
   * ("/properties%3FgovernorateId%3D2"), so it is parsed into path, query and fragment first.
   */
  readonly internalTree = computed<UrlTree | null>(() => {
    const s = this.slide();
    const link = s.kind === 'promo' && s.promo && !s.promo.linkIsExternal ? s.promo.linkUrl : null;
    return link ? this.router.parseUrl(link) : null;
  });

  readonly direction = computed(() => (this.language().startsWith('ar') ? 'rtl' : 'ltr'));

  private readonly labels = toSignal(
    toObservable(this.language).pipe(switchMap(lang => this.labelsService.labels(lang) ?? of({}))),
    { initialValue: {} as HomeCardLabelMap }
  );

  text(key: string, params?: Record<string, string | number>): string {
    return formatLabel(this.labels(), key, params);
  }

  price(p: HomePropertySlide): string {
    const base = formatListingPrice(p.price, p.currencyCode);
    return p.price && p.priceIsMonthly ? `${base} ${this.text('PER_MONTH')}` : base;
  }

  propertyImage(p: HomePropertySlide): string {
    return this.urls.buildResponsiveUrl(p.mainImageUrl, 480) ?? '/images/no-image.svg';
  }

  promoImage(promo: HomePromoSlide): string {
    return this.urls.buildResponsiveUrl(promo.imageUrl, 480) ?? '/images/no-image.svg';
  }
}
