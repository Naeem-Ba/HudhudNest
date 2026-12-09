import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { classifyTrackFailure, MyPublicLeadsService } from '../../../core/api/public-leads.service';
import { MyPublicLead } from '../../../core/models/public-lead.model';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';
import { LoadingSpinnerComponent } from '../../../shared/ui/loading-spinner.component';
import { LeadAnswer, LeadCustomerStatusComponent } from './lead-customer-status.component';

/** The signed-in customer's own buy/rent requests, with the same status block and answers as the anonymous tracking page. */
@Component({
  selector: 'app-my-requests-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TranslateModule, LocalizedDatePipe, LoadingSpinnerComponent, LeadCustomerStatusComponent],
  styleUrl: '../leads-shared.scss',
  template: `
    <section class="page" data-testid="my-requests-page">
      <header class="page-header">
        <h1>{{ 'CUSTOMER_LEADS.MY.TITLE' | translate }}</h1>
        <p>{{ 'CUSTOMER_LEADS.MY.SUBTITLE' | translate }}</p>
      </header>

      @if (loading() && items().length === 0) { <app-loading-spinner [label]="'COMMON.LOADING' | translate" /> }
      @if (failed()) {
        <p class="error" role="alert">{{ 'CUSTOMER_LEADS.MY.ERROR' | translate }} <button type="button" class="link-btn" (click)="load(1)">{{ 'COMMON.RETRY' | translate }}</button></p>
      }

      @if (!loading() && !failed() && items().length === 0) {
        <div class="card" data-testid="my-requests-empty">
          <p>{{ 'CUSTOMER_LEADS.MY.EMPTY' | translate }}</p>
          <p><a class="btn btn--primary" routerLink="/request">{{ 'CUSTOMER_LEADS.MY.EMPTY_CTA' | translate }}</a></p>
        </div>
      }

      @for (l of items(); track l.leadId) {
        <div class="card" data-testid="my-request">
          <h2><span dir="ltr">{{ l.referenceCode }}</span></h2>
          <p class="meta">{{ 'CUSTOMER_LEADS.KIND.' + l.kind | translate }} · {{ 'CUSTOMER_LEADS.TRACK.SENT_ON' | translate: { date: (l.createdAt | localDate: 'medium') } }}</p>
          <app-lead-customer-status
            [state]="l.state" [allowedActions]="l.allowedActions" [graceEndsAt]="l.graceEndsAt" [closedAt]="l.closedAt"
            [stillFollowing]="l.stillFollowing" [busy]="busyId() === l.leadId" [error]="errorId() === l.leadId ? failure() : null"
            (answered)="answer(l, $event)" />
        </div>
      }

      @if (hasMore()) {
        <p><button type="button" class="btn btn--outline" [disabled]="loading()" (click)="load(page() + 1)" data-testid="my-requests-more">{{ 'CUSTOMER_LEADS.MY.MORE' | translate }}</button></p>
      }
    </section>
  `
})
export class MyRequestsPage implements OnInit {
  private readonly api = inject(MyPublicLeadsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly pageSize = 20;

  readonly items = signal<MyPublicLead[]>([]);
  readonly page = signal(1);
  readonly hasMore = signal(false);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly busyId = signal<string | null>(null);
  readonly errorId = signal<string | null>(null);
  readonly failure = signal<string | null>(null);

  ngOnInit(): void { this.load(1); }

  load(page: number): void {
    this.loading.set(true);
    this.failed.set(false);
    this.api.list(page, this.pageSize).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: r => {
        this.items.update(current => (page === 1 ? r.items : [...current, ...r.items]));
        this.page.set(page);
        this.hasMore.set(page * this.pageSize < r.totalCount);
        this.loading.set(false);
      },
      error: () => { this.loading.set(false); this.failed.set(true); }
    });
  }

  answer(lead: MyPublicLead, a: LeadAnswer): void {
    if (this.busyId()) return;
    this.busyId.set(lead.leadId);
    this.errorId.set(null);
    this.api.answer(lead.leadId, a.action, a.note).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: updated => { this.busyId.set(null); this.items.update(list => list.map(x => (x.leadId === updated.leadId ? updated : x))); },
      error: err => {
        this.busyId.set(null);
        this.errorId.set(lead.leadId);
        const f = classifyTrackFailure(err);
        this.failure.set(f === 'unavailable-action' ? 'NOT_AVAILABLE' : f === 'limit' ? 'LIMIT' : f === 'network' ? 'NETWORK' : 'UNKNOWN');
      }
    });
  }
}
