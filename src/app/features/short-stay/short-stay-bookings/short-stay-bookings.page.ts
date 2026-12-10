import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { ShortStayBookingApiService } from '../../../core/api/short-stay-booking-api.service';
import { LocationsApiService } from '../../../core/api/locations-api.service';
import { LocationNamesService } from '../../../core/api/location-names.service';
import { GeoNode, geoBreadcrumb } from '../../../core/models/geo-location.model';
import { ToastService } from '../../../shared/services/toast.service';
import {
  BOOKING_STATUS_LABELS,
  BookingDto,
  BookingStatus,
  bookingGuestsLabel,
  bookingHasGuestBreakdown,
  canReviewBooking,
  confirmationDeadlineOf
} from '../../../core/models/short-stay.model';
import { apiErrorText } from '../../../core/api/api-error-text';
import { ShortStayReviewDialogComponent } from '../short-stay-review-dialog/short-stay-review-dialog.component';
import { BookingThreadComponent } from '../booking-thread/booking-thread.component';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';
import { formatListingPrice } from '../../../shared/utils/listing-price';

type Tab = 'mine' | 'host';

// حالات لا يمكن للضيف إلغاء حجزه فيها — مطابق لـBooking.Cancel بالباك اند (Domain).
const NON_CANCELLABLE: BookingStatus[] = ['Completed', 'Cancelled', 'Rejected', 'Expired', 'NoShow', 'CheckedOut'];

