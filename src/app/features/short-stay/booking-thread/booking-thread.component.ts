import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, OnInit, Output, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule } from '@ngx-translate/core';
import { timer } from 'rxjs';

import { ShortStayBookingApiService } from '../../../core/api/short-stay-booking-api.service';
import { apiErrorText } from '../../../core/api/api-error-text';
import { BOOKING_MESSAGE_MAX_LENGTH, BookingMessage, BookingThread } from '../../../core/models/short-stay.model';
import { LocalizedDatePipe } from '../../../shared/pipes/localized-date.pipe';

/** How often an open conversation looks for a new message (no sockets: a booking thread is slow talk). */
const POLL_MS = 20_000;

/**
 * The conversation of one short-stay booking, between its guest and the host. It reads and writes
 * /api/short-stay/bookings/{id}/messages, which the API limits to those two people. Opening it reads what the other
 * side wrote, so the parent is told (`opened`) to clear its unread badge.
 */
@Component({
  selector: 'app-booking-thread',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule, LocalizedDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="bt" [attr.aria-label]="'SHORTSTAY.BOOKINGS.MESSAGES_ABOUT' | translate:{ title: listingTitle, from: (checkIn | localDate:'d MMM'), to: (checkOut | localDate:'d MMM') }">
      <p class="bt__context">
        {{ 'SHORTSTAY.BOOKINGS.MESSAGES_ABOUT' | translate:{ title: listingTitle, from: (checkIn | localDate:'d MMM'), to: (checkOut | localDate:'d MMM') } }}
        <strong *ngIf="otherName()"> · {{ otherName() }}</strong>
      </p>

      <p class="bt__state" *ngIf="loading()">{{ 'SHORTSTAY.BOOKINGS.LOADING' | translate }}</p>
      <p class="bt__state bt__state--error" role="alert" *ngIf="error()">{{ error() | translate }}</p>
      <p class="bt__state" *ngIf="!loading() && !error() && messages().length === 0" data-testid="thread-empty">
        {{ 'SHORTSTAY.BOOKINGS.MESSAGES_EMPTY' | translate }}
      </p>

      <ul class="bt__list" *ngIf="messages().length > 0" aria-live="polite">
        <li *ngFor="let m of messages(); trackBy: trackById" class="bt__msg" [class.bt__msg--mine]="m.mine" data-testid="thread-message">
          <span class="bt__body">{{ m.body }}</span>
          <span class="bt__meta">{{ m.mine ? ('SHORTSTAY.BOOKINGS.MESSAGES_YOU' | translate) : otherName() }} · {{ m.createdAt | localDate:'d MMM, HH:mm' }}</span>
        </li>
      </ul>

      <form class="bt__form" (ngSubmit)="send()">
        <label class="visually-hidden" [for]="'bt-' + bookingId">{{ 'SHORTSTAY.BOOKINGS.MESSAGES_PLACEHOLDER' | translate }}</label>
        <textarea [id]="'bt-' + bookingId" name="body" rows="2" [maxLength]="maxLength"
          [(ngModel)]="draft" [placeholder]="'SHORTSTAY.BOOKINGS.MESSAGES_PLACEHOLDER' | translate"
          (keydown.control.enter)="send()" (keydown.meta.enter)="send()"></textarea>
        <button type="submit" class="btn btn--sm btn--primary" data-testid="thread-send" [disabled]="!canSend()">
          {{ 'SHORTSTAY.BOOKINGS.MESSAGES_SEND' | translate }}
        </button>
      </form>
    </section>
  `,
  styles: [`
    .bt { margin-top: .75rem; padding-top: .75rem; border-top: 1px dashed var(--border, #e5e7eb); }
    .bt__context { margin: 0 0 .5rem; font-size: .85rem; color: var(--gray-600, #4b5563); }
    .bt__state { margin: .25rem 0; font-size: .85rem; color: var(--gray-500, #6b7280); }
    .bt__state--error { color: var(--danger-text); }
    .bt__list { list-style: none; margin: 0 0 .5rem; padding: 0; display: flex; flex-direction: column; gap: .4rem; max-height: 18rem; overflow-y: auto; }
    .bt__msg { align-self: flex-start; max-width: 85%; background: var(--surface-elevated); color: var(--gray-800); border-radius: 10px; padding: .45rem .7rem; }
    .bt__msg--mine { align-self: flex-end; background: var(--primary-soft); }
    .bt__body { display: block; white-space: pre-wrap; overflow-wrap: anywhere; }
    .bt__meta { display: block; margin-top: .15rem; font-size: .72rem; color: var(--gray-500, #6b7280); }
    .bt__form { display: flex; gap: .5rem; align-items: flex-end; }
    .bt__form textarea { flex: 1; min-width: 0; font: inherit; font-size: 16px; padding: .5rem .6rem; border: 1px solid var(--border, #d1d5db); border-radius: 8px; background: var(--surface, #fff); color: var(--gray-800); resize: vertical; }
    .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `]
})
export class BookingThreadComponent implements OnInit {
  private readonly api = inject(ShortStayBookingApiService);
  private readonly destroyRef = inject(DestroyRef);

  @Input({ required: true }) bookingId!: string;
  @Input() listingTitle = '';
  @Input() checkIn = '';
  @Input() checkOut = '';
  /** Used until the thread says who the other side is. */
  @Input() fallbackName: string | null = null;
  /** Emitted once the thread was read, so the page can clear its unread badge. */
  @Output() readonly opened = new EventEmitter<void>();

  readonly maxLength = BOOKING_MESSAGE_MAX_LENGTH;
  readonly messages = signal<BookingMessage[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly sending = signal(false);
  private readonly thread = signal<BookingThread | null>(null);
  readonly otherName = computed(() => this.thread()?.otherPartyName || this.fallbackName || '');
  draft = '';

  ngOnInit(): void {
    this.load(true);
    timer(POLL_MS, POLL_MS).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load(false));
  }

  canSend(): boolean {
    return !this.sending() && this.draft.trim().length > 0;
  }

  send(): void {
    const body = this.draft.trim();
    if (!body || this.sending()) return;

    this.sending.set(true);
    this.error.set('');
    this.api.sendMessage(this.bookingId, body).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: message => {
        this.messages.update(list => [...list, message]);
        this.draft = '';
        this.sending.set(false);
      },
      error: err => {
        this.sending.set(false);
        // The API explains a refusal (too many messages, too long) in Arabic; the generic text is the fallback.
        this.error.set(apiErrorText(err) ?? 'SHORTSTAY.BOOKINGS.MESSAGES_SEND_ERROR');
      }
    });
  }

  trackById(_: number, m: BookingMessage): string { return m.id; }

  private load(first: boolean): void {
    this.api.getMessages(this.bookingId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: thread => {
        this.thread.set(thread);
        this.messages.set(thread.messages);
        this.loading.set(false);
        if (first) this.error.set('');
        this.opened.emit();
      },
      // A failed poll must not wipe the conversation on screen; only the first load shows an error.
      error: () => {
        this.loading.set(false);
        if (first) this.error.set('SHORTSTAY.BOOKINGS.MESSAGES_ERROR');
      }
    });
  }
}
