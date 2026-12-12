import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AdminServiceRequestsService } from '../../core/api/admin-service-requests.service';
import { AdminServiceReviewReportDto } from '../../core/models/admin-service-requests.model';
import { LocalizedDatePipe } from '../../shared/pipes/localized-date.pipe';
import { ToastService } from '../../shared/services/toast.service';

/**
 * The abuse-report queue for service reviews (admin only; the endpoints enforce the role). An admin either keeps
 * the review (dismiss) or hides it with a reason; both are audited by the server and take the review out of every
 * average and count only when hidden.
 */
@Component({
  selector: 'app-admin-service-review-reports',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, LocalizedDatePipe],
  template: `
    <section class="card" aria-labelledby="review-reports-title">
      <h2 id="review-reports-title">{{ 'SERVICE_RATING.ADMIN.TITLE' | translate }}</h2>
      <p *ngIf="failed()" class="state error">{{ 'SERVICE_RATING.ADMIN.LOAD_ERROR' | translate }}
        <button type="button" class="btn" (click)="load()">{{ 'COMMON.RETRY' | translate }}</button></p>
      <p *ngIf="!failed() && !loading() && reports().length === 0" class="muted" data-testid="reports-empty">{{ 'SERVICE_RATING.ADMIN.EMPTY' | translate }}</p>
      <ul class="reports" *ngIf="reports().length > 0">
        <li *ngFor="let r of reports(); trackBy: trackById" data-testid="report-row">
          <div>
            <strong>★ {{ r.reviewRating }}/5</strong>
            <span class="muted"> · {{ 'SERVICE_RATING.ADMIN.REPORTED_BY' | translate }}: {{ r.reporterName }} · {{ r.createdAt | localDate }}</span>
          </div>
          <p dir="auto" class="comment" *ngIf="r.reviewComment">{{ r.reviewComment }}</p>
          <p class="reason"><strong>{{ ('SERVICE_RATING.REPORT_REASONS.' + r.reason) | translate }}</strong></p>
          <p dir="auto" class="reason" *ngIf="r.note">{{ r.note }}</p>
          <label>
            {{ 'SERVICE_RATING.ADMIN.NOTE' | translate }}
            <input type="text" maxlength="300" [ngModel]="notes()[r.id] ?? ''" (ngModelChange)="setNote(r.id, $event)" [name]="'note-' + r.id" />
          </label>
          <div class="actions">
            <button type="button" class="btn secondary" [disabled]="busyId() === r.id" (click)="resolve(r, false)">{{ 'SERVICE_RATING.ADMIN.DISMISS' | translate }}</button>
            <button type="button" class="btn danger" [disabled]="busyId() === r.id || !(notes()[r.id] ?? '').trim()" (click)="resolve(r, true)">{{ 'SERVICE_RATING.ADMIN.HIDE' | translate }}</button>
          </div>
        </li>
      </ul>
    </section>`,
  styles: [`
    .reports { list-style: none; margin: 0; padding: 0; display: grid; gap: .9rem; }
    .reports li { border-top: 1px solid var(--border); padding-top: .6rem; display: grid; gap: .35rem; }
    .comment, .reason { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
    .reason { color: var(--gray-600); }
    .actions { display: flex; flex-wrap: wrap; gap: .5rem; }
    label { display: grid; gap: .2rem; font-size: .85rem; }
    .muted { color: var(--gray-500); }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AdminServiceReviewReportsComponent implements OnInit {
  private readonly api = inject(AdminServiceRequestsService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly reports = signal<AdminServiceReviewReportDto[]>([]);
  readonly notes = signal<Record<string, string>>({});
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly busyId = signal<string | null>(null);

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.api.getReviewReports('Open').pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: items => { this.reports.set(items); this.loading.set(false); },
      error: () => { this.failed.set(true); this.loading.set(false); }
    });
  }

  setNote(id: string, value: string): void { this.notes.update(n => ({ ...n, [id]: value })); }

  resolve(report: AdminServiceReviewReportDto, hide: boolean): void {
    if (this.busyId()) return;
    this.busyId.set(report.id);
    this.api.resolveReviewReport(report.id, hide, this.notes()[report.id] ?? null).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busyId.set(null);
        this.reports.update(items => items.filter(item => item.id !== report.id));
        this.toast.success(this.translate.instant('SERVICE_RATING.ADMIN.DONE'));
      },
      error: () => {
        this.busyId.set(null);
        this.toast.error(this.translate.instant('SERVICE_RATING.ADMIN.FAILED'));
      }
    });
  }

  trackById(_: number, item: AdminServiceReviewReportDto): string { return item.id; }
}
