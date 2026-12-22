import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { LowerCasePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';

import { apiErrorText } from '../../../core/api/api-error-text';
import { LocationNamesService } from '../../../core/api/location-names.service';
import { LookupsApiService, PropertyTypeLookup, StructuredLocationLookup, pickLocalizedName } from '../../../core/api/lookups-api.service';
import { propertyTypeName } from '../../../core/i18n/lookup-names';
import { OfficeLeadsService } from '../../../core/api/office-leads.service';
import {
  LEAD_ASSIGNMENT_STATUSES, LeadAssignmentStatus, LeadKind, OfficeLeadListItem, LeadNotifyMode, OfficeLeadSettings, OfficeLeadStats
} from '../../../core/models/public-lead.model';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';
import { ToastService } from '../../../shared/services/toast.service';
import { EmptyStateComponent } from '../../../shared/ui/empty-state.component';
import { LoadingSpinnerComponent } from '../../../shared/ui/loading-spinner.component';

type Missing = 'no-office' | null;

/**
 * The office's inbox of public buy/rent requests: counters per status (they filter the list), filters, and the
 * office's own preferences and coverage areas. The server scopes every call to the caller's own office; nothing here
 * decides who may see what.
 */
@Component({
  selector: 'app-office-leads-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LowerCasePipe, FormsModule, RouterLink, TranslateModule, LocalizedDatePipe, EmptyStateComponent, LoadingSpinnerComponent],
  styleUrl: '../leads-shared.scss',
  template: `
    <section class="page" data-testid="office-leads-page">
      <header class="page-header">
        <h1>{{ 'LEADS.OFFICE.TITLE' | translate }}</h1>
        <p>{{ 'LEADS.OFFICE.SUBTITLE' | translate }}</p>
      </header>

      @if (missing() === 'no-office') {
        <app-empty-state icon="🏢" [title]="'LEADS.OFFICE.NO_OFFICE_TITLE' | translate" [message]="'LEADS.OFFICE.NO_OFFICE_TEXT' | translate" />
        <p><a class="btn btn--primary" routerLink="/my-agency">{{ 'LEADS.OFFICE.GO_TO_OFFICE' | translate }}</a></p>
      } @else {
        @if (settings()?.blocked) {
          <p class="error" role="alert" data-testid="office-blocked">⚠️ {{ 'LEADS.OFFICE.BLOCKED' | translate }}</p>
        }

        @if (stats(); as s) {
          <div class="chips" role="group" [attr.aria-label]="'LEADS.OFFICE.STATS' | translate" data-testid="office-stats">
            <button type="button" class="chip" [class.is-active]="status() === ''" (click)="setStatus('')"><strong>{{ s.total }}</strong><span>{{ 'LEADS.OFFICE.ALL' | translate }}</span></button>
            <button type="button" class="chip" [class.is-active]="status() === 'New'" (click)="setStatus('New')"><strong>{{ s.new }}</strong><span>{{ 'LEADS.STATUS.New' | translate }}</span></button>
            <button type="button" class="chip" [class.is-active]="status() === 'Viewed'" (click)="setStatus('Viewed')"><strong>{{ s.viewed }}</strong><span>{{ 'LEADS.STATUS.Viewed' | translate }}</span></button>
            <button type="button" class="chip" [class.is-active]="status() === 'Contacted'" (click)="setStatus('Contacted')"><strong>{{ s.contacted }}</strong><span>{{ 'LEADS.STATUS.Contacted' | translate }}</span></button>
            <button type="button" class="chip" [class.is-active]="status() === 'InProgress'" (click)="setStatus('InProgress')"><strong>{{ s.inProgress }}</strong><span>{{ 'LEADS.STATUS.InProgress' | translate }}</span></button>
            <button type="button" class="chip" [class.is-active]="status() === 'Completed'" (click)="setStatus('Completed')"><strong>{{ s.completed }}</strong><span>{{ 'LEADS.STATUS.Completed' | translate }}</span></button>
            <button type="button" class="chip" [class.is-active]="status() === 'ClosedNoResult'" (click)="setStatus('ClosedNoResult')"><strong>{{ s.closedNoResult }}</strong><span>{{ 'LEADS.STATUS.ClosedNoResult' | translate }}</span></button>
          </div>
        }

        <div class="filters">
          <input type="search" data-testid="office-leads-search" [ngModel]="search()" (ngModelChange)="onSearch($event)" [placeholder]="'LEADS.OFFICE.SEARCH' | translate" [attr.aria-label]="'LEADS.OFFICE.SEARCH' | translate" />
          <select [ngModel]="kind()" (ngModelChange)="setKind($event)" [attr.aria-label]="'LEADS.KIND_LABEL' | translate">
            <option value="">{{ 'LEADS.ALL_KINDS' | translate }}</option>
            <option value="Buy">{{ 'LEADS.KIND.Buy' | translate }}</option>
            <option value="Rent">{{ 'LEADS.KIND.Rent' | translate }}</option>
          </select>
          <select [ngModel]="governorateId()" (ngModelChange)="setGovernorate($event)" [attr.aria-label]="'LEADS.GOVERNORATE' | translate">
            <option [ngValue]="null">{{ 'LEADS.ALL_GOVERNORATES' | translate }}</option>
            @for (g of governorates(); track g.id) { <option [ngValue]="g.id">{{ govName(g) }}</option> }
          </select>
        </div>

        @if (loading()) { <app-loading-spinner [label]="'COMMON.LOADING' | translate" /> }
        @if (failed()) {
          <p class="error" role="alert">{{ 'LEADS.LOAD_ERROR' | translate }} <button type="button" class="link-btn" (click)="load()">{{ 'COMMON.RETRY' | translate }}</button></p>
        }
        @if (!loading() && !failed() && items().length === 0) {
          <app-empty-state icon="📭" [title]="'LEADS.OFFICE.EMPTY_TITLE' | translate" [message]="'LEADS.OFFICE.EMPTY_TEXT' | translate" />
        }

        <div class="rows">
          @for (l of items(); track l.assignmentId) {
            <a class="row" [class.is-new]="l.status === 'New'" [routerLink]="['/my-agency/leads', l.assignmentId]" data-testid="office-lead-row">
              <div class="row__main">
                <span class="row__ref" dir="ltr">{{ l.referenceCode }}</span>
                <span class="badge badge--{{ l.kind | lowercase }}">{{ 'LEADS.KIND.' + l.kind | translate }}</span>
                <p class="row__name">{{ l.customerName }}</p>
                <div class="meta">
                  @if (propertyTypeName(l)) { <span data-testid="office-lead-type">{{ propertyTypeName(l) }}</span> }
                  <span>{{ place(l) }}</span>
                  @if (l.budgetMin != null || l.budgetMax != null) { <span dir="ltr">{{ budget(l) }}</span> }
                  <span>{{ l.receivedAt | localDate: 'medium' }}</span>
                </div>
                @if (l.detailsPreview) { <p class="meta" style="margin:.25rem 0 0;overflow-wrap:anywhere" data-testid="office-lead-details">{{ l.detailsPreview }}</p> }
              </div>
              <span class="badge badge--{{ l.status | lowercase }}">{{ 'LEADS.STATUS.' + l.status | translate }}</span>
            </a>
          }
        </div>

        @if (totalPages() > 1) {
          <div class="pagination">
            <button type="button" [disabled]="page() <= 1" (click)="goTo(page() - 1)" [attr.aria-label]="'COMMON.PREVIOUS' | translate">‹</button>
            <span>{{ page() }} / {{ totalPages() }}</span>
            <button type="button" [disabled]="page() >= totalPages()" (click)="goTo(page() + 1)" [attr.aria-label]="'COMMON.NEXT' | translate">›</button>
          </div>
        }

        @if (settings(); as st) {
          <details class="card" data-testid="office-lead-settings" style="margin-top:1.5rem">
            <summary><strong>{{ 'LEADS.OFFICE.SETTINGS' | translate }}</strong></summary>
            <p class="meta">{{ 'LEADS.OFFICE.SETTINGS_HELP' | translate }}</p>
            <div class="actions">
              <label><input type="checkbox" [checked]="st.acceptsBuy" (change)="togglePref('buy', $any($event.target).checked)" /> {{ 'LEADS.OFFICE.ACCEPTS_BUY' | translate }}</label>
              <label><input type="checkbox" [checked]="st.acceptsRent" (change)="togglePref('rent', $any($event.target).checked)" /> {{ 'LEADS.OFFICE.ACCEPTS_RENT' | translate }}</label>
            </div>

            @if (st.notifyMode) {
              <fieldset class="notify" data-testid="office-notify-mode" style="margin-top:1rem;border:0;padding:0">
                <legend><strong>{{ 'LEADS.OFFICE.NOTIFY_TITLE' | translate }}</strong></legend>
                <label><input type="radio" name="notify-mode" [checked]="st.notifyMode === 'AllAuthorizedMembers'" (change)="setNotifyMode('AllAuthorizedMembers')" data-testid="notify-all" /> {{ 'LEADS.OFFICE.NOTIFY_ALL' | translate }}</label>
                <label><input type="radio" name="notify-mode" [checked]="st.notifyMode === 'OwnerOnly'" (change)="setNotifyMode('OwnerOnly')" data-testid="notify-owner" /> {{ 'LEADS.OFFICE.NOTIFY_OWNER' | translate }}</label>
                <p class="meta">{{ 'LEADS.OFFICE.NOTIFY_HELP' | translate }}</p>
                @if (st.notifyRecipientCount != null) {
                  <p class="meta" data-testid="notify-count">{{ 'LEADS.OFFICE.NOTIFY_COUNT' | translate: { count: st.notifyRecipientCount } }}</p>
                }
                @if (st.notifyRecipientsCapped) {
                  <p class="meta" role="status" data-testid="notify-capped">{{ 'LEADS.OFFICE.NOTIFY_CAPPED' | translate }}</p>
                }
              </fieldset>
            }

            <h2 style="margin-top:1rem">{{ 'LEADS.OFFICE.COVERAGE' | translate }}</h2>
            <p class="meta">{{ 'LEADS.OFFICE.COVERAGE_HELP' | translate }}</p>
            <ul class="notes">
              @for (c of st.coverage; track c.id) {
                <li class="actions" style="justify-content:space-between;align-items:center">
                  <span>{{ coverageLabel(c.governorateId, c.districtId) }}</span>
                  <button type="button" class="btn btn--outline" (click)="removeCoverage(c.id)">{{ 'COMMON.DELETE' | translate }}</button>
                </li>
              }
            </ul>
            <div class="filters" style="margin-top:.8rem">
              <select [ngModel]="newGov()" (ngModelChange)="onNewGov($event)" [attr.aria-label]="'LEADS.GOVERNORATE' | translate" data-testid="coverage-gov">
                <option [ngValue]="null">{{ 'LEADS.OFFICE.SELECT_GOVERNORATE' | translate }}</option>
                @for (g of governorates(); track g.id) { <option [ngValue]="g.id">{{ govName(g) }}</option> }
              </select>
              <select [ngModel]="newDistrict()" (ngModelChange)="newDistrict.set($event)" [attr.aria-label]="'LEADS.DISTRICT' | translate" [disabled]="districts().length === 0">
                <option [ngValue]="null">{{ 'LEADS.OFFICE.WHOLE_GOVERNORATE' | translate }}</option>
                @for (d of districts(); track d.id) { <option [ngValue]="d.id">{{ govName(d) }}</option> }
              </select>
              <button type="button" class="btn btn--primary" [disabled]="!newGov() || savingCoverage()" (click)="addCoverage()" data-testid="coverage-add">{{ 'LEADS.OFFICE.ADD_COVERAGE' | translate }}</button>
            </div>
          </details>
        }
      }
    </section>
  `
})
export class OfficeLeadsPage implements OnInit {
  private readonly api = inject(OfficeLeadsService);
  private readonly lookups = inject(LookupsApiService);
  private readonly names = inject(LocationNamesService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly pageSize = 20;
  readonly items = signal<OfficeLeadListItem[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly stats = signal<OfficeLeadStats | null>(null);
  readonly settings = signal<OfficeLeadSettings | null>(null);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly missing = signal<Missing>(null);
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize)));

  readonly status = signal<LeadAssignmentStatus | ''>('');
  readonly kind = signal<LeadKind | ''>('');
  readonly governorateId = signal<number | null>(null);
  readonly search = signal('');
  readonly governorates = signal<StructuredLocationLookup[]>([]);
  readonly districts = signal<StructuredLocationLookup[]>([]);
  readonly newGov = signal<number | null>(null);
  readonly newDistrict = signal<number | null>(null);
  readonly savingCoverage = signal(false);
  readonly statuses = LEAD_ASSIGNMENT_STATUSES;

  private readonly search$ = new Subject<string>();
  private readonly lang = signal(this.translate.currentLang || 'ar');
  private readonly propertyTypes = signal<PropertyTypeLookup[]>([]);
  private allDistricts = new Map<number, StructuredLocationLookup[]>();

  constructor() {
    this.translate.onLangChange.pipe(takeUntilDestroyed()).subscribe(e => this.lang.set(e.lang));
    this.search$.pipe(debounceTime(350), distinctUntilChanged(), takeUntilDestroyed()).subscribe(value => { this.search.set(value); this.page.set(1); this.load(); });
  }

  ngOnInit(): void {
    this.lookups.getPropertyTypeCatalog().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: t => this.propertyTypes.set(t), error: () => this.propertyTypes.set([]) });
    this.lookups.getGovernorates().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: g => this.governorates.set(g), error: () => this.governorates.set([]) });
    this.loadStats();
    this.loadSettings();
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.api.list({ status: this.status(), kind: this.kind(), governorateId: this.governorateId(), search: this.search(), page: this.page(), pageSize: this.pageSize })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: result => { this.items.set(result.items); this.total.set(result.totalCount); this.loading.set(false); },
        error: err => { this.loading.set(false); this.handleLoadError(err); }
      });
  }

  private loadStats(): void {
    this.api.stats().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: s => this.stats.set(s), error: () => this.stats.set(null) });
  }

  private loadSettings(): void {
    this.api.settings().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: s => this.settings.set(s), error: () => this.settings.set(null) });
  }

  private handleLoadError(err: unknown): void {
    // An account without an office has no inbox: say so instead of showing a failure.
    if (err instanceof HttpErrorResponse && (err.status === 403 || err.status === 404)) this.missing.set('no-office');
    else this.failed.set(true);
  }

  setStatus(s: LeadAssignmentStatus | ''): void { this.status.set(s); this.page.set(1); this.load(); }
  setKind(k: LeadKind | ''): void { this.kind.set(k); this.page.set(1); this.load(); }
  setGovernorate(id: number | null): void { this.governorateId.set(id); this.page.set(1); this.load(); }
  onSearch(value: string): void { this.search$.next(value ?? ''); }
  goTo(p: number): void { this.page.set(Math.min(Math.max(1, p), this.totalPages())); this.load(); }

  govName(item: StructuredLocationLookup): string { return pickLocalizedName(item, this.lang()); }
  place(l: OfficeLeadListItem): string {
    return [this.names.region({ districtId: l.districtId, governorateId: l.governorateId }), this.names.city({ governorateId: l.governorateId })].filter(Boolean).join('، ');
  }
  propertyTypeName(l: OfficeLeadListItem): string {
    const t = this.propertyTypes().find(x => x.id === l.propertyTypeId);
    return t ? propertyTypeName(this.translate, t, this.lang()) : '';
  }
  budget(l: OfficeLeadListItem): string {
    const parts = [l.budgetMin, l.budgetMax].map(v => (v == null ? null : new Intl.NumberFormat('en').format(v)));
    return `${parts.filter(Boolean).join(' – ')} ${l.currencyCode ?? ''}`.trim();
  }
  coverageLabel(governorateId: number, districtId: number | null): string {
    const gov = this.names.city({ governorateId });
    const dist = districtId ? this.names.region({ districtId, governorateId }) : this.translate.instant('LEADS.OFFICE.WHOLE_GOVERNORATE');
    return `${gov} · ${dist}`;
  }

  togglePref(which: 'buy' | 'rent', checked: boolean): void {
    const st = this.settings();
    if (!st) return;
    const buy = which === 'buy' ? checked : st.acceptsBuy;
    const rent = which === 'rent' ? checked : st.acceptsRent;
    this.api.updatePreferences(buy, rent).subscribe({ next: s => this.settings.set(s), error: err => this.fail(err) });
  }

  setNotifyMode(mode: LeadNotifyMode): void {
    const st = this.settings();
    if (!st || st.notifyMode === mode) return;
    this.api.updatePreferences(st.acceptsBuy, st.acceptsRent, mode).subscribe({ next: s => this.settings.set(s), error: err => this.fail(err) });
  }

  onNewGov(id: number | null): void {
    this.newGov.set(id);
    this.newDistrict.set(null);
    this.districts.set([]);
    if (!id) return;
    const cached = this.allDistricts.get(id);
    if (cached) { this.districts.set(cached); return; }
    this.lookups.getDistricts(id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: d => { this.allDistricts.set(id, d); this.districts.set(d); }, error: () => this.districts.set([]) });
  }

  addCoverage(): void {
    const gov = this.newGov();
    if (!gov) return;
    this.savingCoverage.set(true);
    this.api.addCoverage(gov, this.newDistrict()).subscribe({
      next: () => { this.savingCoverage.set(false); this.loadSettings(); },
      error: err => { this.savingCoverage.set(false); this.fail(err); }
    });
  }

  removeCoverage(id: string): void {
    this.api.removeCoverage(id).subscribe({ next: () => this.loadSettings(), error: err => this.fail(err) });
  }

  private fail(err: unknown): void {
    this.toast.error(apiErrorText(err) ?? this.translate.instant('LEADS.SAVE_ERROR'));
  }
}
