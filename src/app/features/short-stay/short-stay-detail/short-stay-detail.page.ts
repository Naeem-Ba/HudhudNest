import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { LocationNamesService } from '../../../core/api/location-names.service';
import { LocationsApiService } from '../../../core/api/locations-api.service';
import { GeoNode, geoBreadcrumb } from '../../../core/models/geo-location.model';
import { accommodationTypeLabel } from '../../../core/i18n/accommodation-type-label';
import { HttpErrorResponse } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { ShortStayListingApiService } from '../../../core/api/short-stay-listing-api.service';
import { ShortStayBookingApiService } from '../../../core/api/short-stay-booking-api.service';
import { LookupsApiService, LookupAmenity } from '../../../core/api/lookups-api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { ToastService } from '../../../shared/services/toast.service';
import {
  AccommodationUnitDto,
  INSTANT_BOOKING_MAX_ADVANCE_DAYS,
  INSTANT_BOOKING_MAX_NIGHTS,
  PaymentMethod,
  PricingBreakdown,
  RoomTypeDto,
  ShortStayListing,
  UnitAvailabilityRange
} from '../../../core/models/short-stay.model';
import { DateRangePickerComponent, DateRangeValue } from '../../../shared/ui/date-range-picker.component';
import { GalleryImage, PhotoGalleryComponent } from '../../../shared/ui/photo-gallery/photo-gallery.component';
import { PageMetaService } from '../../../core/services/page-meta.service';
import { AmenityLabelPipe } from '../../../pipes/amenity-label.pipe';
import { apiErrorText } from '../../../core/api/api-error-text';
import { ListingTranslationService, TranslationLanguage } from '../../../core/api/listing-translation.service';
import { ListingTranslationController } from '../../property-detail/listing-translation.controller';
import { TranslationNoticeComponent } from '../../property-detail/translation-notice.component';
import { mergeViewCount } from '../../../shared/utils/view-count';
import { ListingViewCountComponent } from '../../../shared/ui/listing-view-count.component';
import { FavoriteToggleButtonComponent } from '../../../shared/ui/favorite-toggle-button.component';
import { PropertyShareButtonComponent } from '../../../shared/ui/property-share-button.component';
import { ReportListingButtonComponent } from '../../../shared/ui/report-listing-button.component';
import { toShortStayShareSubject } from '../../../core/sharing/share.model';
import { ListingViewTrackingService } from '../../../core/listing-views/listing-view-tracking.service';
import { ShortStayReviewsSectionComponent } from '../short-stay-reviews-section/short-stay-reviews-section.component';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';
import { formatListingPrice } from '../../../shared/utils/listing-price';
import { hasLongerSeasonalMinimum, minimumNightsFor, nightlyPriceLine, defaultMinimumNights } from './short-stay-pricing-display';

// حالات UnitBookingRange التي تُعتبر فعلياً "محجوزة" أمام ضيف جديد. Pending
// مستثناة عمداً — طلبات متعددة يمكن أن تتنافس على نفس التاريخ إلى أن يختار
// المضيف واحداً منها (راجع قرارات المشروع المعمارية).
const BLOCKING_STATUSES = new Set(['Reserved', 'CheckedIn', 'Blocked']);

