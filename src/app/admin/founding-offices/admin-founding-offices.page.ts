import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime, distinctUntilChanged, Subject } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AdminFoundingOfficesService } from '../../core/api/admin-founding-offices.service';
import { apiErrorText } from '../../core/api/api-error-text';
import { LocationNamesService } from '../../core/api/location-names.service';
import { pickLocalizedName } from '../../core/api/lookups-api.service';
import { FoundingOfficeBadgeStatus } from '../../core/models/agency.model';
import {
  FoundingOfficeHistoryItem,
  FoundingOfficeListItem,
  FoundingOfficeProvince,
  FoundingOfficeProvinceDetail,
  FoundingOfficeSort,
  FoundingOfficeStatistics,
  FoundingOfficeEventType,
  FoundingProvinceSort
} from '../../core/models/founding-office.model';
import { LocalizedDatePipe } from '../../shared/pipes/localized-date.pipe';
import { ToastService } from '../../shared/services/toast.service';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { FoundingOfficeActionsComponent } from '../../shared/ui/founding-office-actions.component';
import { LoadingSpinnerComponent } from '../../shared/ui/loading-spinner.component';

/** Sentinel for the "unclassified" province filter option (offices with no governorate on record). */
export const UNCLASSIFIED_FILTER = 'none';

/**
 * «المكاتب المؤسسة»: 1) الإحصائيات العامة 2) التوزيع حسب المحافظة (بحث وفرز وتفاصيل) 3) المكاتب المؤسسة (تصفية
 * وترتيب وصفحات) 4) سجل العمليات 5) الأهداف الاسترشادية للمحافظات. كل رقم يأتي من الخادم، والمنح والسحب يحدّثان
 * الأقسام من الخادم دون إعادة تحميل الصفحة. الهدف تنبيه إداري فقط ولا يمنع منح أي مكتب. Role Admin على الخادم لكل نقطة.
 */
