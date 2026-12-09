import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';

import { LeadCustomerOutcome, LeadLifecycleState } from '../../../core/models/public-lead.model';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';

export interface LeadAnswer { action: LeadCustomerOutcome; note?: string; }

/**
 * What a customer sees about their own request, in plain words, and the answers they may give. An answer needs a second step
 * ("are you sure?"), because closing a request cannot be undone by the customer, and the buttons stay disabled while the call runs
 * so a double click sends one answer. No office is ever named here: the server does not send one.
 */
@Component({
  selector: 'app-lead-customer-status',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslateModule, LocalizedDatePipe],
  template: `
    <div class="status" data-testid="lead-status-block">
      <p class="status__state" role="status" data-testid="lead-state">{{ 'CUSTOMER_LEADS.STATE.' + state() | translate }}</p>
      <p class="status__help">{{ 'CUSTOMER_LEADS.STATE_HELP.' + state() | translate }}</p>

      @if (graceEndsAt() && !closedAt()) {
        <p class="status__note" data-testid="lead-grace">{{ 'CUSTOMER_LEADS.GRACE_NOTE' | translate: { date: (graceEndsAt()! | localDate: 'medium') } }}</p>
      }
      @if (closedAt()) {
        <p class="status__note" data-testid="lead-closed-on">{{ 'CUSTOMER_LEADS.CLOSED_ON' | translate: { date: (closedAt()! | localDate: 'medium') } }}</p>
      }
      @if (stillFollowing() && !closedAt()) {
        <p class="status__note" data-testid="lead-following">{{ 'CUSTOMER_LEADS.FOLLOWING' | translate }}</p>
      }

      @if (allowed().length > 0 && !pending()) {
        <div class="status__actions" data-testid="lead-actions">
          @for (a of allowed(); track a) {
            <button type="button" class="btn btn--outline" [disabled]="busy()" (click)="choose(a)" [attr.data-testid]="'lead-action-' + a">
              {{ 'CUSTOMER_LEADS.ACTION.' + a | translate }}
            </button>
          }
        </div>
      }

      @if (pending(); as p) {
        <div class="status__confirm" role="group" [attr.aria-label]="'CUSTOMER_LEADS.CONFIRM_TITLE' | translate" data-testid="lead-confirm">
          <p><strong>{{ 'CUSTOMER_LEADS.CONFIRM.' + p | translate }}</strong></p>
          @if (p === 'NotSatisfiedWithContact') {
            <label for="lead-answer-note">{{ 'CUSTOMER_LEADS.NOTE_LABEL' | translate }}</label>
            <textarea id="lead-answer-note" rows="3" maxlength="500" [ngModel]="note()" (ngModelChange)="note.set($event)"
                      [placeholder]="'CUSTOMER_LEADS.NOTE_PH' | translate" data-testid="lead-answer-note"></textarea>
          }
          <div class="status__actions">
            <button type="button" class="btn btn--primary" [disabled]="busy()" (click)="confirm()" data-testid="lead-confirm-yes">{{ 'CUSTOMER_LEADS.CONFIRM_YES' | translate }}</button>
            <button type="button" class="btn btn--outline" [disabled]="busy()" (click)="cancel()" data-testid="lead-confirm-no">{{ 'CUSTOMER_LEADS.CONFIRM_NO' | translate }}</button>
          </div>
        </div>
      }

      @if (error()) { <p class="error" role="alert" data-testid="lead-answer-error">{{ 'CUSTOMER_LEADS.ERR.' + error() | translate }}</p> }
    </div>
  `,
  styles: [`
    .status__state { font-weight: 700; margin: 0 0 .25rem; }
    .status__help, .status__note { margin: 0 0 .5rem; color: var(--text-muted); overflow-wrap: anywhere; }
    .status__actions { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .6rem; }
    .status__confirm { margin-top: .75rem; padding: .75rem; border: 1px solid var(--border); border-radius: var(--r-md); }
    .status__confirm textarea { inline-size: 100%; }
    .error { color: var(--danger-text); margin-top: .5rem; }
  `]
})
export class LeadCustomerStatusComponent {
  readonly state = input.required<LeadLifecycleState>();
  readonly allowedActions = input<LeadCustomerOutcome[] | null | undefined>([]);
  readonly graceEndsAt = input<string | null | undefined>(null);
  readonly closedAt = input<string | null | undefined>(null);
  readonly stillFollowing = input<boolean>(false);
  /** True while the page is sending an answer. */
  readonly busy = input<boolean>(false);
  /** An error key from the page (NOT_AVAILABLE, LIMIT, NETWORK, UNKNOWN) shown under the buttons. */
  readonly error = input<string | null>(null);
  readonly answered = output<LeadAnswer>();

  readonly allowed = computed(() => this.allowedActions() ?? []);
  readonly pending = signal<LeadCustomerOutcome | null>(null);
  readonly note = signal('');

  constructor() {
    // A new set of allowed answers (after an answer was applied) always starts from the buttons again.
    effect(() => { this.allowed(); this.pending.set(null); this.note.set(''); });
  }

  choose(action: LeadCustomerOutcome): void {
    if (this.busy()) return;
    this.pending.set(action);
  }

  cancel(): void { if (!this.busy()) this.pending.set(null); }

  confirm(): void {
    const action = this.pending();
    if (!action || this.busy()) return;
    this.answered.emit({ action, note: action === 'NotSatisfiedWithContact' ? this.note().trim() || undefined : undefined });
  }
}
