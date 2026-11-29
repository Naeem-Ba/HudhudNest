import { ChangeDetectionStrategy, Component, ElementRef, EventEmitter, Input, Output, QueryList, ViewChildren, signal } from '@angular/core';
import { CommonModule } from '@angular/common';

/**
 * 1–5 star picker. Selected stars are gold and shown as ★, unselected as ☆ (so the state does not rely on
 * colour alone); hovering previews the choice and the current value is also written as "n / 5".
 * Radio-group semantics: arrow keys move and select, Home/End jump, the focused star has a visible ring.
 * Stars are laid out left-to-right in every language so that "more stars" always reads the same way.
 */
@Component({
  selector: 'app-star-rating-input',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sri" role="radiogroup" [attr.aria-label]="ariaLabel || null" [attr.aria-labelledby]="labelledBy || null">
      <button
        *ngFor="let n of values"
        #star
        type="button"
        role="radio"
        class="sri__star"
        data-testid="star-rating-star"
        [class.sri__star--on]="n <= shown()"
        [class.sri__star--preview]="hover() > 0 && n <= hover()"
        [attr.aria-checked]="value === n"
        [attr.aria-label]="n + ' / 5'"
        [attr.tabindex]="n === tabStop() ? 0 : -1"
        [disabled]="disabled"
        (click)="pick(n)"
        (keydown)="onKey($event, n)"
        (mouseenter)="hover.set(n)"
        (mouseleave)="hover.set(0)"
        (focus)="hover.set(0)"
      >{{ n <= shown() ? '★' : '☆' }}</button>
      <span class="sri__value" data-testid="star-rating-value" aria-hidden="true">{{ value > 0 ? value + ' / 5' : '' }}</span>
    </div>
  `,
  styles: [`
    .sri { display: inline-flex; align-items: center; gap: .15rem; direction: ltr; }
    .sri__star {
      background: none; border: 0; cursor: pointer; padding: 0; min-width: 32px; min-height: 32px;
      font-size: 1.6rem; line-height: 1; color: var(--rating-star-off); border-radius: 6px;
      transition: color .1s, transform .1s;
    }
    .sri__star--on { color: var(--rating-star); }
    .sri__star:hover:not(:disabled) { transform: scale(1.12); }
    .sri__star:focus-visible { outline: 2px solid var(--primary, currentColor); outline-offset: 2px; }
    .sri__star:disabled { cursor: default; opacity: .6; }
    .sri__value { margin-inline-start: .4rem; font-size: .85rem; color: var(--text-muted, var(--gray-500)); min-width: 2.6rem; }
  `],
})
export class StarRatingInputComponent {
  @Input() value = 0;
  @Input() disabled = false;
  @Input() ariaLabel = '';
  @Input() labelledBy = '';
  @Output() valueChange = new EventEmitter<number>();
  @ViewChildren('star') stars!: QueryList<ElementRef<HTMLButtonElement>>;

  readonly values = [1, 2, 3, 4, 5];
  readonly hover = signal(0);

  shown(): number { return this.hover() || this.value; }
  tabStop(): number { return this.value > 0 ? this.value : 1; }

  pick(n: number): void {
    if (this.disabled) return;
    this.value = n;
    this.valueChange.emit(n);
  }

  onKey(e: KeyboardEvent, n: number): void {
    let next = n;
    switch (e.key) {
      case 'ArrowRight': case 'ArrowUp': next = Math.min(5, n + 1); break;
      case 'ArrowLeft': case 'ArrowDown': next = Math.max(1, n - 1); break;
      case 'Home': next = 1; break;
      case 'End': next = 5; break;
      default: return;
    }
    e.preventDefault();
    this.pick(next);
    queueMicrotask(() => this.stars.get(next - 1)?.nativeElement.focus());
  }
}
