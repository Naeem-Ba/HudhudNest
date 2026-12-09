import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { LowerCasePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AdminLeadsService } from '../../core/api/admin-leads.service';
import { apiErrorText } from '../../core/api/api-error-text';
import { LocationNamesService } from '../../core/api/location-names.service';
import { AdminLeadDetail } from '../../core/models/public-lead.model';
import { LocalizedDatePipe } from '../../shared/pipes/localized-date.pipe';
import { ToastService } from '../../shared/services/toast.service';
import { LoadingSpinnerComponent } from '../../shared/ui/loading-spinner.component';

/** One request with every office that got it, and the administrator's tool to add more offices (redistribution). */
@Component({
  selector: 'app-admin-lead-detail-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LowerCasePipe, FormsModule, RouterLink, TranslateModule, LocalizedDatePipe, LoadingSpinnerComponent],
  styleUrl: '../../features/leads/leads-shared.scss',
  template: `
    <section class="page" data-testid="admin-lead-detail">
      <p><a class="link-btn" routerLink="/admin/leads">‹ {{ 'LEADS.BACK' | translate }}</a></p>
      @if (loading()) { <app-loading-spinner [label]="'COMMON.LOADING' | translate" /> }
      @if (failed()) { <p class="error" role="alert">{{ 'LEADS.LOAD_ERROR' | translate }} <button type="button" class="link-btn" (click)="load()">{{ 'COMMON.RETRY' | translate }}</button></p> }

      @if (lead(); as l) {
        <header class="page-header">
          <h1><span dir="ltr">{{ l.referenceCode }}</span></h1>
          <p>
            <span class="badge badge--{{ l.kind | lowercase }}">{{ 'LEADS.KIND.' + l.kind | translate }}</span>
            <span class="badge badge--{{ l.status | lowercase }}">{{ 'LEADS.MAIN_STATUS.' + l.status | translate }}</span>
            @if (l.isAccountRequest) { <span class="badge">{{ 'LEADS.ACCOUNT_REQUEST' | translate }}</span> }
          </p>
        </header>

        <div class="card">
          <h2>{{ 'LEADS.DETAIL.REQUEST' | translate }}</h2>
          <dl class="grid">
            <div><dt>{{ 'LEADS.DETAIL.NAME' | translate }}</dt><dd>{{ l.customerName }}</dd></div>
            <div><dt>{{ 'LEADS.DETAIL.PHONE' | translate }}</dt><dd dir="ltr">{{ l.phone }}</dd></div>
            <div><dt>{{ 'LEADS.DETAIL.PREFERRED' | translate }}</dt><dd>{{ 'LEADS.CONTACT.' + l.preferredContact | translate }}</dd></div>
            <div><dt>{{ 'LEADS.DETAIL.TIME' | translate }}</dt><dd>{{ 'LEADS.TIME.' + l.contactTime | translate }}</dd></div>
            @if (l.email) { <div><dt>{{ 'LEADS.DETAIL.EMAIL' | translate }}</dt><dd dir="ltr">{{ l.email }}</dd></div> }
            <div><dt>{{ 'LEADS.DETAIL.PLACE' | translate }}</dt><dd>{{ place(l) || '—' }}</dd></div>
            <div><dt>{{ 'LEADS.DETAIL.RECEIVED' | translate }}</dt><dd>{{ l.createdAt | localDate: 'medium' }}</dd></div>
            <div><dt>{{ 'LEADS.ADMIN.ROUNDS' | translate }}</dt><dd>{{ l.rounds }}</dd></div>
            <div><dt>{{ 'LEADS.ADMIN.MARKETING' | translate }}</dt><dd>{{ (l.marketingConsent ? 'LEADS.YES' : 'LEADS.NO') | translate }}</dd></div>
            @if (l.privacyPolicyVersion) { <div><dt>{{ 'LEADS.ADMIN.POLICY_VERSION' | translate }}</dt><dd dir="ltr">{{ l.privacyPolicyVersion }}</dd></div> }
          </dl>
          @if (l.personalDataErased) { <p class="meta" role="note" data-testid="lead-erased">🗑️ {{ 'LEADS.ERASED_NOTE' | translate }}</p> }
          @if (l.marketingConsent) {
            <p style="margin:.9rem 0 0"><button type="button" class="btn btn--outline" [disabled]="busy()" (click)="withdrawMarketing()" data-testid="withdraw-marketing">{{ 'LEADS.ADMIN.WITHDRAW_MARKETING' | translate }}</button></p>
          }
          @if (l.details) { <p style="margin:.9rem 0 0;white-space:pre-wrap;overflow-wrap:anywhere">{{ l.details }}</p> }
          @if (l.property) { <p style="margin:.9rem 0 0"><a class="btn btn--outline" [routerLink]="['/properties', l.property.id]" target="_blank">🏠 {{ l.property.title }}</a></p> }
        </div>

        @if (l.responseTargetAt !== undefined) {
          <div class="card" data-testid="lead-followup">
            <h2>{{ 'LEADS.ADMIN.FOLLOWUP_TITLE' | translate }}</h2>
            <dl class="grid">
              <div><dt>{{ 'LEADS.ADMIN.RESPONSE_TARGET' | translate }}</dt><dd>{{ l.responseTargetAt ? (l.responseTargetAt | localDate: 'medium') : '—' }}</dd></div>
              <div><dt>{{ 'LEADS.ADMIN.ESCALATION_ROUNDS' | translate }}</dt><dd>{{ l.escalationRounds ?? 0 }}</dd></div>
              @if (l.lastEscalationOutcome) {
                <div><dt>{{ 'LEADS.ADMIN.LAST_ESCALATION' | translate }}</dt><dd data-testid="lead-escalation-outcome">{{ 'LEADS.ADMIN.ESC.' + l.lastEscalationOutcome | translate }}</dd></div>
              }
              @if (l.unhandledSince) { <div><dt>{{ 'LEADS.ADMIN.UNHANDLED_SINCE' | translate }}</dt><dd>{{ l.unhandledSince | localDate: 'medium' }}</dd></div> }
              @if (l.customerFollowUpNoticeAt) { <div><dt>{{ 'LEADS.ADMIN.CUSTOMER_NOTICE' | translate }}</dt><dd>{{ l.customerFollowUpNoticeAt | localDate: 'medium' }}</dd></div> }
            </dl>
            @if (l.responseTargetBreachedAt) {
              <p class="meta" role="status" data-testid="lead-breached">⚠️ {{ 'LEADS.ADMIN.BREACHED' | translate: { date: (l.responseTargetBreachedAt | localDate: 'medium') } }}</p>
            }
          </div>
        }

        <div class="card">
          <h2>{{ 'LEADS.ADMIN.OFFICES_TITLE' | translate }}</h2>
          @if (l.offices.length === 0) { <p class="meta">{{ 'LEADS.ADMIN.NO_OFFICES_YET' | translate }}</p> }
          <div class="table-wrap">
            <table class="table" data-testid="admin-lead-offices">
              <thead><tr>
                <th>{{ 'LEADS.ADMIN.OFFICE' | translate }}</th><th>{{ 'LEADS.ADMIN.STATUS' | translate }}</th><th>{{ 'LEADS.ADMIN.MATCH' | translate }}</th>
                <th>{{ 'LEADS.ADMIN.ASSIGNED_AT' | translate }}</th><th>{{ 'LEADS.STATUS.Viewed' | translate }}</th><th>{{ 'LEADS.ADMIN.NOTIFIED' | translate }}</th>
              </tr></thead>
              <tbody>
                @for (o of l.offices; track o.assignmentId) {
                  <tr>
                    <td>{{ o.agencyName }}</td>
                    <td><span class="badge badge--{{ o.status | lowercase }}">{{ 'LEADS.STATUS.' + o.status | translate }}</span></td>
                    <td>{{ 'LEADS.MATCH.' + o.matchLevel | translate }} · #{{ o.rank }}</td>
                    <td>{{ o.assignedAt | localDate: 'short' }}</td>
                    <td>{{ o.viewedAt ? (o.viewedAt | localDate: 'short') : '—' }}</td>
                    <td>{{ o.notifiedAt ? (o.notifiedAt | localDate: 'short') : (o.notifyAttempts > 0 ? ('LEADS.ADMIN.NOTIFY_FAILED' | translate) : '—') }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h2>{{ 'LEADS.ADMIN.REDISTRIBUTE' | translate }}</h2>
          <p class="meta">{{ 'LEADS.ADMIN.REDISTRIBUTE_HELP' | translate }}</p>
          <div class="filters">
            <div class="field">
              <label for="extra-count">{{ 'LEADS.ADMIN.EXTRA_COUNT' | translate }}</label>
              <input id="extra-count" type="number" min="1" max="5" [ngModel]="extra()" (ngModelChange)="extra.set(+$event)" data-testid="extra-count" />
            </div>
            <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="redistribute()" data-testid="redistribute">{{ 'LEADS.ADMIN.REDISTRIBUTE_ACTION' | translate }}</button>
          </div>
          @if (message()) { <p role="status" data-testid="redistribute-result">{{ message() }}</p> }
        </div>
      }
    </section>
  `
})
export class AdminLeadDetailPage implements OnInit {
  private readonly api = inject(AdminLeadsService);
  private readonly route = inject(ActivatedRoute);
  private readonly names = inject(LocationNamesService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly lead = signal<AdminLeadDetail | null>(null);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly busy = signal(false);
  readonly extra = signal(2);
  readonly message = signal('');
  private id = '';

  ngOnInit(): void { this.id = this.route.snapshot.paramMap.get('id') ?? ''; this.load(); }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.api.detail(this.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: l => { this.lead.set(l); this.loading.set(false); }, error: () => { this.loading.set(false); this.failed.set(true); }
    });
  }

  place(l: AdminLeadDetail): string {
    return [this.names.region({ districtId: l.districtId, governorateId: l.governorateId }), this.names.city({ governorateId: l.governorateId })].filter(Boolean).join('، ');
  }

  withdrawMarketing(): void {
    this.busy.set(true);
    this.api.withdrawMarketing(this.id).subscribe({
      next: () => { this.busy.set(false); this.toast.success(this.translate.instant('LEADS.ADMIN.MARKETING_WITHDRAWN_DONE')); this.load(); },
      error: err => { this.busy.set(false); this.toast.error(apiErrorText(err) ?? this.translate.instant('LEADS.SAVE_ERROR')); }
    });
  }

  redistribute(): void {
    this.busy.set(true);
    this.message.set('');
    this.api.redistribute(this.id, { extraCount: this.extra() }).subscribe({
      next: r => {
        this.busy.set(false);
        this.message.set(this.translate.instant(r.added > 0 ? 'LEADS.ADMIN.REDISTRIBUTED' : 'LEADS.ADMIN.REDISTRIBUTED_NONE', { n: r.added }));
        this.load();
      },
      error: err => { this.busy.set(false); this.toast.error(apiErrorText(err) ?? this.translate.instant('LEADS.SAVE_ERROR')); }
    });
  }
}
