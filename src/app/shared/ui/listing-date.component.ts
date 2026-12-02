import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { LocalizedDatePipe } from '../pipes/localized-date.pipe';

/**
 * The date shown on a listing: the last renewal when there is one ("Renewed 2 Dec 2026"), otherwise the original
 * publication ("Published ..."). Never the edit date. Shown in the user's own time zone and language.
 * With [showOriginal] a renewed listing also states when it was first published.
 * Nothing is shown when the server sent no date (an old row without one): no date is invented.
 */
@Component({
  selector: 'app-listing-date',
  standalone: true,
  imports: [CommonModule, TranslateModule, LocalizedDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <time *ngIf="shown" class="listing-date" [attr.datetime]="shown.iso" data-testid="listing-date">
      {{ shown.key | translate: { date: (shown.iso | localDate: 'mediumDate') } }}
    </time>
    <time *ngIf="showOriginal && renewedAt && publishedAt" class="listing-date listing-date--original"
          [attr.datetime]="publishedAt" data-testid="listing-date-original">
      {{ 'LISTING_DATE.ORIGINALLY_PUBLISHED' | translate: { date: (publishedAt | localDate: 'mediumDate') } }}
    </time>
  `,
  styles: [`
    :host { display: inline-flex; flex-direction: column; gap: 2px; }
    .listing-date { font-size: 0.8125rem; color: var(--text-muted, #6b7280); }
    .listing-date--original { font-size: 0.75rem; }
  `]
})
export class ListingDateComponent {
  @Input() renewedAt?: string | null;
  @Input() publishedAt?: string | null;
  @Input() showOriginal = false;

  get shown(): { iso: string; key: string } | null {
    if (this.renewedAt) return { iso: this.renewedAt, key: 'LISTING_DATE.RENEWED' };
    if (this.publishedAt) return { iso: this.publishedAt, key: 'LISTING_DATE.PUBLISHED' };
    return null;
  }
}
