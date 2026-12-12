import { ChangeDetectionStrategy, Component, DestroyRef, Input, OnChanges, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { ServiceProviderService } from '../../core/api/service-provider.service';
import { AuthService } from '../../core/auth/auth.service';
import {
  MIN_REVIEWS_FOR_CATEGORY_AVERAGE, SERVICE_RATING_CRITERIA, SERVICE_REVIEW_REPORT_REASONS, ServiceRatingCriterion,
  ServiceReviewDto, ServiceReviewReportReason, ServiceReviewSort, ServiceReviewSummaryDto
} from '../../core/models/service.model';
import { LocalizedDatePipe } from '../../shared/pipes/localized-date.pipe';
import { LocalizedNumberPipe } from '../../shared/pipes/localized-number.pipe';
import { ToastService } from '../../shared/services/toast.service';

const PAGE_SIZE = 10;

/**
 * A service provider's rating: the average and count over the VISIBLE reviews, the 1-5 star distribution, the
 * per-criterion averages (shown next to, never mixed into, the overall average), and the written reviews, newest
 * / highest / lowest first. Independent of any office rating. A signed-in visitor can report a review to an
 * admin; a report hides nothing. Comments are rendered as text (interpolation), never as HTML.
 */
@Component({
  selector: 'app-service-rating-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, LocalizedDatePipe, LocalizedNumberPipe],
  templateUrl: './service-rating-panel.component.html',
  styleUrls: ['./service-rating-panel.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ServiceRatingPanelComponent implements OnChanges {
  private readonly api = inject(ServiceProviderService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  @Input({ required: true }) providerId = '';
  /** The provider looking at their own rating cannot report reviews about themselves from here. */
  @Input() allowReport = true;

  readonly criteria = SERVICE_RATING_CRITERIA;
  readonly reportReasons = SERVICE_REVIEW_REPORT_REASONS;
  readonly minForCategoryAverage = MIN_REVIEWS_FOR_CATEGORY_AVERAGE;
  readonly stars = [5, 4, 3, 2, 1];
  readonly summary = signal<ServiceReviewSummaryDto | null>(null);
  readonly reviews = signal<ServiceReviewDto[]>([]);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly loadingMore = signal(false);
  readonly hasMore = signal(false);
  readonly sort = signal<ServiceReviewSort>('Newest');
  /** The category the review list is narrowed to (null = all of the provider's reviews). */
  readonly category = signal<string | null>(null);
  readonly reportingId = signal<string | null>(null);
  readonly reportedIds = signal<ReadonlySet<string>>(new Set());
  readonly sending = signal(false);
  reportReason: ServiceReviewReportReason | '' = '';
  reportNote = '';
  private page = 1;

  readonly isLoggedIn = this.auth.getAccessToken() !== null;
  readonly maxCount = computed(() => Math.max(1, ...(this.summary()?.distribution ?? [0])));

  ngOnChanges(): void {
    if (this.providerId) this.load();
  }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.page = 1;
    this.api.getReviewSummary(this.providerId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: summary => {
        this.summary.set(summary);
        if (summary.count === 0) { this.reviews.set([]); this.hasMore.set(false); this.loading.set(false); return; }
        this.fetch(true);
      },
      error: () => { this.failed.set(true); this.loading.set(false); }
    });
  }

  setSort(sort: ServiceReviewSort): void {
    this.sort.set(sort);
    this.page = 1;
    this.fetch(true);
  }

  setCategory(category: string | null): void {
    this.category.set(this.category() === category ? null : category);
    this.page = 1;
    this.fetch(true);
  }

  more(): void {
    this.page += 1;
    this.fetch(false);
  }

  private fetch(reset: boolean): void {
    if (!reset) this.loadingMore.set(true);
    this.api.getReviews(this.providerId, this.page, PAGE_SIZE, this.sort(), this.category()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: items => {
        this.reviews.set(reset ? items : [...this.reviews(), ...items]);
        this.hasMore.set(items.length === PAGE_SIZE);
        this.loading.set(false);
        this.loadingMore.set(false);
      },
      error: () => { this.failed.set(true); this.loading.set(false); this.loadingMore.set(false); }
    });
  }

  criterionAverage(criterion: ServiceRatingCriterion): number | null {
    const s = this.summary();
    if (!s) return null;
    switch (criterion) {
      case 'quality': return s.qualityAverage;
      case 'punctuality': return s.punctualityAverage;
      case 'professionalism': return s.professionalismAverage;
      case 'value': return s.valueAverage;
      case 'responsiveness': return s.responsivenessAverage;
    }
  }

  criterionOf(review: ServiceReviewDto, criterion: ServiceRatingCriterion): number | null {
    switch (criterion) {
      case 'quality': return review.qualityRating ?? null;
      case 'punctuality': return review.punctualityRating ?? null;
      case 'professionalism': return review.professionalismRating ?? null;
      case 'value': return review.valueRating ?? null;
      case 'responsiveness': return review.responsivenessRating ?? null;
    }
  }

  barPercent(starIndex: number): number {
    const count = this.summary()?.distribution[starIndex - 1] ?? 0;
    return Math.round((count / this.maxCount()) * 100);
  }

  countFor(starIndex: number): number {
    return this.summary()?.distribution[starIndex - 1] ?? 0;
  }

  canReport(review: ServiceReviewDto): boolean {
    return this.allowReport && this.isLoggedIn && review.reviewerId !== this.auth.getCurrentUserId()
      && !this.reportedIds().has(review.id);
  }

  openReport(review: ServiceReviewDto): void {
    this.reportingId.set(review.id);
    this.reportReason = '';
    this.reportNote = '';
  }

  /** "Other" needs a few words of explanation; the other reasons stand on their own. */
  get canSendReport(): boolean {
    return this.reportReason !== '' && (this.reportReason !== 'Other' || this.reportNote.trim().length > 0);
  }

  submitReport(review: ServiceReviewDto): void {
    if (this.reportReason === '' || !this.canSendReport || this.sending()) return;
    this.sending.set(true);
    this.api.reportReview(review.id, this.reportReason, this.reportNote).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.sending.set(false);
        this.reportingId.set(null);
        this.reportedIds.set(new Set([...this.reportedIds(), review.id]));
        this.toast.success(this.translate.instant('SERVICE_RATING.REPORT_SENT'));
      },
      error: () => {
        this.sending.set(false);
        this.toast.error(this.translate.instant('SERVICE_RATING.REPORT_FAILED'));
      }
    });
  }

  trackById(_: number, review: ServiceReviewDto): string { return review.id; }
}