@Component({
  selector: 'app-short-stay-bookings-page',
  standalone: true,
  imports: [ LocalizedDatePipe, CommonModule, RouterLink, TranslateModule, ShortStayReviewDialogComponent, BookingThreadComponent],
  templateUrl: './short-stay-bookings.page.html',
  styleUrls: ['./short-stay-bookings.page.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ShortStayBookingsPage implements OnInit {
  /** An amount of a booking, in the same format as every other price of the app (symbol, up to 2 decimals). */
  money(amount: number, currencyCode: string): string {
    return formatListingPrice(amount, currencyCode, 2);
  }

  private readonly api = inject(ShortStayBookingApiService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly locationsApi = inject(LocationsApiService);
  private readonly locationNames = inject(LocationNamesService);

  /** Read by placeLine() so the OnPush page re-renders the place names when the visitor switches language. */
  private readonly lang = signal(this.translate.currentLang || 'ar');
  /** The catalog place of each booked listing (locationId -> its path), fetched once per distinct place. */
  private readonly placePaths = signal<Record<number, GeoNode[]>>({});
  private readonly placeRequested = new Set<number>();
  /** Bookings whose conversation is open. */
  readonly openThreads = signal<ReadonlySet<string>>(new Set());

  readonly tab = signal<Tab>('mine');
  readonly bookings = signal<BookingDto[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly processingId = signal<string | null>(null);
  /** The Completed booking whose «قيّم إقامتك» dialog is open. */
  readonly reviewing = signal<BookingDto | null>(null);

  readonly statusLabel = (status: BookingStatus) => BOOKING_STATUS_LABELS[status];

  readonly sorted = computed(() =>
    [...this.bookings()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  );

  ngOnInit(): void {
    this.translate.onLangChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(e => this.lang.set(e.lang));
    this.load();
  }

  switchTab(tab: Tab): void {
    if (this.tab() === tab) return;
    this.tab.set(tab);
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');

    const source$: Observable<BookingDto[]> =
      this.tab() === 'mine' ? this.api.getMine() : this.api.getHostRequests();

    source$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: bookings => { this.bookings.set(bookings); this.loading.set(false); this.loadPlaces(bookings); },
      error: () => { this.error.set('SHORTSTAY.BOOKINGS.LOAD_ERROR'); this.loading.set(false); }
    });
  }

  // ── الموقع: من بيانات الإعلان نفسه، لا من نص العنوان ──
  private loadPlaces(bookings: BookingDto[]): void {
    const wanted = [...new Set(bookings.map(b => b.locationId).filter((id): id is number => id != null))]
      .filter(id => !this.placeRequested.has(id));
    if (wanted.length === 0) return;
    wanted.forEach(id => this.placeRequested.add(id));

    forkJoin(wanted.map(id => this.locationsApi.getHierarchy(id).pipe(catchError(() => of([] as GeoNode[])))))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(paths => {
        const found: Record<number, GeoNode[]> = {};
        wanted.forEach((id, i) => { const path = paths[i]; if (path && path.length > 0) found[id] = path; });
        this.placePaths.update(current => ({ ...current, ...found }));
      });
  }

  /**
   * "Damascus › Mazzeh" in the app language. The catalog place when the booking carries it; otherwise the governorate/district
   * names the listing stores; otherwise the city text. Empty when the listing has no place at all: nothing is invented.
   */
  placeLine(booking: BookingDto): string {
    this.lang();
    const path = booking.locationId != null ? this.placePaths()[booking.locationId] : undefined;
    if (path && path.length > 0) return geoBreadcrumb(path, this.lang());

    const governorate = this.locationNames.city(booking);
    const district = this.locationNames.region(booking);
    return [governorate, district].filter(Boolean).join(' › ') || (booking.city ?? '');
  }

  guestsLabel(booking: BookingDto) { return bookingGuestsLabel(booking); }
  hasGuestBreakdown(booking: BookingDto): boolean { return bookingHasGuestBreakdown(booking); }

  // ── المحادثة حول الحجز ──
  isThreadOpen(booking: BookingDto): boolean { return this.openThreads().has(booking.id); }

  toggleThread(booking: BookingDto): void {
    this.openThreads.update(open => {
      const next = new Set(open);
      if (!next.delete(booking.id)) next.add(booking.id);
      return next;
    });
  }

  /** The thread was opened/refreshed: what the other side wrote is now read, so the badge goes. */
  onThreadRead(bookingId: string): void {
    this.bookings.update(items => items.map(item =>
      item.id === bookingId && (item.unreadMessageCount ?? 0) > 0 ? { ...item, unreadMessageCount: 0 } : item));
  }

  // ── إجراءات الضيف (tab === 'mine') ──────────────────────────────
  canCancel(booking: BookingDto): boolean {
    return this.tab() === 'mine' && !NON_CANCELLABLE.includes(booking.status);
  }

  cancel(booking: BookingDto): void {
    const confirmed = confirm(this.translate.instant('SHORTSTAY.BOOKINGS.CONFIRM_CANCEL'));
    if (confirmed) this.run(booking.id, () => this.api.cancel(booking.id));
  }

  // ── إجراءات المضيف (tab === 'host') ─────────────────────────────
  canApproveOrReject(booking: BookingDto): boolean {
    return this.tab() === 'host' && booking.status === 'Pending';
  }

  canRecordDepositPaid(booking: BookingDto): boolean {
    return this.tab() === 'host' && booking.status === 'Approved' && booking.depositAmount > 0;
  }

  canConfirm(booking: BookingDto): boolean {
    return this.tab() === 'host' &&
      (booking.status === 'DepositPaid' || (booking.status === 'Approved' && booking.depositAmount === 0));
  }

  canCheckIn(booking: BookingDto): boolean {
    return this.tab() === 'host' && booking.status === 'Confirmed';
  }

  canCheckOut(booking: BookingDto): boolean {
    return this.tab() === 'host' && booking.status === 'CheckedIn';
  }

  canComplete(booking: BookingDto): boolean {
    return this.tab() === 'host' && booking.status === 'CheckedOut';
  }

  approve(booking: BookingDto): void { this.run(booking.id, () => this.api.approve(booking.id)); }
  reject(booking: BookingDto): void { this.run(booking.id, () => this.api.reject(booking.id)); }
  recordDepositPaid(booking: BookingDto): void { this.run(booking.id, () => this.api.recordDepositPaid(booking.id)); }
  confirmBooking(booking: BookingDto): void { this.run(booking.id, () => this.api.confirm(booking.id)); }
  checkIn(booking: BookingDto): void { this.run(booking.id, () => this.api.checkIn(booking.id)); }
  checkOut(booking: BookingDto): void { this.run(booking.id, () => this.api.checkOut(booking.id)); }
  complete(booking: BookingDto): void { this.run(booking.id, () => this.api.complete(booking.id)); }

  // ── مهلة التأكيد: الطلب غير المؤكَّد ينتهي تلقائيًا بعد المهلة (3 أيام، 7 كحد أقصى) ──
  confirmationDeadline(booking: BookingDto): string | null {
    return confirmationDeadlineOf(booking);
  }

  // ── تقييم الإقامة: للضيف فقط، لحجز مكتمل لم يُقيَّم بعد ──
  canReview(booking: BookingDto): boolean {
    return this.tab() === 'mine' && canReviewBooking(booking);
  }

  openReview(booking: BookingDto): void {
    if (this.canReview(booking)) this.reviewing.set(booking);
  }

  closeReview(): void {
    this.reviewing.set(null);
  }

  onReviewed(bookingId: string): void {
    this.bookings.update(items => items.map(item => item.id === bookingId ? { ...item, reviewed: true } : item));
    this.reviewing.set(null);
  }

  trackById(_: number, item: BookingDto): string { return item.id; }

  private run(id: string, action: () => Observable<BookingDto>): void {
    this.processingId.set(id);
    action().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: updated => {
        this.bookings.update(items => items.map(item => item.id === id ? updated : item));
        this.processingId.set(null);
        this.toast.show(this.translate.instant('SHORTSTAY.BOOKINGS.ACTION_SUCCESS'), 'success');
      },
      error: err => {
        this.processingId.set(null);
        this.toast.show(apiErrorText(err) ?? this.translate.instant('SHORTSTAY.BOOKINGS.ACTION_ERROR'), 'error');
      }
    });
  }
}