@Component({
  selector: 'app-short-stay-detail-page',
  standalone: true,
  imports: [ LocalizedDatePipe, CommonModule, RouterModule, FormsModule, TranslateModule, DateRangePickerComponent, PhotoGalleryComponent, AmenityLabelPipe, ShortStayReviewsSectionComponent, ListingViewCountComponent, TranslationNoticeComponent, FavoriteToggleButtonComponent, PropertyShareButtonComponent, ReportListingButtonComponent],
  templateUrl: './short-stay-detail.page.html',
  styleUrls: ['./short-stay-detail.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ShortStayDetailPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly listingsApi = inject(ShortStayListingApiService);
  readonly locations = inject(LocationNamesService);
  private readonly locationsApi = inject(LocationsApiService);
  private readonly bookingsApi = inject(ShortStayBookingApiService);
  private readonly lookupsApi = inject(LookupsApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pageMeta = inject(PageMetaService);
  private readonly listingViews = inject(ListingViewTrackingService);

  /** The total from the last POST .../views, when it is newer than the one in the loaded listing. */
  readonly liveViewCount = signal<number | null>(null);

  readonly listing = signal<ShortStayListing | null>(null);
  /** What the share sheet shows; recomputed only when the listing changes, so the button is not re-initialised on every check. */
  readonly shareSubject = computed(() => {
    const l = this.listing();
    return l ? toShortStayShareSubject(l) : undefined;
  });
  /** Read by the labels below so OnPush re-renders them when the visitor switches language. */
  private readonly lang = signal(this.translate.currentLang || 'ar');
  /** The listing's place from the translated catalog tree (governorate › city › district ...); null until loaded or when absent. */
  private readonly placePath = signal<GeoNode[] | null>(null);

  /** "Damascus › Mazzeh" in the app language; falls back to the governorate name for a listing without a catalog place. */
  placeLine(l: ShortStayListing): string {
    const path = this.placePath();
    const line = path && path.length > 0 ? geoBreadcrumb(path, this.lang()) : '';
    return line || this.locations.city(l);
  }

  typeName(l: ShortStayListing): string {
    this.lang();
    return accommodationTypeLabel(this.translate, { code: l.accommodationTypeCode });
  }

  /** Quiet hours as "22:00 – 07:00" only when the host set both ends. */
  quietHours(l: ShortStayListing): { from: string; to: string } | null {
    return l.quietHoursStart && l.quietHoursEnd ? { from: l.quietHoursStart.slice(0, 5), to: l.quietHoursEnd.slice(0, 5) } : null;
  }

  petsPolicyOf(l: ShortStayListing): 'NotAllowed' | 'Allowed' | 'Conditional' {
    return l.petsPolicy ?? (l.allowsPets ? 'Allowed' : 'NotAllowed');
  }

  // Automatic translation of title/description: additive, the original text always renders first.
  readonly translation = new ListingTranslationController(inject(ListingTranslationService));
  displayTitle(l: ShortStayListing): string {
    return (!this.translation.showOriginal() && this.translation.title()) || l.title;
  }
  displayDescription(l: ShortStayListing): string {
    return (!this.translation.showOriginal() && this.translation.description()) || l.description;
  }

  readonly loading = signal(false);
  readonly error = signal('');
  galleryImages(l: { photoUrls: string[]; photoSrcSets?: (string | null)[] }): GalleryImage[] {
    return (l.photoUrls ?? []).map((url, index) => ({ url, srcSet: l.photoSrcSets?.[index] ?? null }));
  }
  /** Values for the instant-booking hint; the API enforces the same limits (400/409 with its own message). */
  readonly instantLimits = { days: INSTANT_BOOKING_MAX_ADVANCE_DAYS, nights: INSTANT_BOOKING_MAX_NIGHTS };

  readonly blockedRanges = signal<Array<{ checkIn: string; checkOut: string }>>([]);
  private readonly allAmenities = signal<LookupAmenity[]>([]);
  readonly listingAmenities = computed<LookupAmenity[]>(() => {
    const listing = this.listing();
    if (!listing) return [];
    const ids = new Set(listing.amenityIds);
    return this.allAmenities().filter(a => ids.has(a.id));
  });

  // MVP: الحجز يستهدف الوحدة الأولى النشطة من نوع الغرفة الأول — اختيار نوع/وحدة
  // متعددة يُؤجَّل لدفعة واجهة لاحقة (قرار المشروع رقم 2).
  readonly bookableUnit = computed<{ roomType: RoomTypeDto; unit: AccommodationUnitDto } | null>(() => {
    const listing = this.listing();
    if (!listing) return null;
    for (const roomType of listing.roomTypes) {
      const unit = roomType.units.find(u => u.isActive);
      if (unit) return { roomType, unit };
    }
    return null;
  });

  checkIn: string | null = null;
  checkOut: string | null = null;
  adults = 1;
  children = 0;
  infants = 0;
  paymentMethod: Exclude<PaymentMethod, 'OnlinePayment'> = 'PayOnArrival';
  houseRulesAccepted = false;

  readonly pricing = signal<PricingBreakdown | null>(null);
  readonly pricingLoading = signal(false);
  readonly pricingError = signal('');
  readonly submitting = signal(false);

  readonly isOwner = computed(() => {
    const listing = this.listing();
    const userId = this.auth.getCurrentUserId();
    return !!listing && !!userId && listing.ownerId === userId;
  });

  /**
   * The minimum stay to tell the visitor. Once the server has priced the stay, ITS number
   * (`minimumNightsRequired`) wins; before that, the same rule applied to the dates chosen so far (hint only: the
   * server decides). With no date yet it is the default rule, plus a note when some season asks for more.
   * Never the highest of all seasons: that would claim a minimum the chosen dates do not have.
   */
  minNightsHint(): { nights: number; seasonalNote: boolean } {
    const unit = this.bookableUnit();
    const rules = unit?.roomType.minimumStayRules ?? [];
    const priced = this.pricing();
    if (priced) return { nights: priced.minimumNightsRequired, seasonalNote: false };
    if (this.checkIn) return { nights: minimumNightsFor(rules, this.checkIn), seasonalNote: false };
    return { nights: defaultMinimumNights(rules), seasonalNote: hasLongerSeasonalMinimum(rules) };
  }

  /** Set when the server refused the chosen dates and the listing's rules say it was the minimum stay. */
  readonly pricingMinNights = signal<number | null>(null);

  /** An amount of this listing, in the same format as every other price of the app (symbol, up to 2 decimals). */
  money(amount: number): string {
    return formatListingPrice(amount, this.listing()?.currencyCode, 2);
  }

  /** The nightly price at the top of the page (see nightlyPriceLine); shown to everyone, owner included. */
  readonly priceLine = computed(() => {
    const listing = this.listing();
    const line = listing ? nightlyPriceLine(listing.roomTypes) : null;
    return listing && line ? { ...line, text: formatListingPrice(line.amount, listing.currencyCode, 2) } : null;
  });

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => { this.pageMeta.clear(); this.translation.reset(); });
    this.translate.onLangChange
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(event => {
        this.lang.set(event.lang);
        const current = this.listing();
        if (current) this.translation.start(current.id, event.lang as TranslationLanguage, 'short-stay');
      });
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) { this.error.set('SHORTSTAY.DETAIL.NOT_FOUND'); this.pageMeta.markNotFound(); return; }
    this.load(id);

    this.lookupsApi.getAmenities()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: items => this.allAmenities.set(items), error: () => this.allAmenities.set([]) });
  }

  private load(id: string): void {
    this.loading.set(true);
    this.error.set('');
    this.liveViewCount.set(null);

    this.listingsApi.getById(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: listing => {
        this.listing.set(listing);
        this.loadPlace(listing);
        this.translation.start(listing.id, (this.translate.currentLang || 'ar') as TranslationLanguage, 'short-stay');
        this.pageMeta.applyDynamic({ title: listing.title, description: listing.description, path: `/short-stay/${listing.id}` });
        this.applyStayFromQuery(listing);
        this.loading.set(false);
        this.loadAvailability();
        this.recordView(listing.id);
        if (this.checkIn && this.checkOut) this.refreshPricing();
      },
      error: (err: unknown) => {
        this.error.set('SHORTSTAY.DETAIL.LOAD_ERROR');
        // Only a definitive 404 is a reason to de-index; a transient failure must not be.
        if (err instanceof HttpErrorResponse && err.status === 404) {
          this.pageMeta.markNotFound();
        }
        this.loading.set(false);
      }
    });
  }

  private loadPlace(listing: ShortStayListing): void {
    this.placePath.set(null);
    if (listing.locationId == null) return;
    this.locationsApi.getHierarchy(listing.locationId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: path => this.placePath.set(path), error: () => this.placePath.set(null) });
  }

  /**
   * The list passes the dates and the number of guests of the search (?checkIn=&checkOut=&guests=), so the booking form
   * opens already filled in instead of asking for them again. The link is user-editable, so every value is checked:
   * dates that are not valid, in the past, or shorter than the minimum stay are ignored; the guests are kept within
   * what the room takes.
   */
  private applyStayFromQuery(listing: ShortStayListing): void {
    const query = this.route.snapshot.queryParamMap;
    const checkIn = this.isoDate(query.get('checkIn'));
    const checkOut = this.isoDate(query.get('checkOut'));
    const today = this.toIso(new Date());

    if (checkIn && checkOut && checkIn >= today && checkOut > checkIn) {
      // Any valid stay is taken over: the minimum stay depends on the check-in date and the server decides it
      // when the price is requested right after, so the page must not drop a stay the server would accept.
      this.checkIn = checkIn;
      this.checkOut = checkOut;
    }

    const guests = Math.trunc(Number(query.get('guests')));
    if (Number.isFinite(guests) && guests >= 1) {
      const room = this.bookableUnit()?.roomType;
      this.adults = Math.min(guests, room?.capacity ?? listing.capacity);
    }
  }

  private isoDate(value: string | null): string | null {
    return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : null;
  }

  /** View counter: the detail page is on screen, so tell the server once (never blocks or surfaces an error). */
  private recordView(listingId: string): void {
    this.listingViews
      .record('shortstay', listingId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(result => {
        if (result && this.listing()?.id === listingId) {
          this.liveViewCount.set(result.viewCount);
        }
      });
  }

  /** The number to show: the loaded listing's, or the newer total the server returned when the view was recorded. */
  viewCountOf(listing: ShortStayListing): number | null {
    return mergeViewCount(listing.viewCount, this.liveViewCount());
  }

  private loadAvailability(): void {
    const unit = this.bookableUnit();
    if (!unit) return;

    const from = new Date();
    const to = new Date(from.getTime() + 365 * 86_400_000);

    this.bookingsApi.getUnitAvailability(unit.unit.id, this.toIso(from), this.toIso(to))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (ranges: UnitAvailabilityRange[]) => {
          this.blockedRanges.set(
            ranges.filter(r => BLOCKING_STATUSES.has(r.status)).map(r => ({ checkIn: r.checkIn, checkOut: r.checkOut }))
          );
        },
        error: () => this.blockedRanges.set([])
      });
  }

  onRangeChange(value: DateRangeValue): void {
    this.checkIn = value.checkIn;
    this.checkOut = value.checkOut;
    this.refreshPricing();
  }

  onGuestsChange(): void {
    this.refreshPricing();
  }

  private refreshPricing(): void {
    const unit = this.bookableUnit();
    if (!unit || !this.checkIn || !this.checkOut) {
      this.pricing.set(null);
      return;
    }

    const checkIn = this.checkIn;
    const checkOut = this.checkOut;
    this.pricingLoading.set(true);
    this.pricingError.set('');
    this.pricingMinNights.set(null);

    this.bookingsApi
      .getPricingPreview(unit.unit.id, checkIn, checkOut, this.adults, this.children, this.infants)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: breakdown => { this.pricing.set(breakdown); this.pricingLoading.set(false); },
        error: () => {
          this.pricing.set(null);
          this.pricingLoading.set(false);
          // The server refuses a stay shorter than the minimum of the check-in date; say so with the number
          // instead of the generic message (the server's own sentence is Arabic only).
          const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000);
          const need = minimumNightsFor(unit.roomType.minimumStayRules, checkIn);
          if (nights < need) this.pricingMinNights.set(need);
          else this.pricingError.set('SHORTSTAY.DETAIL.PRICING_ERROR');
        }
      });
  }

  get canSubmitBooking(): boolean {
    return !!this.bookableUnit() && !!this.checkIn && !!this.checkOut &&
      !!this.pricing() && this.houseRulesAccepted && !this.submitting();
  }

  submitBooking(): void {
    if (!this.auth.getAccessToken()) {
      this.router.navigate(['/auth/login']);
      return;
    }

    const unit = this.bookableUnit();
    if (!unit || !this.checkIn || !this.checkOut || !this.canSubmitBooking) return;

    this.submitting.set(true);

    this.bookingsApi.create({
      unitId: unit.unit.id,
      checkIn: this.checkIn,
      checkOut: this.checkOut,
      adults: this.adults,
      children: this.children,
      infants: this.infants,
      paymentMethod: this.paymentMethod,
      houseRulesAccepted: this.houseRulesAccepted
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.submitting.set(false);
        this.toast.show(this.translate.instant('SHORTSTAY.DETAIL.BOOKING_SUCCESS'), 'success');
        this.router.navigate(['/short-stay/bookings']);
      },
      error: err => {
        this.submitting.set(false);
        // The API explains a refusal in Arabic (instant-booking limits, dates taken, ...); show that
        // sentence, and only fall back to the generic text when it sent none.
        const message = err?.status === 409
          ? 'SHORTSTAY.DETAIL.BOOKING_CONFLICT'
          : 'SHORTSTAY.DETAIL.BOOKING_ERROR';
        this.toast.show(apiErrorText(err) ?? this.translate.instant(message), 'error');
        // التواريخ لم تعد متاحة على الأرجح — أعد تحميل التوفر ليعكس ذلك فوراً.
        if (err?.status === 409) this.loadAvailability();
      }
    });
  }

  mapsUrl(listing: ShortStayListing): string | null {
    if (listing.latitude === null || listing.longitude === null) return null;
    return `https://www.openstreetmap.org/?mlat=${listing.latitude}&mlon=${listing.longitude}#map=15/${listing.latitude}/${listing.longitude}`;
  }

  private toIso(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}
