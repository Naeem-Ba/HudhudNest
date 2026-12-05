import {
  ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, Output, inject, signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AdminFoundingOfficesService } from '../../core/api/admin-founding-offices.service';
import { apiErrorText } from '../../core/api/api-error-text';
import { LocationNamesService } from '../../core/api/location-names.service';
import { FoundingOfficeBadgeStatus } from '../../core/models/agency.model';
import { FOUNDING_REASON_MAX_LENGTH, FoundingOfficeEligibility } from '../../core/models/founding-office.model';
import { ToastService } from '../services/toast.service';
import { ConfirmModalComponent } from './confirm-modal.component';

/**
 * أزرار «منح شارة مكتب مؤسس» و«سحب شارة المكتب المؤسس» مع نافذتي التأكيد. تُستعمل في صفحة إدارة المكاتب وفي
 * صفحة المكاتب المؤسسة. المنح: يعرض معلومات المكتب ومحافظته ومدينته وشروط الاعتماد من الخادم، وتنبيهًا إداريًا
 * (لا يمنع) عند تجاوز الهدف الاسترشادي. السحب: سبب إلزامي. كل القرار على الخادم؛ هنا واجهة فقط، وبعد النجاح يُصدر
 * `changed` لتُحدِّث الصفحة المضيفة أرقامها من الخادم.
 */
@Component({
  selector: 'app-founding-office-actions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, TranslateModule, ConfirmModalComponent],
  template: `
    <button *ngIf="status !== 'Active'" type="button" class="fo-btn fo-btn--gold" data-testid="founding-grant"
            (click)="openGrant()">
      {{ 'FOUNDING.GRANT' | translate }}
    </button>
    <button *ngIf="status === 'Active'" type="button" class="fo-btn fo-btn--danger" data-testid="founding-revoke"
            (click)="openRevoke()">
      {{ 'FOUNDING.REVOKE' | translate }}
    </button>

    <app-confirm-modal
      [open]="grantOpen()"
      [title]="'FOUNDING.GRANT_TITLE' | translate"
      [confirmLabel]="'FOUNDING.GRANT_CONFIRM' | translate"
      [confirmDisabled]="!canGrant()"
      [loading]="saving()"
      (confirmed)="grant()"
      (cancelled)="closeGrant()"
    >
      <p *ngIf="eligibilityLoading()" data-testid="founding-eligibility-loading">{{ 'COMMON.LOADING' | translate }}</p>
      <p class="fo-error" role="alert" *ngIf="eligibilityFailed()">{{ 'FOUNDING.ELIGIBILITY_ERROR' | translate }}</p>

      <div class="fo-form" *ngIf="eligibility() as e" data-testid="founding-eligibility">
        <p class="fo-preview">
          <strong><bdi>{{ e.name }}</bdi></strong><br />
          {{ 'FOUNDING.PROVINCE' | translate }}:
          <ng-container *ngIf="e.provinceKnown; else unclassified">{{ locations.city({ governorateId: e.governorateId }) }}</ng-container>
          <ng-template #unclassified><em>{{ 'FOUNDING.UNCLASSIFIED' | translate }}</em></ng-template><br />
          <ng-container *ngIf="e.districtId">{{ 'FOUNDING.DISTRICT' | translate }}: {{ locations.region({ governorateId: e.governorateId, districtId: e.districtId }) }}<br /></ng-container>
          <ng-container *ngIf="e.city">{{ 'FOUNDING.CITY_TEXT' | translate }}: <bdi>{{ e.city }}</bdi><br /></ng-container>
          {{ 'FOUNDING.VERIFICATION' | translate }}: {{ ('OFFICES.VERIFICATION.' + e.verificationStatus.toUpperCase()) | translate }}
        </p>

        <ul class="fo-blockers" *ngIf="e.blockers.length > 0" data-testid="founding-blockers">
          <li *ngFor="let b of e.blockers">{{ ('FOUNDING.BLOCKER.' + b) | translate }}</li>
        </ul>

        <p class="fo-warning" *ngIf="!e.provinceKnown" data-testid="founding-unclassified-warning">{{ 'FOUNDING.UNCLASSIFIED_WARNING' | translate }}</p>
        <p class="fo-warning" *ngIf="e.wouldExceedTarget" data-testid="founding-target-warning">
          {{ 'FOUNDING.TARGET_WARNING' | translate: { current: e.provinceCurrentCount, target: e.provinceTargetCount } }}
        </p>
        <p class="fo-hint">{{ 'FOUNDING.GRANT_HINT' | translate }}</p>
      </div>
    </app-confirm-modal>

    <app-confirm-modal
      [open]="revokeOpen()"
      [title]="'FOUNDING.REVOKE_TITLE' | translate"
      [confirmLabel]="'FOUNDING.REVOKE_CONFIRM' | translate"
      [confirmDisabled]="!canRevoke()"
      [danger]="true"
      [loading]="saving()"
      (confirmed)="revoke()"
      (cancelled)="closeRevoke()"
    >
      <div class="fo-form">
        <p class="fo-preview"><strong><bdi>{{ agencyName }}</bdi></strong><br />{{ 'FOUNDING.REVOKE_HINT' | translate }}</p>
        <textarea rows="3" data-testid="founding-revoke-reason" [attr.maxlength]="reasonMaxLength"
                  [placeholder]="'FOUNDING.REASON' | translate" [(ngModel)]="reason"></textarea>
      </div>
    </app-confirm-modal>
  `,
  styles: [`
    :host { display: inline-flex; }
    .fo-btn { border-radius: var(--r-sm); padding: .4rem .75rem; font-size: var(--text-sm); cursor: pointer; font-weight: 600; border: 1px solid var(--border); background: var(--surface); color: var(--text-strong); }
    .fo-btn--gold { background: var(--gold-soft); border-color: var(--gold); color: var(--gold-text); }
    .fo-btn--danger { border-color: var(--danger-text); color: var(--danger-text); }
    .fo-form { display: flex; flex-direction: column; gap: .7rem; }
    .fo-form textarea { border: 1px solid var(--border); border-radius: var(--r-sm); padding: .5rem .6rem; font: inherit; font-size: 16px; background: var(--surface); color: var(--text-strong); }
    .fo-preview { background: var(--gold-soft); border-radius: var(--r-sm); padding: .6rem .75rem; font-size: var(--text-sm); color: var(--text-strong); margin: 0; }
    .fo-blockers { margin: 0; padding-inline-start: 1.1rem; color: var(--danger-text); font-size: var(--text-sm); }
    .fo-warning { margin: 0; font-size: var(--text-sm); color: var(--text-strong); background: var(--surface-elevated); border: 1px dashed var(--gold); border-radius: var(--r-sm); padding: .5rem .65rem; }
    .fo-hint { margin: 0; font-size: var(--text-xs); color: var(--gray-500); }
    .fo-error { color: var(--danger-text); }
  `]
})
export class FoundingOfficeActionsComponent {
  private readonly api = inject(AdminFoundingOfficesService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  readonly locations = inject(LocationNamesService);

  @Input({ required: true }) agencyId = '';
  @Input() agencyName = '';
  /** null/undefined = never granted. */
  @Input() status: FoundingOfficeBadgeStatus | null | undefined = null;
  @Output() changed = new EventEmitter<void>();

  readonly reasonMaxLength = FOUNDING_REASON_MAX_LENGTH;

  readonly grantOpen = signal(false);
  readonly revokeOpen = signal(false);
  readonly saving = signal(false);
  readonly eligibility = signal<FoundingOfficeEligibility | null>(null);
  readonly eligibilityLoading = signal(false);
  readonly eligibilityFailed = signal(false);
  reason = '';

  openGrant(): void {
    this.eligibility.set(null);
    this.eligibilityFailed.set(false);
    this.eligibilityLoading.set(true);
    this.grantOpen.set(true);
    this.api.eligibility(this.agencyId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: e => { this.eligibility.set(e); this.eligibilityLoading.set(false); },
      error: () => { this.eligibilityFailed.set(true); this.eligibilityLoading.set(false); }
    });
  }

