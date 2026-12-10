import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

import { classifyTrackFailure, PublicLeadsService, TrackFailure } from '../../../core/api/public-leads.service';
import { PublicLeadTracking } from '../../../core/models/public-lead.model';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';
import { LeadAnswer, LeadCustomerStatusComponent } from './lead-customer-status.component';

/**
 * Follow a request without an account: reference number + tracking code. The code is kept in memory for this page only (never in
 * the address bar, local storage or a cookie) and is forgotten with "forget", on leaving the page or on reload.
 */
@Component({
  selector: 'app-track-request-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, TranslateModule, LocalizedDatePipe, LeadCustomerStatusComponent],
  styleUrl: '../leads-shared.scss',
  template: `
    <section class="page" data-testid="track-request-page">
      <header class="page-header">
        <h1>{{ 'CUSTOMER_LEADS.TRACK.TITLE' | translate }}</h1>
        <p>{{ 'CUSTOMER_LEADS.TRACK.SUBTITLE' | translate }}</p>
      </header>

      @if (opening()) { <p class="meta" role="status" data-testid="track-opening">{{ 'CUSTOMER_LEADS.TRACK.OPENING' | translate }}</p> }

      @if (!view() && !opening()) {
        <form class="card" (ngSubmit)="lookup()" autocomplete="off" data-testid="track-form">
          <p class="meta" data-testid="track-help">{{ 'CUSTOMER_LEADS.TRACK.HELP' | translate }}</p>
          <div class="field">
            <label for="track-ref">{{ 'CUSTOMER_LEADS.TRACK.REF' | translate }}</label>
            <input id="track-ref" name="ref" dir="ltr" maxlength="32" autocapitalize="characters" spellcheck="false" autocomplete="off"
                   [ngModel]="reference()" (ngModelChange)="reference.set($event)" data-testid="track-ref" />
          </div>
          <div class="field">
            <label for="track-code">{{ 'CUSTOMER_LEADS.TRACK.CODE' | translate }}</label>
            <input id="track-code" name="code" dir="ltr" maxlength="40" autocapitalize="characters" spellcheck="false" autocomplete="off"
                   placeholder="XXXX-XXXX-XXXX-XXXX" [ngModel]="code()" (ngModelChange)="code.set($event)" data-testid="track-code" />
            <small class="meta">{{ 'CUSTOMER_LEADS.TRACK.CODE_HINT' | translate }}</small>
          </div>
          @if (failure()) { <p class="error" role="alert" data-testid="track-error">{{ 'CUSTOMER_LEADS.ERR.' + failure() | translate }}</p> }
          <p><button type="submit" class="btn btn--primary" [disabled]="busy() || !canSubmit()" data-testid="track-submit">{{ 'CUSTOMER_LEADS.TRACK.SUBMIT' | translate }}</button></p>
          <p class="meta"><a routerLink="/request">{{ 'CUSTOMER_LEADS.TRACK.NEW_REQUEST' | translate }}</a></p>
        </form>
      }

      @if (view(); as v) {
        <div class="card" data-testid="track-result">
          <h2><span dir="ltr">{{ v.referenceCode }}</span></h2>
          <p class="meta">{{ 'CUSTOMER_LEADS.KIND.' + v.kind | translate }} · {{ 'CUSTOMER_LEADS.TRACK.SENT_ON' | translate: { date: (v.createdAt | localDate: 'medium') } }}</p>
          <app-lead-customer-status
            [state]="v.state" [allowedActions]="v.allowedActions" [graceEndsAt]="v.graceEndsAt" [closedAt]="v.closedAt"
            [stillFollowing]="v.stillFollowing" [busy]="busy()" [error]="failure()" (answered)="answer($event)" />
          <p style="margin-top:1rem"><button type="button" class="btn btn--outline btn--sm" (click)="forget()" data-testid="track-forget">{{ 'CUSTOMER_LEADS.TRACK.FORGET' | translate }}</button></p>
        </div>
      }
    </section>
  `
})
export class TrackRequestPage implements OnInit {
  private readonly leads = inject(PublicLeadsService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly reference = signal('');
  readonly code = signal('');
  readonly view = signal<PublicLeadTracking | null>(null);
  readonly busy = signal(false);
  readonly failure = signal<string | null>(null);
  /** True while a request is opened straight from the link in an e-mail. */
  readonly opening = signal(false);
  /** The signed token from the e-mailed link (after '#', so no server ever receives it). Kept in memory only. */
  private linkToken = '';

  ngOnInit(): void {
    // Only the reference number (not a secret) may come from the address bar, e.g. from a link on the success page.
    const ref = this.route.snapshot.queryParamMap?.get('ref');
    if (ref && ref.length <= 32) this.reference.set(ref.trim().toUpperCase());
    this.destroyRef.onDestroy(() => this.forget());
    this.openFromLink();
  }

  /**
   * The e-mail link looks like /request/track?ref=HN-XXXX#k=<token>. The token proves the link was sent to the visitor's address,
   * so the request opens with no code to type. It is removed from the address bar at once (history, copies of the URL) and never
   * stored; a link that expired or was altered falls back to the form with a plain explanation.
   */
  private openFromLink(): void {
    if (typeof window === 'undefined') return;
    const match = /(?:^#|&)k=([A-Za-z0-9._-]{8,64})/.exec(window.location.hash);
    if (!match) return;
    this.linkToken = match[1] ?? '';
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    if (this.reference().length < 4) { this.linkToken = ''; return; }
    this.opening.set(true);
    this.leads.track(this.reference(), this.linkToken).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: v => { this.opening.set(false); this.view.set(v); },
      error: () => { this.opening.set(false); this.linkToken = ''; this.failure.set('LINK_INVALID'); }
    });
  }

  private credential(): string { return this.linkToken || this.code().trim(); }

  canSubmit(): boolean { return this.reference().trim().length >= 4 && this.code().trim().length >= 12; }

  lookup(): void {
    if (this.busy() || !this.canSubmit()) return;
    this.busy.set(true);
    this.failure.set(null);
    this.leads.track(this.reference().trim(), this.credential()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: v => { this.busy.set(false); this.view.set(v); },
      error: err => { this.busy.set(false); this.failure.set(toKey(classifyTrackFailure(err))); }
    });
  }

  answer(a: LeadAnswer): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.failure.set(null);
    this.leads.answer(this.reference().trim(), this.credential(), a.action, a.note).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: v => { this.busy.set(false); this.view.set(v); },
      error: err => { this.busy.set(false); this.failure.set(toKey(classifyTrackFailure(err))); }
    });
  }

  forget(): void {
    this.linkToken = '';
    this.code.set('');
    this.view.set(null);
    this.failure.set(null);
  }
}

function toKey(f: TrackFailure): string {
  switch (f) {
    case 'not-found': return 'NOT_FOUND';
    case 'limit': return 'LIMIT';
    case 'unavailable-action': return 'NOT_AVAILABLE';
    case 'network': return 'NETWORK';
    default: return 'UNKNOWN';
  }
}
