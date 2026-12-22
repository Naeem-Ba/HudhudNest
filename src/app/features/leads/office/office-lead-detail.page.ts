import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { LowerCasePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { apiErrorText } from '../../../core/api/api-error-text';
import { LocationNamesService } from '../../../core/api/location-names.service';
import { LookupsApiService, PropertyTypeLookup, StructuredLocationLookup, pickLocalizedName } from '../../../core/api/lookups-api.service';
import { propertyTypeName } from '../../../core/i18n/lookup-names';
import { OfficeLeadsService } from '../../../core/api/office-leads.service';
import {
  LEAD_OUTCOMES, LEAD_SETTABLE_STATUSES, LeadAssignmentStatus, LeadContactOutcome, OfficeLeadDetail
} from '../../../core/models/public-lead.model';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';
import { ToastService } from '../../../shared/services/toast.service';
import { LoadingSpinnerComponent } from '../../../shared/ui/loading-spinner.component';

/** Digits only, for wa.me. The API stores E.164, so this is the number with its country code. */
export function whatsappUrl(phone: string): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}`;
}

/**
 * One request as the assigned office sees it: who, what, how to reach them, and the office's own work on it (status,
 * contact outcome, private notes). Opening it for the first time marks it as viewed on the server.
 */
@Component({
  selector: 'app-office-lead-detail-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LowerCasePipe, FormsModule, RouterLink, TranslateModule, LocalizedDatePipe, LoadingSpinnerComponent],
  styleUrl: '../leads-shared.scss',
  template: `
    <section class="page" data-testid="office-lead-detail">
      <p><a class="link-btn" routerLink="/my-agency/leads">‹ {{ 'LEADS.BACK' | translate }}</a></p>

      @if (loading()) { <app-loading-spinner [label]="'COMMON.LOADING' | translate" /> }
      @if (failed()) {
        <p class="error" role="alert">{{ 'LEADS.LOAD_ERROR' | translate }} <button type="button" class="link-btn" (click)="load()">{{ 'COMMON.RETRY' | translate }}</button></p>
      }

      @if (lead(); as l) {
        <header class="page-header">
          <h1><span dir="ltr">{{ l.referenceCode }}</span></h1>
          <p>
            <span class="badge badge--{{ l.kind | lowercase }}">{{ 'LEADS.KIND.' + l.kind | translate }}</span>
            <span class="badge badge--{{ l.status | lowercase }}" data-testid="lead-status">{{ 'LEADS.STATUS.' + l.status | translate }}</span>
            @if (l.isAccountRequest) { <span class="badge">{{ 'LEADS.ACCOUNT_REQUEST' | translate }}</span> }
          </p>
        </header>

        @if (l.leadClosed || l.status === 'LeadClosed') {
          <p class="card meta" role="status" data-testid="lead-closed">🔒 {{ 'LEADS.OFFICE_CLOSED.CLOSED' | translate }}</p>
        } @else if (l.maybeCompletedElsewhere) {
          <p class="card meta" role="status" data-testid="lead-maybe-elsewhere">ℹ️ {{ 'LEADS.OFFICE_CLOSED.ELSEWHERE' | translate }}</p>
        } @else if (l.awaitingCustomerConfirmation) {
          <p class="card meta" role="status" data-testid="lead-awaiting-customer">⏳ {{ 'LEADS.OFFICE_CLOSED.AWAITING' | translate }}</p>
        }

        <div class="card">
          <h2>{{ 'LEADS.DETAIL.CONTACT' | translate }}</h2>
          <dl class="grid">
            <div><dt>{{ 'LEADS.DETAIL.NAME' | translate }}</dt><dd>{{ l.customerName }}</dd></div>
            <div><dt>{{ 'LEADS.DETAIL.PHONE' | translate }}</dt><dd dir="ltr" data-testid="lead-phone">{{ l.phone }}</dd></div>
            <div><dt>{{ 'LEADS.DETAIL.PREFERRED' | translate }}</dt><dd>{{ 'LEADS.CONTACT.' + l.preferredContact | translate }}</dd></div>
            <div><dt>{{ 'LEADS.DETAIL.TIME' | translate }}</dt><dd>{{ 'LEADS.TIME.' + l.contactTime | translate }}</dd></div>
            @if (l.email) { <div><dt>{{ 'LEADS.DETAIL.EMAIL' | translate }}</dt><dd dir="ltr">{{ l.email }}</dd></div> }
          </dl>
          @if (l.personalDataErased) { <p class="meta" role="note" data-testid="lead-erased">🗑️ {{ 'LEADS.ERASED_NOTE' | translate }}</p> }
          @else {
          <div class="actions" style="margin-top:.9rem">
            <a class="btn btn--primary" [href]="'tel:' + l.phone" data-testid="lead-call">📞 {{ 'LEADS.DETAIL.CALL' | translate }}</a>
            <a class="btn btn--outline" [href]="whatsapp(l.phone)" target="_blank" rel="noopener noreferrer" data-testid="lead-whatsapp">💬 WhatsApp</a>
            <button type="button" class="btn btn--outline" (click)="copyPhone(l.phone)" data-testid="lead-copy">{{ (copied() ? 'LEADS.DETAIL.COPIED' : 'LEADS.DETAIL.COPY') | translate }}</button>
          </div>
          }
        </div>

        <div class="card">
          <h2>{{ 'LEADS.DETAIL.REQUEST' | translate }}</h2>
          <dl class="grid">
            <div><dt>{{ 'LEADS.DETAIL.PROPERTY_TYPE' | translate }}</dt><dd data-testid="lead-property-type">{{ propertyTypeName(l) || ('LEADS.DETAIL.NOT_SPECIFIED' | translate) }}</dd></div>
            <div><dt>{{ 'LEADS.DETAIL.PLACE' | translate }}</dt><dd data-testid="lead-place">{{ place(l) || '—' }}</dd></div>
            <div><dt>{{ 'LEADS.DETAIL.BUDGET' | translate }}</dt><dd dir="ltr">{{ budget(l) }}</dd></div>
            @if (l.personsCount) { <div><dt>{{ 'LEADS.DETAIL.PERSONS' | translate }}</dt><dd>{{ l.personsCount }}</dd></div> }
            @if (l.rentMonths) { <div><dt>{{ 'LEADS.DETAIL.MONTHS' | translate }}</dt><dd>{{ l.rentMonths }}</dd></div> }
            <div><dt>{{ 'LEADS.DETAIL.RECEIVED' | translate }}</dt><dd>{{ l.receivedAt | localDate: 'medium' }}</dd></div>
            <div><dt>{{ 'LEADS.DETAIL.COMPETING' | translate }}</dt><dd>{{ 'LEADS.DETAIL.COMPETING_COUNT' | translate: { count: l.otherOfficesCount } }}</dd></div>
          </dl>
          <h3 style="margin:.9rem 0 .25rem;font-size:1rem">{{ 'LEADS.DETAIL.WHAT_LOOKING' | translate }}</h3>
          @if (l.details) { <p style="margin:0;white-space:pre-wrap;overflow-wrap:anywhere" data-testid="lead-details">{{ l.details }}</p> }
          @else { <p class="meta" style="margin:0" data-testid="lead-details-empty">{{ 'LEADS.DETAIL.NO_DETAILS' | translate }}</p> }
          @if (l.property) {
            <p style="margin:.9rem 0 0"><a class="btn btn--outline" [routerLink]="['/properties', l.property.id]" target="_blank" data-testid="lead-property">🏠 {{ 'LEADS.DETAIL.OPEN_PROPERTY' | translate }}: {{ l.property.title }}</a></p>
          }
        </div>

        <div class="card">
          <h2>{{ 'LEADS.DETAIL.FOLLOW_UP' | translate }}</h2>
          @if (l.leadClosed || l.status === 'LeadClosed') {
            <p class="meta" data-testid="lead-readonly">{{ 'LEADS.OFFICE_CLOSED.READONLY' | translate }}</p>
          } @else {
          <div class="filters">
            <div class="field">
              <label for="lead-status-select">{{ 'LEADS.DETAIL.STATUS' | translate }}</label>
              <select id="lead-status-select" [ngModel]="newStatus()" (ngModelChange)="newStatus.set($event)" data-testid="lead-status-select">
                @for (s of settable; track s) { <option [value]="s">{{ 'LEADS.STATUS.' + s | translate }}</option> }
              </select>
            </div>
            <div class="field">
              <label for="lead-outcome-select">{{ 'LEADS.DETAIL.OUTCOME' | translate }}</label>
              <select id="lead-outcome-select" [ngModel]="outcome()" (ngModelChange)="outcome.set($event)">
                @for (o of outcomes; track o) { <option [value]="o">{{ 'LEADS.OUTCOME.' + o | translate }}</option> }
              </select>
            </div>
            <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="applyStatus()" data-testid="lead-apply-status">{{ 'LEADS.DETAIL.APPLY' | translate }}</button>
          </div>

          @if (l.status === 'Completed' || l.status === 'ClosedNoResult') { <p class="meta" data-testid="lead-reopen-hint">{{ 'LEADS.DETAIL.STATUS_HINT' | translate }}</p> }
          <div class="field" style="margin-top:.6rem">
            <label for="lead-note">{{ 'LEADS.DETAIL.NOTE' | translate }}</label>
            <textarea id="lead-note" rows="3" maxlength="2000" [ngModel]="note()" (ngModelChange)="note.set($event)" [placeholder]="'LEADS.DETAIL.NOTE_PH' | translate" data-testid="lead-note"></textarea>
            <small class="meta">{{ 'LEADS.DETAIL.NOTE_PRIVATE' | translate }}</small>
          </div>
          <p><button type="button" class="btn btn--outline" [disabled]="busy() || !note().trim()" (click)="saveNote()" data-testid="lead-add-note">{{ 'LEADS.DETAIL.ADD_NOTE' | translate }}</button></p>
          }

          @if (l.notes.length > 0) {
            <ul class="notes" data-testid="lead-notes">
              @for (n of l.notes; track n.id) {
                <li>{{ n.text }}<small>{{ 'LEADS.OUTCOME.' + n.outcome | translate }} · {{ n.createdAt | localDate: 'medium' }}</small></li>
              }
            </ul>
          }
          @if (l.history.length > 0) {
            <h2 style="margin-top:1rem">{{ 'LEADS.DETAIL.HISTORY' | translate }}</h2>
            <ul class="notes">
              @for (h of l.history; track h.at) {
                <li data-testid="lead-history-item">
                  @if (h.from === h.to) { <strong>{{ 'LEADS.STATUS.' + h.to | translate }}</strong> }
                  @else { <strong>{{ 'LEADS.DETAIL.HISTORY_CHANGE' | translate: { from: ('LEADS.STATUS.' + h.from | translate), to: ('LEADS.STATUS.' + h.to | translate) } }}</strong> }
                  @if (h.outcome && h.outcome !== 'None') { <span class="meta" style="display:block" data-testid="lead-history-outcome">{{ 'LEADS.DETAIL.HISTORY_OUTCOME' | translate }}: {{ 'LEADS.OUTCOME.' + h.outcome | translate }}</span> }
                  <small>{{ h.at | localDate: 'medium' }}</small>
                </li>
              }
            </ul>
          }
        </div>
      }
    </section>
  `
})
export class OfficeLeadDetailPage implements OnInit {
  private readonly api = inject(OfficeLeadsService);
  private readonly route = inject(ActivatedRoute);
  private readonly names = inject(LocationNamesService);
  private readonly lookups = inject(LookupsApiService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly settable = LEAD_SETTABLE_STATUSES;
  readonly outcomes = LEAD_OUTCOMES;
  readonly lead = signal<OfficeLeadDetail | null>(null);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly busy = signal(false);
  readonly copied = signal(false);
  private readonly propertyTypes = signal<PropertyTypeLookup[]>([]);
  private readonly neighborhoods = signal<StructuredLocationLookup[]>([]);
  private readonly lang = signal(this.translate.currentLang || this.translate.defaultLang || 'ar');
  readonly newStatus = signal<LeadAssignmentStatus>('Contacted');
  readonly outcome = signal<LeadContactOutcome>('None');
  readonly note = signal('');

  private id = '';

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id') ?? '';
    this.translate.onLangChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(e => this.lang.set(e.lang));
    this.lookups.getPropertyTypeCatalog().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: t => this.propertyTypes.set(t), error: () => this.propertyTypes.set([]) });
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.api.open(this.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: l => { this.lead.set(l); this.loading.set(false); this.loadNeighborhoods(l); },
      error: () => { this.loading.set(false); this.failed.set(true); }
    });
  }

  private loadNeighborhoods(l: OfficeLeadDetail): void {
    if (l.districtId == null || l.neighborhoodId == null) { this.neighborhoods.set([]); return; }
    this.lookups.getNeighborhoods(l.districtId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: list => this.neighborhoods.set(list), error: () => this.neighborhoods.set([])
    });
  }

  propertyTypeName(l: OfficeLeadDetail): string {
    const t = this.propertyTypes().find(x => x.id === l.propertyTypeId);
    return t ? propertyTypeName(this.translate, t, this.lang()) : '';
  }

  whatsapp(phone: string): string { return whatsappUrl(phone); }

  place(l: OfficeLeadDetail): string {
    const hood = this.neighborhoods().find(n => n.id === l.neighborhoodId);
    return [hood ? pickLocalizedName(hood, this.lang()) : '', this.names.region({ districtId: l.districtId, governorateId: l.governorateId }), this.names.city({ governorateId: l.governorateId })].filter(Boolean).join('، ');
  }

  budget(l: OfficeLeadDetail): string {
    if (l.budgetMin == null && l.budgetMax == null) return '—';
    const fmt = (v: number | null) => (v == null ? null : new Intl.NumberFormat('en').format(v));
    return `${[fmt(l.budgetMin), fmt(l.budgetMax)].filter(Boolean).join(' – ')} ${l.currencyCode ?? ''}`.trim();
  }

  async copyPhone(phone: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(phone);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch { this.toast.info(phone); }
  }

  applyStatus(): void {
    this.run(this.api.changeStatus(this.id, this.newStatus(), this.outcome()), () => this.outcome.set('None'));
  }

  saveNote(): void {
    this.run(this.api.addNote(this.id, this.note().trim(), this.outcome()), () => { this.note.set(''); this.outcome.set('None'); });
  }

  private run(call: ReturnType<OfficeLeadsService['changeStatus']>, done: () => void): void {
    this.busy.set(true);
    call.subscribe({
      next: l => { this.busy.set(false); this.lead.set(l); done(); },
      error: err => { this.busy.set(false); this.toast.error(apiErrorText(err) ?? this.translate.instant('LEADS.SAVE_ERROR')); }
    });
  }
}
