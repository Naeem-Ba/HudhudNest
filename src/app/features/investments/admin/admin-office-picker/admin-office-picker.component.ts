// =============================================================
// Admin office picker — chooses the office that offers an investment project (audit 2026-12-01, D-02).
// Searches the existing admin offices list (GET /api/admin/agencies) by name; each result shows the office's own
// administrative verification state, so an administrator sees at once whether the office can be approved.
// It only reports a choice; the server decides whether the office may be named (it must exist and be active).
// =============================================================

import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, distinctUntilChanged, switchMap, of, catchError, tap } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';

import { AdminAgenciesService } from '../../../../core/api/admin-agencies.service';
import { AdminAgencySummary } from '../../../../core/models/agency.model';

@Component({
  selector: 'app-admin-office-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, TranslateModule],
  template: `
    <div class="picker">
      <div class="chosen" *ngIf="chosen() as office">
        <strong>{{ office.name }}</strong>
        <span class="chip" [class.chip--ok]="office.verificationStatus === 'Verified'">
          {{ ('OFFICES.VERIFICATION.' + office.verificationStatus.toUpperCase()) | translate }}
        </span>
        <span class="chip chip--warn" *ngIf="!office.isActive">{{ 'ADMIN_INVESTMENTS.OFFICE_PICKER.INACTIVE' | translate }}</span>
        <button type="button" class="link" *ngIf="!disabled" (click)="clear()">{{ 'ADMIN_INVESTMENTS.OFFICE_PICKER.CHANGE' | translate }}</button>
      </div>

      <ng-container *ngIf="!chosen() && !disabled">
        <input
          type="search"
          [placeholder]="'ADMIN_INVESTMENTS.OFFICE_PICKER.PLACEHOLDER' | translate"
          [attr.aria-label]="'ADMIN_INVESTMENTS.OFFICE_PICKER.PLACEHOLDER' | translate"
          [ngModel]="term"
          (ngModelChange)="onTerm($event)"
        />
        <p class="hint" *ngIf="loading()">{{ 'COMMON.LOADING' | translate }}</p>
        <p class="hint" *ngIf="!loading() && searched() && results().length === 0">{{ 'ADMIN_INVESTMENTS.OFFICE_PICKER.NO_RESULTS' | translate }}</p>
        <ul class="results" *ngIf="results().length > 0">
          <li *ngFor="let office of results(); trackBy: trackById">
            <button type="button" (click)="choose(office)">
              <span class="name">{{ office.name }}</span>
              <span class="chip" [class.chip--ok]="office.verificationStatus === 'Verified'">
                {{ ('OFFICES.VERIFICATION.' + office.verificationStatus.toUpperCase()) | translate }}
              </span>
              <span class="chip chip--warn" *ngIf="!office.isActive">{{ 'ADMIN_INVESTMENTS.OFFICE_PICKER.INACTIVE' | translate }}</span>
            </button>
          </li>
        </ul>
      </ng-container>
    </div>
  `,
  styles: [`
    .picker { display:flex; flex-direction:column; gap:.4rem; }
    input { border:1px solid var(--border); border-radius:var(--r-md); padding:.6rem .8rem; font-size:16px; background:var(--surface); font-family:inherit; }
    .chosen { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; }
    .results { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.25rem; max-height:16rem; overflow:auto; }
    .results button { width:100%; display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; text-align:start; background:var(--surface); border:1px solid var(--border); border-radius:var(--r-sm); padding:.5rem .75rem; cursor:pointer; color:var(--text-strong); font-size:.9rem; }
    .results button:hover { border-color: var(--primary); }
    .name { font-weight:600; }
    .chip { font-size:.75rem; padding:.1rem .5rem; border-radius:999px; background:var(--gray-100); color:var(--gray-700); }
    .chip--ok { background:var(--success-soft); color:var(--success-text); }
    .chip--warn { background:var(--warning-bg); color:var(--warning-text); }
    .hint { margin:0; font-size:.85rem; color:var(--gray-500); }
    .link { background:none; border:none; color:var(--primary); cursor:pointer; padding:0; font-size:.85rem; text-decoration:underline; }
  `]
})
export class AdminOfficePickerComponent {
  private readonly agencies = inject(AdminAgenciesService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly terms = new Subject<string>();

  /** True while the choice may not change (the project is under review or later). */
  @Input() disabled = false;
  /** An office already chosen (for example the project's current one); shown in place of the search. */
  @Input() set office(value: AdminAgencySummary | null) { this.chosen.set(value); }
  @Output() readonly officeSelected = new EventEmitter<AdminAgencySummary | null>();

  term = '';
  readonly chosen = signal<AdminAgencySummary | null>(null);
  readonly results = signal<AdminAgencySummary[]>([]);
  readonly loading = signal(false);
  readonly searched = signal(false);

  constructor() {
    this.terms.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      tap(term => {
        this.loading.set(term.trim().length >= 2);
        if (term.trim().length < 2) { this.results.set([]); this.searched.set(false); }
      }),
      switchMap(term => term.trim().length < 2
        ? of(null)
        : this.agencies.search({ search: term, pageSize: 8 }).pipe(catchError(() => of(null)))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(page => {
      this.loading.set(false);
      if (page) { this.results.set(page.items); this.searched.set(true); }
    });
  }

  onTerm(value: string): void {
    this.term = value;
    this.terms.next(value);
  }

  choose(office: AdminAgencySummary): void {
    this.chosen.set(office);
    this.results.set([]);
    this.officeSelected.emit(office);
  }

  clear(): void {
    this.chosen.set(null);
    this.term = '';
    this.searched.set(false);
    this.officeSelected.emit(null);
  }

  trackById(_: number, office: AdminAgencySummary): string {
    return office.id;
  }
}
