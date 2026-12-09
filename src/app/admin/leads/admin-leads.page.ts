import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { LowerCasePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';

import { AdminLeadsService } from '../../core/api/admin-leads.service';
import { apiErrorText } from '../../core/api/api-error-text';
import { LocationNamesService } from '../../core/api/location-names.service';
import { LookupsApiService, StructuredLocationLookup, pickLocalizedName } from '../../core/api/lookups-api.service';
import { AdminLeadListItem, AdminLeadStats, AdminOfficeLeadPerformance, LeadKind, LeadStatus } from '../../core/models/public-lead.model';
import { LocalizedDatePipe } from '../../shared/pipes/localized-date.pipe';
import { ToastService } from '../../shared/services/toast.service';
import { EmptyStateComponent } from '../../shared/ui/empty-state.component';
import { LoadingSpinnerComponent } from '../../shared/ui/loading-spinner.component';

type Tab = 'requests' | 'offices' | 'stats';

/** Administrator overview of the public buy/rent requests: the list, per-office performance and response statistics. */
@Component({
  selector: 'app-admin-leads-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LowerCasePipe, FormsModule, RouterLink, TranslateModule, LocalizedDatePipe, EmptyStateComponent, LoadingSpinnerComponent],
  styleUrl: '../../features/leads/leads-shared.scss',
  template: `
    <section class="page" data-testid="admin-leads-page">
      <header class="page-header">
        <h1>{{ 'LEADS.ADMIN.TITLE' | translate }}</h1>
        <p>{{ 'LEADS.ADMIN.SUBTITLE' | translate }}</p>
      </header>

      <div class="tabs" role="tablist">
        <button type="button" role="tab" class="tab" [class.is-active]="tab() === 'requests'" [attr.aria-selected]="tab() === 'requests'" (click)="setTab('requests')" data-testid="tab-requests">{{ 'LEADS.ADMIN.TAB_REQUESTS' | translate }}</button>
        <button type="button" role="tab" class="tab" [class.is-active]="tab() === 'offices'" [attr.aria-selected]="tab() === 'offices'" (click)="setTab('offices')" data-testid="tab-offices">{{ 'LEADS.ADMIN.TAB_OFFICES' | translate }}</button>
        <button type="button" role="tab" class="tab" [class.is-active]="tab() === 'stats'" [attr.aria-selected]="tab() === 'stats'" (click)="setTab('stats')" data-testid="tab-stats">{{ 'LEADS.ADMIN.TAB_STATS' | translate }}</button>
      </div>

      @if (loading()) { <app-loading-spinner [label]="'COMMON.LOADING' | translate" /> }
      @if (failed()) {
        <p class="error" role="alert">{{ 'LEADS.LOAD_ERROR' | translate }} <button type="button" class="link-btn" (click)="reload()">{{ 'COMMON.RETRY' | translate }}</button></p>
      }

      @switch (tab()) {
        @case ('requests') {
          <div class="filters">
            <input type="search" [ngModel]="reference()" (ngModelChange)="onReference($event)" [placeholder]="'LEADS.ADMIN.REFERENCE' | translate" [attr.aria-label]="'LEADS.ADMIN.REFERENCE' | translate" dir="ltr" data-testid="admin-leads-reference" />
            <select [ngModel]="kind()" (ngModelChange)="kind.set($event); applyFilters()" [attr.aria-label]="'LEADS.KIND_LABEL' | translate">
              <option value="">{{ 'LEADS.ALL_KINDS' | translate }}</option>
              <option value="Buy">{{ 'LEADS.KIND.Buy' | translate }}</option>
              <option value="Rent">{{ 'LEADS.KIND.Rent' | translate }}</option>
            </select>
            <select [ngModel]="status()" (ngModelChange)="status.set($event); applyFilters()" [attr.aria-label]="'LEADS.ADMIN.STATUS' | translate">
              <option value="">{{ 'LEADS.ADMIN.ALL_STATUSES' | translate }}</option>
              <option value="Received">{{ 'LEADS.MAIN_STATUS.Received' | translate }}</option>
              <option value="Distributed">{{ 'LEADS.MAIN_STATUS.Distributed' | translate }}</option>
              <option value="NoEligibleOffice">{{ 'LEADS.MAIN_STATUS.NoEligibleOffice' | translate }}</option>
            </select>
            <select [ngModel]="governorateId()" (ngModelChange)="governorateId.set($event); applyFilters()" [attr.aria-label]="'LEADS.GOVERNORATE' | translate">
              <option [ngValue]="null">{{ 'LEADS.ALL_GOVERNORATES' | translate }}</option>
              @for (g of governorates(); track g.id) { <option [ngValue]="g.id">{{ govName(g) }}</option> }
            </select>
            <label><input type="checkbox" [ngModel]="unhandled()" (ngModelChange)="unhandled.set($event); applyFilters()" data-testid="admin-leads-unhandled" /> {{ 'LEADS.ADMIN.UNHANDLED_ONLY' | translate }}</label>
          </div>

          @if (!loading() && !failed() && leads().length === 0) {
            <app-empty-state icon="📭" [title]="'LEADS.ADMIN.EMPTY_TITLE' | translate" [message]="'LEADS.ADMIN.EMPTY_TEXT' | translate" />
          }
          <div class="rows">
            @for (l of leads(); track l.leadId) {
              <a class="row" [routerLink]="['/admin/leads', l.leadId]" data-testid="admin-lead-row">
                <div class="row__main">
                  <span class="row__ref" dir="ltr">{{ l.referenceCode }}</span>
                  <span class="badge badge--{{ l.kind | lowercase }}">{{ 'LEADS.KIND.' + l.kind | translate }}</span>
                  @if (l.isAccountRequest) { <span class="badge">{{ 'LEADS.ACCOUNT_REQUEST' | translate }}</span> }
                  @if (l.isUnhandled) { <span class="badge badge--new">{{ 'LEADS.ADMIN.UNHANDLED' | translate }}</span> }
                  @if (l.lifecycleState) { <span class="badge" data-testid="lead-lifecycle">{{ 'LEADS.LIFECYCLE.' + l.lifecycleState | translate }}</span> }
                  @if (l.responseOverdue) { <span class="badge badge--new" data-testid="lead-overdue">{{ 'LEADS.ADMIN.OVERDUE' | translate }}</span> }
                  <p class="row__name">{{ l.customerName }} · <span dir="ltr">{{ l.phone }}</span></p>
                  <div class="meta">
                    <span>{{ place(l) }}</span>
                    <span>{{ 'LEADS.ADMIN.OFFICES_COUNT' | translate: { count: l.officesCount, viewed: l.viewedCount, contacted: l.contactedCount } }}</span>
                    <span>{{ l.createdAt | localDate: 'medium' }}</span>
                  </div>
                </div>
                <span class="badge badge--{{ l.status | lowercase }}">{{ 'LEADS.MAIN_STATUS.' + l.status | translate }}</span>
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
        }

        @case ('offices') {
          <div class="filters">
            <input type="search" [ngModel]="officeSearch()" (ngModelChange)="onOfficeSearch($event)" [placeholder]="'LEADS.ADMIN.OFFICE_SEARCH' | translate" [attr.aria-label]="'LEADS.ADMIN.OFFICE_SEARCH' | translate" />
            <label><input type="checkbox" [ngModel]="blockedOnly()" (ngModelChange)="blockedOnly.set($event); loadOffices()" /> {{ 'LEADS.ADMIN.BLOCKED_ONLY' | translate }}</label>
          </div>
          <div class="table-wrap">
            <table class="table" data-testid="admin-offices-table">
              <thead><tr>
                <th>{{ 'LEADS.ADMIN.OFFICE' | translate }}</th><th>{{ 'LEADS.ADMIN.ASSIGNED' | translate }}</th><th>{{ 'LEADS.STATUS.Viewed' | translate }}</th>
                <th>{{ 'LEADS.STATUS.Contacted' | translate }}</th><th>{{ 'LEADS.STATUS.Completed' | translate }}</th><th>{{ 'LEADS.ADMIN.CONTACT_RATE' | translate }}</th>
                <th>{{ 'LEADS.ADMIN.AVG_RESPONSE' | translate }}</th><th></th>
              </tr></thead>
              <tbody>
                @for (o of offices(); track o.agencyId) {
                  <tr>
                    <td>{{ o.agencyName }}@if (o.blocked) { <span class="badge badge--new" title="{{ o.blockedReason }}">{{ 'LEADS.ADMIN.BLOCKED' | translate }}</span> }</td>
                    <td>{{ o.assigned }}</td><td>{{ o.viewed }}</td><td>{{ o.contacted }}</td><td>{{ o.completed }}</td>
                    <td>{{ pct(o.contactRate) }}</td><td>{{ minutes(o.avgFirstContactMinutes) }}</td>
                    <td>
                      @if (o.blocked) {
                        <button type="button" class="btn btn--outline" (click)="unblock(o)">{{ 'LEADS.ADMIN.UNBLOCK' | translate }}</button>
                      } @else if (blocking()?.agencyId === o.agencyId) {
                        <div class="field">
                          <textarea rows="2" maxlength="500" [ngModel]="blockReason()" (ngModelChange)="blockReason.set($event)" [placeholder]="'LEADS.ADMIN.BLOCK_REASON' | translate" data-testid="block-reason"></textarea>
                          <div class="actions">
                            <button type="button" class="btn btn--danger" [disabled]="!blockReason().trim()" (click)="confirmBlock(o)" data-testid="block-confirm">{{ 'LEADS.ADMIN.BLOCK' | translate }}</button>
                            <button type="button" class="btn btn--outline" (click)="blocking.set(null)">{{ 'COMMON.CANCEL' | translate }}</button>
                          </div>
                        </div>
                      } @else {
                        <button type="button" class="btn btn--outline" (click)="startBlock(o)" data-testid="block-start">{{ 'LEADS.ADMIN.BLOCK' | translate }}</button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (!loading() && offices().length === 0) { <app-empty-state icon="🏢" [title]="'LEADS.ADMIN.NO_OFFICES' | translate" [message]="''" /> }
        }

        @case ('stats') {
          <div class="filters">
            <select [ngModel]="days()" (ngModelChange)="days.set(+$event); loadStats()" [attr.aria-label]="'LEADS.ADMIN.PERIOD' | translate">
              <option [ngValue]="7">{{ 'LEADS.ADMIN.DAYS' | translate: { n: 7 } }}</option>
              <option [ngValue]="30">{{ 'LEADS.ADMIN.DAYS' | translate: { n: 30 } }}</option>
              <option [ngValue]="90">{{ 'LEADS.ADMIN.DAYS' | translate: { n: 90 } }}</option>
            </select>
          </div>
          @if (stats(); as s) {
            <div class="chips" data-testid="admin-stats">
              <div class="stat"><strong>{{ s.totalLeads }}</strong><span>{{ 'LEADS.ADMIN.S_TOTAL' | translate }}</span></div>
              <div class="stat"><strong>{{ s.buyLeads }}</strong><span>{{ 'LEADS.KIND.Buy' | translate }}</span></div>
              <div class="stat"><strong>{{ s.rentLeads }}</strong><span>{{ 'LEADS.KIND.Rent' | translate }}</span></div>
              <div class="stat"><strong>{{ s.anonymousLeads }}</strong><span>{{ 'LEADS.ADMIN.S_ANON' | translate }}</span></div>
              <div class="stat"><strong>{{ s.accountLeads }}</strong><span>{{ 'LEADS.ADMIN.S_ACCOUNT' | translate }}</span></div>
              <div class="stat"><strong>{{ s.noEligibleOffice }}</strong><span>{{ 'LEADS.MAIN_STATUS.NoEligibleOffice' | translate }}</span></div>
              <div class="stat"><strong>{{ s.unhandled }}</strong><span>{{ 'LEADS.ADMIN.UNHANDLED' | translate }}</span></div>
              <div class="stat"><strong>{{ pct(s.viewRate) }}</strong><span>{{ 'LEADS.ADMIN.VIEW_RATE' | translate }}</span></div>
              <div class="stat"><strong>{{ pct(s.contactRate) }}</strong><span>{{ 'LEADS.ADMIN.CONTACT_RATE' | translate }}</span></div>
              <div class="stat"><strong>{{ minutes(s.avgFirstContactMinutes) }}</strong><span>{{ 'LEADS.ADMIN.AVG_RESPONSE' | translate }}</span></div>
            </div>
            @if (s.byGovernorate.length > 0) {
              <div class="card"><h2>{{ 'LEADS.ADMIN.BY_GOVERNORATE' | translate }}</h2>
                <ul class="notes">@for (g of s.byGovernorate; track g.governorateId) { <li>{{ governorateName(g.governorateId) }}: <strong>{{ g.count }}</strong></li> }</ul>
              </div>
            }
          }
        }
      }
    </section>
  `
})
export class AdminLeadsPage implements OnInit {
  private readonly api = inject(AdminLeadsService);
  private readonly lookups = inject(LookupsApiService);
  private readonly names = inject(LocationNamesService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly pageSize = 20;
  readonly tab = signal<Tab>('requests');
  readonly loading = signal(false);
  readonly failed = signal(false);

  readonly leads = signal<AdminLeadListItem[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize)));
  readonly reference = signal('');
  readonly kind = signal<LeadKind | ''>('');
  readonly status = signal<LeadStatus | ''>('');
  readonly governorateId = signal<number | null>(null);
  readonly unhandled = signal(false);
  readonly governorates = signal<StructuredLocationLookup[]>([]);

  readonly offices = signal<AdminOfficeLeadPerformance[]>([]);
  readonly officeSearch = signal('');
  readonly blockedOnly = signal(false);
  readonly blocking = signal<AdminOfficeLeadPerformance | null>(null);
  readonly blockReason = signal('');

  readonly stats = signal<AdminLeadStats | null>(null);
  readonly days = signal(30);

  private readonly lang = signal(this.translate.currentLang || 'ar');
  private readonly reference$ = new Subject<string>();
  private readonly officeSearch$ = new Subject<string>();

  constructor() {
    this.translate.onLangChange.pipe(takeUntilDestroyed()).subscribe(e => this.lang.set(e.lang));
    this.reference$.pipe(debounceTime(350), distinctUntilChanged(), takeUntilDestroyed()).subscribe(v => { this.reference.set(v); this.applyFilters(); });
    this.officeSearch$.pipe(debounceTime(350), distinctUntilChanged(), takeUntilDestroyed()).subscribe(v => { this.officeSearch.set(v); this.loadOffices(); });
  }

  ngOnInit(): void {
    this.lookups.getGovernorates().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: g => this.governorates.set(g), error: () => this.governorates.set([]) });
    this.loadLeads();
  }

  setTab(t: Tab): void { this.tab.set(t); this.reload(); }

  reload(): void {
    if (this.tab() === 'requests') this.loadLeads();
    else if (this.tab() === 'offices') this.loadOffices();
    else this.loadStats();
  }

  onReference(v: string): void { this.reference$.next(v ?? ''); }
  onOfficeSearch(v: string): void { this.officeSearch$.next(v ?? ''); }
  applyFilters(): void { this.page.set(1); this.loadLeads(); }
  goTo(p: number): void { this.page.set(Math.min(Math.max(1, p), this.totalPages())); this.loadLeads(); }

  loadLeads(): void {
    this.begin();
    this.api.list({ reference: this.reference(), kind: this.kind(), status: this.status(), governorateId: this.governorateId(), unhandled: this.unhandled(), page: this.page(), pageSize: this.pageSize })
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: r => { this.leads.set(r.items); this.total.set(r.totalCount); this.loading.set(false); },
        error: () => this.end(true)
      });
  }

  loadOffices(): void {
    this.begin();
    this.api.offices(this.officeSearch(), this.blockedOnly()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: r => { this.offices.set(r.items); this.loading.set(false); }, error: () => this.end(true)
    });
  }

  loadStats(): void {
    this.begin();
    this.api.stats(this.days()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: s => { this.stats.set(s); this.loading.set(false); }, error: () => this.end(true) });
  }

  private begin(): void { this.loading.set(true); this.failed.set(false); }
  private end(failed: boolean): void { this.loading.set(false); this.failed.set(failed); }

  startBlock(o: AdminOfficeLeadPerformance): void { this.blockReason.set(''); this.blocking.set(o); }

  confirmBlock(o: AdminOfficeLeadPerformance): void {
    this.api.blockOffice(o.agencyId, this.blockReason().trim()).subscribe({
      next: () => { this.blocking.set(null); this.loadOffices(); }, error: err => this.fail(err)
    });
  }

  unblock(o: AdminOfficeLeadPerformance): void {
    this.api.unblockOffice(o.agencyId).subscribe({ next: () => this.loadOffices(), error: err => this.fail(err) });
  }

  govName(item: StructuredLocationLookup): string { return pickLocalizedName(item, this.lang()); }
  governorateName(id: number | null): string { return id ? this.names.city({ governorateId: id }) : '—'; }
  place(l: AdminLeadListItem): string {
    return [this.names.region({ districtId: l.districtId, governorateId: l.governorateId }), this.names.city({ governorateId: l.governorateId })].filter(Boolean).join('، ');
  }
  pct(v: number): string { return `${Math.round((v ?? 0) * 100)}%`; }
  minutes(v: number | null): string {
    if (v == null) return '—';
    return v >= 120 ? this.translate.instant('LEADS.ADMIN.HOURS', { n: Math.round(v / 60) }) : this.translate.instant('LEADS.ADMIN.MINUTES', { n: Math.round(v) });
  }

  private fail(err: unknown): void { this.toast.error(apiErrorText(err) ?? this.translate.instant('LEADS.SAVE_ERROR')); }
}
