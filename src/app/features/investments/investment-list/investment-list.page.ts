import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';

import { InvestmentApiService } from '../../../core/api/investment-api.service';
import { InvestmentProjectFilter, InvestmentProjectSummary } from '../../../core/models/investment.model';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { SkeletonCardGridComponent } from '../../../shared/ui/skeleton-card-grid.component';
import { ImageFallbackDirective } from '../../../shared/directives/image-fallback.directive';
import { PageMetaService } from '../../../core/services/page-meta.service';
import { uiNumberLocale } from '../../../core/i18n/ui-language';
import { LocalizedNumberPipe } from '../../../shared/pipes/localized-number.pipe';
import { LocationNamesService } from '../../../core/api/location-names.service';

@Component({
  selector: 'app-investment-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ LocalizedNumberPipe,
    CommonModule,
    RouterModule,
    FormsModule,
    TranslateModule,
    EmptyStateComponent,
    SkeletonCardGridComponent,
    ImageFallbackDirective
  ],
  templateUrl: './investment-list.page.html',
  styleUrls: ['./investment-list.page.scss']
})
export class InvestmentListPage implements OnInit {
  private readonly api = inject(InvestmentApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pageMeta = inject(PageMetaService);
  /** Shows the stored city in the visitor's language (the API returns it as typed, usually Arabic). */
  readonly locations = inject(LocationNamesService);

  /** The request on screen: a newer one replaces it, so a slow answer to an old filter cannot overwrite the new list. */
  private inflight: Subscription | null = null;

  readonly projects = signal<InvestmentProjectSummary[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');

  readonly currentPage = signal(1);
  readonly pageSize = signal(12);
  readonly totalCount = signal(0);
  readonly totalPages = computed(() => Math.ceil(this.totalCount() / this.pageSize()) || 1);
  readonly hasNext = computed(() => this.currentPage() < this.totalPages());
  readonly hasPrevious = computed(() => this.currentPage() > 1);

  readonly fallbackImage = '/images/no-image.svg';

  search = '';
  projectType = '';
  riskLevel = '';
  minExpectedReturn: number | null = null;
  maxTermMonths: number | null = null;

  ngOnInit(): void {
    this.pageMeta.applyTranslated('SEO.INVESTMENTS', '/investments', this.destroyRef);
    this.loadProjects();
  }

  applyFilters(): void {
    this.currentPage.set(1);
    this.loadProjects();
  }

  resetFilters(): void {
    this.search = '';
    this.projectType = '';
    this.riskLevel = '';
    this.minExpectedReturn = null;
    this.maxTermMonths = null;
    this.applyFilters();
  }

  private currentFilter(): InvestmentProjectFilter {
    return {
      search: this.search.trim() || undefined,
      projectType: (this.projectType || undefined) as InvestmentProjectFilter['projectType'],
      riskLevel: (this.riskLevel || undefined) as InvestmentProjectFilter['riskLevel'],
      minExpectedReturn: this.minExpectedReturn ?? undefined,
      maxTermMonths: this.maxTermMonths ?? undefined,
      page: this.currentPage(),
      pageSize: this.pageSize()
    };
  }

  loadProjects(): void {
    this.loading.set(true);
    this.error.set('');

    this.inflight?.unsubscribe();
    this.inflight = this.api
      .getProjects(this.currentFilter())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: result => {
          this.projects.set(result.items);
          this.totalCount.set(result.totalCount);
          this.currentPage.set(result.page);
          this.pageSize.set(result.pageSize);
          this.loading.set(false);
        },
        error: () => {
          this.error.set('INVESTMENTS.LIST.LOAD_ERROR');
          this.loading.set(false);
        }
      });
  }

  goToPage(page: number): void {
    const safePage = Math.max(1, Math.min(Number(page) || 1, this.totalPages()));
    this.currentPage.set(safePage);
    this.loadProjects();
    // A new page starts at the top of the page, not where the pagination buttons were.
    document.querySelector('.invl')?.scrollIntoView({ block: 'start' });
  }

  nextPage(): void { if (this.hasNext()) this.goToPage(this.currentPage() + 1); }
  prevPage(): void { if (this.hasPrevious()) this.goToPage(this.currentPage() - 1); }

  trackById(_: number, project: InvestmentProjectSummary): string {
    return project.id;
  }

  formatAmount(value: number, currency: string): string {
    try {
      return new Intl.NumberFormat(uiNumberLocale(), { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
    } catch {
      return `${value.toLocaleString('en')} ${currency}`;
    }
  }
}
