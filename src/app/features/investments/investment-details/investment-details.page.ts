import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { InvestmentApiService } from '../../../core/api/investment-api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { ToastService } from '../../../shared/services/toast.service';
import {
  InvestmentCalculatorResult,
  InvestmentDocument,
  InvestmentFinancialSummary,
  InvestmentInterestStatus,
  InvestmentProjectDetails,
  InvestmentRisk,
  InvestmentUpdateItem
} from '../../../core/models/investment.model';
import { LoadingSpinnerComponent } from '../../../shared/ui/loading-spinner.component';
import { ImageFallbackDirective } from '../../../shared/directives/image-fallback.directive';
import { PageMetaService } from '../../../core/services/page-meta.service';
import { currentUiLanguage, listSeparator, uiNumberLocale } from '../../../core/i18n/ui-language';
import { LocationNamesService } from '../../../core/api/location-names.service';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';
import { LocalizedNumberPipe } from '../../../shared/pipes/localized-number.pipe';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Component({
  selector: 'app-investment-details',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ LocalizedDatePipe, LocalizedNumberPipe,CommonModule, RouterModule, FormsModule, TranslateModule, LoadingSpinnerComponent, ImageFallbackDirective],
  templateUrl: './investment-details.page.html',
  styleUrls: ['./investment-details.page.scss']
})
export class InvestmentDetailsPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(InvestmentApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pageMeta = inject(PageMetaService);
  /** Shows the stored city in the visitor's language (the API returns it as typed, usually Arabic). */
  readonly locations = inject(LocationNamesService);

  readonly fallbackImage = '/images/no-image.svg';

  readonly project = signal<InvestmentProjectDetails | null>(null);
  readonly financials = signal<InvestmentFinancialSummary | null>(null);
  readonly risk = signal<InvestmentRisk | null>(null);
  readonly documents = signal<InvestmentDocument[]>([]);
  readonly updates = signal<InvestmentUpdateItem[]>([]);

  readonly loading = signal(true);
  readonly error = signal('');

  readonly isWatchlisted = signal(false);
  readonly watchlistBusy = signal(false);
  readonly interestStatus = signal<InvestmentInterestStatus | null>(null);
  readonly interestBusy = signal(false);

  /** Mirror of the API caps (P10-D07: 1e12 for money, 600 months), so absurd input is stopped before the request. */
  readonly calculatorMaxAmount = 1_000_000_000_000;
  readonly calculatorMaxTermMonths = 600;
  calculatorAmount: number | null = null;
  calculatorTermMonths: number | null = null;
  readonly calculatorResult = signal<InvestmentCalculatorResult | null>(null);
  readonly calculatorLoading = signal(false);
  readonly calculatorError = signal('');

  private projectId = '';

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.pageMeta.clear());
    this.projectId = this.route.snapshot.paramMap.get('id') ?? '';
    // Ids are GUIDs: anything else cannot exist, so say "not found" without five requests that the API answers with 401/404.
    if (!GUID.test(this.projectId)) {
      this.error.set('INVESTMENTS.DETAILS.NOT_FOUND');
      this.pageMeta.markNotFound();
      this.loading.set(false);
      return;
    }
    this.load();
  }

  /** The "try again" button of the load-error state. */
  reload(): void {
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.error.set('');

    forkJoin({
      project: this.api.getProjectById(this.projectId),
      financials: this.api.getFinancials(this.projectId),
      risk: this.api.getRisk(this.projectId),
      documents: this.api.getDocuments(this.projectId),
      updates: this.api.getUpdates(this.projectId)
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: result => {
          this.project.set(result.project);
          this.pageMeta.applyDynamic({
            title: result.project.title,
            description: result.project.shortDescription ?? result.project.description,
            path: `/investments/${result.project.id}`,
            image: result.project.propertyMainImageUrl
          });
          this.financials.set(result.financials);
          this.risk.set(result.risk);
          this.documents.set(result.documents);
          this.updates.set(result.updates);
          this.calculatorAmount = result.project.minimumInvestment;
          this.calculatorTermMonths = result.project.investmentTermMonths;
          this.loading.set(false);
          this.loadUserState();
        },
        error: (err: unknown) => {
          // Only a definitive 404 is a reason to de-index (and to say "not found"); a transient failure must not be.
          if (err instanceof HttpErrorResponse && err.status === 404) {
            this.error.set('INVESTMENTS.DETAILS.NOT_FOUND');
            this.pageMeta.markNotFound();
          } else {
            this.error.set('INVESTMENTS.DETAILS.LOAD_ERROR');
          }
          this.loading.set(false);
        }
      });
  }

  private loadUserState(): void {
    if (!this.auth.getAccessToken()) return;

    this.api.getMyWatchlist().subscribe({
      next: items => this.isWatchlisted.set(items.some(item => item.investmentProjectId === this.projectId)),
      error: () => undefined
    });

    this.api.getInterestStatus(this.projectId).subscribe({
      next: status => this.interestStatus.set(status),
      error: () => undefined
    });
  }

  get isInterested(): boolean {
    return this.interestStatus() === 'Active';
  }

  toggleWatchlist(): void {
    if (!this.auth.getAccessToken()) {
      void this.router.navigate(['/auth/login'], { queryParams: { returnUrl: this.router.url } });
      return;
    }

    this.watchlistBusy.set(true);
    const action = this.isWatchlisted()
      ? this.api.removeFromWatchlist(this.projectId)
      : this.api.addToWatchlist(this.projectId);

    action.subscribe({
      next: () => {
        this.isWatchlisted.update(v => !v);
        this.watchlistBusy.set(false);
        this.toast.show(
          this.translate.instant(
            this.isWatchlisted() ? 'INVESTMENTS.DETAILS.WATCHLIST_ADDED' : 'INVESTMENTS.DETAILS.WATCHLIST_REMOVED'
          ),
          'success'
        );
      },
      error: () => {
        this.watchlistBusy.set(false);
        this.toast.show(this.translate.instant('INVESTMENTS.DETAILS.WATCHLIST_ERROR'), 'error');
      }
    });
  }

  expressInterest(): void {
    if (!this.auth.getAccessToken()) {
      void this.router.navigate(['/auth/login'], { queryParams: { returnUrl: this.router.url } });
      return;
    }

    this.interestBusy.set(true);
    this.api.expressInterest(this.projectId).subscribe({
      next: () => {
        this.interestStatus.set('Active');
        this.interestBusy.set(false);
        this.toast.show(this.translate.instant('INVESTMENTS.DETAILS.INTEREST_REGISTERED'), 'success');
      },
      error: () => {
        this.interestBusy.set(false);
        this.toast.show(this.translate.instant('INVESTMENTS.DETAILS.INTEREST_ERROR'), 'error');
      }
    });
  }

  withdrawInterest(): void {
    this.interestBusy.set(true);
    this.api.withdrawInterest(this.projectId).subscribe({
      next: () => {
        this.interestStatus.set('Withdrawn');
        this.interestBusy.set(false);
        this.toast.show(this.translate.instant('INVESTMENTS.DETAILS.INTEREST_WITHDRAWN'), 'success');
      },
      error: () => {
        this.interestBusy.set(false);
        this.toast.show(this.translate.instant('INVESTMENTS.DETAILS.INTEREST_ERROR'), 'error');
      }
    });
  }

  runCalculator(): void {
    if (!this.calculatorAmount || this.calculatorAmount <= 0) return;
    if (this.calculatorAmount > this.calculatorMaxAmount ||
        (this.calculatorTermMonths ?? 0) > this.calculatorMaxTermMonths) {
      this.calculatorError.set('INVESTMENTS.CALCULATOR.RANGE_ERROR');
      return;
    }
    // The API refuses a term below one month with an English validation message; say it here, in the page language.
    if (this.calculatorTermMonths != null && this.calculatorTermMonths < 1) {
      this.calculatorError.set('INVESTMENTS.CALCULATOR.TERM_ERROR');
      return;
    }
    // P10-D07 (rest): the API refuses amounts outside the project's own minimum/maximum, so say so before the request.
    const project = this.project();
    if (project && this.calculatorAmount < project.minimumInvestment) {
      this.calculatorError.set('INVESTMENTS.CALCULATOR.BELOW_PROJECT_MIN');
      return;
    }
    if (project?.maximumInvestment != null && this.calculatorAmount > project.maximumInvestment) {
      this.calculatorError.set('INVESTMENTS.CALCULATOR.ABOVE_PROJECT_MAX');
      return;
    }

    this.calculatorLoading.set(true);
    this.calculatorError.set('');

    this.api.calculate(this.projectId, this.calculatorAmount, this.calculatorTermMonths).subscribe({
      next: result => {
        this.calculatorResult.set(result);
        this.calculatorLoading.set(false);
      },
      error: () => {
        this.calculatorError.set('INVESTMENTS.CALCULATOR.ERROR');
        this.calculatorLoading.set(false);
      }
    });
  }

  /** Interpolation values for whichever calculator error is showing. */
  calculatorErrorParams(): Record<string, string | number> {
    const project = this.project();
    return {
      maxAmount: new Intl.NumberFormat(uiNumberLocale(), { maximumFractionDigits: 0 }).format(this.calculatorMaxAmount),
      maxTerm: this.calculatorMaxTermMonths,
      minAmount: project ? this.formatAmount(project.minimumInvestment, project.currency) : '',
      projectMax: project?.maximumInvestment != null ? this.formatAmount(project.maximumInvestment, project.currency) : ''
    };
  }

  /** "Aleppo, Syria": the city in the visitor's language, then the country. */
  locationLine(city: string, countryCode: string | null): string {
    return [this.locations.city({ city }), this.countryName(countryCode)].filter(Boolean).join(listSeparator());
  }

  /** "SY" as "Syria" / "سوريا" / "Syrien" / "Suriye"; the code itself when the browser does not know it. */
  countryName(code: string | null | undefined): string {
    if (!code) return '';
    try {
      return new Intl.DisplayNames([currentUiLanguage() ?? 'ar'], { type: 'region' }).of(code.toUpperCase()) ?? code;
    } catch {
      return code;
    }
  }

  formatAmount(value: number, currency: string): string {
    try {
      return new Intl.NumberFormat(uiNumberLocale(), { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
    } catch {
      return `${value.toLocaleString('en')} ${currency}`;
    }
  }

  trackDocumentById(_: number, document: InvestmentDocument): string {
    return document.id;
  }

  trackUpdateById(_: number, update: InvestmentUpdateItem): string {
    return update.id;
  }
}