  closeGrant(): void {
    if (this.saving()) return;
    this.grantOpen.set(false);
  }

  canGrant(): boolean {
    return !!this.eligibility()?.eligible && !this.saving();
  }

  grant(): void {
    if (!this.canGrant()) return;
    this.saving.set(true);
    this.api.grant(this.agencyId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        this.saving.set(false);
        this.grantOpen.set(false);
        this.toast.success(this.translate.instant('FOUNDING.GRANTED'));
        if (result.exceedsRegionalTarget) this.toast.warning(this.translate.instant('FOUNDING.EXCEEDS_NOTICE'));
        this.changed.emit();
      },
      error: err => {
        this.saving.set(false);
        this.toast.error(apiErrorText(err) ?? this.translate.instant('FOUNDING.SAVE_ERROR'));
      }
    });
  }

  openRevoke(): void {
    this.reason = '';
    this.revokeOpen.set(true);
  }

  closeRevoke(): void {
    if (this.saving()) return;
    this.revokeOpen.set(false);
  }

  canRevoke(): boolean {
    return this.reason.trim().length > 0 && this.reason.length <= this.reasonMaxLength && !this.saving();
  }

  revoke(): void {
    if (!this.canRevoke()) return;
    this.saving.set(true);
    this.api.revoke(this.agencyId, this.reason).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.saving.set(false);
        this.revokeOpen.set(false);
        this.toast.success(this.translate.instant('FOUNDING.REVOKED'));
        this.changed.emit();
      },
      error: err => {
        this.saving.set(false);
        this.toast.error(apiErrorText(err) ?? this.translate.instant('FOUNDING.SAVE_ERROR'));
      }
    });
  }
}