@Component({
  selector: 'app-admin-founding-offices-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule, FormsModule, RouterLink, TranslateModule, LocalizedDatePipe,
    EmptyStateComponent, LoadingSpinnerComponent, FoundingOfficeActionsComponent
  ],
  templateUrl: './admin-founding-offices.page.html',
  styleUrls: ['./admin-founding-offices.page.scss']
})
export class AdminFoundingOfficesPage implements OnInit {
  private readonly api = inject(AdminFoundingOfficesService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  readonly locations = inject(LocationNamesService);

  readonly pageSize = 20;
  readonly historyPageSize = 15;
  readonly sortOptions: FoundingOfficeSort[] = ['GrantedAtDesc', 'GrantedAtAsc', 'NameAsc'];
  readonly unclassifiedFilter = UNCLASSIFIED_FILTER;

  // The language is a signal so OnPush templates re-render when the visitor switches language.
  readonly lang = signal(this.translate.currentLang || this.translate.defaultLang || 'ar');

  // 1. statistics
  readonly stats = signal<FoundingOfficeStatistics | null>(null);
  readonly statsLoading = signal(false);
  readonly statsFailed = signal(false);

  // 2. provinces
  readonly provinces = signal<FoundingOfficeProvince[]>([]);
  readonly provincesLoading = signal(false);
  readonly provincesFailed = signal(false);
  readonly allProvinces = signal<FoundingOfficeProvince[]>([]);
  readonly provinceSort = signal<FoundingProvinceSort>('count');
  readonly provinceDescending = signal(true);
  provinceSearch = '';
  readonly detail = signal<FoundingOfficeProvinceDetail | null>(null);
  readonly detailLoading = signal(false);

  // 3. offices
  readonly offices = signal<FoundingOfficeListItem[]>([]);
  readonly officesTotal = signal(0);
  readonly officesPage = signal(1);
  readonly officesLoading = signal(false);
  readonly officesFailed = signal(false);
  readonly officesTotalPages = computed(() => Math.max(1, Math.ceil(this.officesTotal() / this.pageSize)));
  officeSearch = '';
  /** '' = all, 'none' = unclassified, otherwise a governorate id. */
  provinceFilter = '';
  districtFilter = '';
  statusFilter: FoundingOfficeBadgeStatus | '' = '';
  officeSort: FoundingOfficeSort = 'GrantedAtDesc';

  // 4. history
  readonly history = signal<FoundingOfficeHistoryItem[]>([]);
  readonly historyTotal = signal(0);
  readonly historyPage = signal(1);
  readonly historyLoading = signal(false);
  readonly historyFailed = signal(false);
  readonly historyTotalPages = computed(() => Math.max(1, Math.ceil(this.historyTotal() / this.historyPageSize)));
  historyType: FoundingOfficeEventType | '' = '';

  // 5. targets
  readonly targets = signal<FoundingOfficeProvince[]>([]);
  readonly targetsLoading = signal(false);
  readonly targetSaving = signal(false);
  targetProvinceId = '';
  targetValue: number | null = null;

  /** Provinces still below their target: the ones that need new offices. */
  readonly needRecruitment = computed(() => this.targets().filter(t => t.targetState === 'Below'));

  private readonly provinceSearch$ = new Subject<string>();
  private readonly officeSearch$ = new Subject<string>();
  private officesSeq = 0;
  private provincesSeq = 0;

  constructor() {
    this.translate.onLangChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(e => this.lang.set(e.lang));
  }

  ngOnInit(): void {
    this.provinceSearch$.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadProvinces());
    this.officeSearch$.pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => { this.officesPage.set(1); this.loadOffices(); });
    this.refreshAll();
  }

  /** After a grant, a withdrawal or a target change: everything is re-read from the server. */
  refreshAll(): void {
    this.loadStats();
    this.loadProvinces();
    this.loadAllProvinces();
    this.loadOffices();
    this.loadHistory();
    this.loadTargets();
    const open = this.detail()?.province.governorateId;
    if (open != null) this.loadDetail(open);
  }

  // ── names ──
  provinceName(p: { nameAr?: string | null; nameEn?: string | null; nameDe?: string | null; nameTr?: string | null; governorateId?: number | null }): string {
    if (p.governorateId == null) return this.translate.instant('FOUNDING.UNCLASSIFIED');
    return pickLocalizedName({ nameAr: p.nameAr ?? '', nameEn: p.nameEn ?? '', nameDe: p.nameDe, nameTr: p.nameTr }, this.lang());
  }

  districtName(d: { districtId: number | null; nameAr?: string | null; nameEn?: string | null; nameDe?: string | null; nameTr?: string | null }): string {
    if (d.districtId == null) return this.translate.instant('FOUNDING.NO_DISTRICT');
    return pickLocalizedName({ nameAr: d.nameAr ?? '', nameEn: d.nameEn ?? '', nameDe: d.nameDe, nameTr: d.nameTr }, this.lang());
  }

  // ── 1. statistics ──
  loadStats(): void {
    this.statsLoading.set(true);
    this.statsFailed.set(false);
    this.api.statistics().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: s => { this.stats.set(s); this.statsLoading.set(false); },
      error: () => { this.statsFailed.set(true); this.statsLoading.set(false); }
    });
  }

  // ── 2. provinces ──
  loadProvinces(): void {
    const seq = ++this.provincesSeq;
    this.provincesLoading.set(true);
    this.provincesFailed.set(false);
    this.api.provinces(this.provinceSearch, this.provinceSort(), this.provinceDescending())
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: rows => { if (seq !== this.provincesSeq) return; this.provinces.set(rows); this.provincesLoading.set(false); },
        error: () => { if (seq !== this.provincesSeq) return; this.provincesFailed.set(true); this.provincesLoading.set(false); }
      });
  }

  private loadAllProvinces(): void {
    this.api.provinces('', 'name', false).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: rows => this.allProvinces.set(rows.filter(r => r.governorateId != null)),
      error: () => undefined
    });
  }

  onProvinceSearch(value: string): void {
    this.provinceSearch$.next(value.trim());
    this.provinceSearch = value.trim();
  }

  sortProvinces(column: FoundingProvinceSort): void {
    if (this.provinceSort() === column) {
      this.provinceDescending.set(!this.provinceDescending());
    } else {
      this.provinceSort.set(column);
      this.provinceDescending.set(column !== 'name');
    }
    this.loadProvinces();
  }

  sortMark(column: FoundingProvinceSort): string {
    return this.provinceSort() === column ? (this.provinceDescending() ? '▼' : '▲') : '';
  }

  openProvince(p: FoundingOfficeProvince): void {
    if (p.governorateId == null) {
      this.filterByProvince(UNCLASSIFIED_FILTER);
      return;
    }
    this.loadDetail(p.governorateId);
    this.filterByProvince(String(p.governorateId));
  }

  closeDetail(): void {
    this.detail.set(null);
  }

  private loadDetail(governorateId: number): void {
    this.detailLoading.set(true);
    this.api.provinceDetail(governorateId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: d => { this.detail.set(d); this.detailLoading.set(false); },
      error: () => { this.detailLoading.set(false); }
    });
  }

  filterByDistrict(districtId: number | null): void {
    if (districtId == null) return;
    this.districtFilter = String(districtId);
    this.officesPage.set(1);
    this.loadOffices();
  }

  // ── 3. offices ──
  loadOffices(): void {
    const seq = ++this.officesSeq;
    this.officesLoading.set(true);
    this.officesFailed.set(false);
    const unclassified = this.provinceFilter === UNCLASSIFIED_FILTER;
    this.api.list({
      search: this.officeSearch,
      governorateId: !unclassified && this.provinceFilter ? Number(this.provinceFilter) : null,
      unclassified,
      districtId: this.districtFilter ? Number(this.districtFilter) : null,
      status: this.statusFilter,
      sort: this.officeSort,
      page: this.officesPage(),
      pageSize: this.pageSize
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        if (seq !== this.officesSeq) return;
        this.offices.set(result.items);
        this.officesTotal.set(result.totalCount);
        this.officesLoading.set(false);
      },
      error: () => {
        if (seq !== this.officesSeq) return;
        this.officesFailed.set(true);
        this.officesLoading.set(false);
      }
    });
  }

  onOfficeSearch(value: string): void {
    this.officeSearch = value.trim();
    this.officeSearch$.next(this.officeSearch);
  }

  onOfficeFilterChange(): void {
    this.officesPage.set(1);
    this.loadOffices();
  }

  filterByProvince(value: string): void {
    this.provinceFilter = value;
    this.districtFilter = '';
    this.officesPage.set(1);
    this.loadOffices();
    this.loadHistory(true);
  }

  onProvinceFilterChange(value: string): void {
    this.filterByProvince(value);
    if (value && value !== UNCLASSIFIED_FILTER) this.loadDetail(Number(value));
    else this.detail.set(null);
  }

  goToOfficesPage(page: number): void {
    this.officesPage.set(Math.min(Math.max(1, page), this.officesTotalPages()));
    this.loadOffices();
  }

  // ── 4. history ──
  loadHistory(resetPage = false): void {
    if (resetPage) this.historyPage.set(1);
    this.historyLoading.set(true);
    this.historyFailed.set(false);
    const unclassified = this.provinceFilter === UNCLASSIFIED_FILTER;
    this.api.history({
      type: this.historyType,
      governorateId: !unclassified && this.provinceFilter ? Number(this.provinceFilter) : null,
      page: this.historyPage(),
      pageSize: this.historyPageSize
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => { this.history.set(result.items); this.historyTotal.set(result.totalCount); this.historyLoading.set(false); },
      error: () => { this.historyFailed.set(true); this.historyLoading.set(false); }
    });
  }

  goToHistoryPage(page: number): void {
    this.historyPage.set(Math.min(Math.max(1, page), this.historyTotalPages()));
    this.loadHistory();
  }

  // ── 5. targets ──
  loadTargets(): void {
    this.targetsLoading.set(true);
    this.api.targets(false).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: rows => { this.targets.set(rows.filter(r => r.governorateId != null)); this.targetsLoading.set(false); },
      error: () => this.targetsLoading.set(false)
    });
  }

  editTarget(p: FoundingOfficeProvince): void {
    this.targetProvinceId = p.governorateId == null ? '' : String(p.governorateId);
    this.targetValue = p.targetCount;
  }

  canSaveTarget(): boolean {
    return !!this.targetProvinceId && Number.isInteger(this.targetValue) && (this.targetValue ?? 0) >= 1 && !this.targetSaving();
  }

  saveTarget(): void {
    if (!this.canSaveTarget()) return;
    this.targetSaving.set(true);
    this.api.setTarget(Number(this.targetProvinceId), this.targetValue as number)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => { this.targetSaving.set(false); this.toast.success(this.translate.instant('FOUNDING.TARGET_SAVED')); this.targetValue = null; this.targetProvinceId = ''; this.refreshAll(); },
        error: err => { this.targetSaving.set(false); this.toast.error(apiErrorText(err) ?? this.translate.instant('FOUNDING.SAVE_ERROR')); }
      });
  }

  cancelTarget(p: FoundingOfficeProvince): void {
    if (p.governorateId == null) return;
    this.api.cancelTarget(p.governorateId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { this.toast.success(this.translate.instant('FOUNDING.TARGET_CANCELLED')); this.refreshAll(); },
      error: err => this.toast.error(apiErrorText(err) ?? this.translate.instant('FOUNDING.SAVE_ERROR'))
    });
  }

  targetStateKey(state: string): string {
    return `FOUNDING.TARGET_STATE.${state.toUpperCase()}`;
  }

  trackByAgency(_: number, row: { agencyId: string }): string { return row.agencyId; }
  trackById(_: number, row: { id: string }): string { return row.id; }
  trackByProvince(_: number, row: { governorateId: number | null }): number { return row.governorateId ?? 0; }
}
