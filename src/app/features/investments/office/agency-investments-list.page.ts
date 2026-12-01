// =============================================================
// My office's investment projects — /my-agency/investments (audit 2026-12-01, D-02).
// Lists what the office prepared and where each project stands: a draft it is still writing, one with the
// administrators, one returned with a reason, or one that is live. Whether the caller may do anything with a
// project is decided by the API (403/409); this screen only shows what the API reports.
// =============================================================

import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule } from '@ngx-translate/core';

import { AgenciesApiService } from '../../../core/api/agencies-api.service';
import { AgencyInvestmentApiService } from '../../../core/api/agency-investment-api.service';
import { AgencyInvestmentListItem } from '../../../core/models/investment.model';

@Component({
  selector: 'app-agency-investments-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterModule, TranslateModule],
  template: `
    <section class="page">
      <header class="page-header">
        <div>
          <h1>{{ 'OFFICE_INVESTMENTS.TITLE' | translate }}</h1>
          <p>{{ 'OFFICE_INVESTMENTS.SUBTITLE' | translate }}</p>
        </div>
        <a *ngIf="hasOffice()" class="btn btn--primary" routerLink="/my-agency/investments/new" data-testid="office-investment-new">
          {{ 'OFFICE_INVESTMENTS.NEW' | translate }}
        </a>
      </header>

      <p *ngIf="loading()" class="note">{{ 'COMMON.LOADING' | translate }}</p>

      <div *ngIf="!loading() && !hasOffice()" class="note note--card" data-testid="office-investment-no-office">
        <p>{{ 'OFFICE_INVESTMENTS.NO_OFFICE' | translate }}</p>
        <a class="btn btn--outline" routerLink="/my-agency">{{ 'OFFICE_INVESTMENTS.SET_UP_OFFICE' | translate }}</a>
      </div>

      <div *ngIf="error()" class="note note--error" role="alert">
        {{ 'OFFICE_INVESTMENTS.LOAD_ERROR' | translate }}
        <button type="button" class="btn btn--outline" (click)="load()">{{ 'COMMON.RETRY' | translate }}</button>
      </div>

      <p *ngIf="!loading() && hasOffice() && !error() && items().length === 0" class="note" data-testid="office-investment-empty">
        {{ 'OFFICE_INVESTMENTS.EMPTY' | translate }}
      </p>

      <ul class="list" *ngIf="items().length">
        <li class="item" *ngFor="let item of items(); trackBy: trackById" data-testid="office-investment-item">
          <div class="item__head">
            <a class="item__title" [routerLink]="['/my-agency/investments', item.id]">{{ item.title }}</a>
            <span class="badge" [attr.data-status]="item.status">{{ 'INVESTMENTS.STATUS.' + item.status.toUpperCase() | translate }}</span>
          </div>
          <p class="item__meta">
            {{ item.propertyTitle }} · {{ 'INVESTMENTS.PROJECT_TYPE.' + item.projectType.toUpperCase() | translate }}
            · {{ item.targetAmount | number }} {{ item.currency }}
          </p>
          <p class="item__meta">
            {{ (item.isOwnershipVerified ? 'OFFICE_INVESTMENTS.OWNERSHIP_VERIFIED' : 'OFFICE_INVESTMENTS.OWNERSHIP_PENDING') | translate }}
          </p>
          <p class="item__returned" *ngIf="item.status === 'Rejected' && item.rejectionReason" data-testid="office-investment-returned">
            <strong>{{ 'OFFICE_INVESTMENTS.RETURNED_LABEL' | translate }}:</strong> {{ item.rejectionReason }}
          </p>
        </li>
      </ul>
    </section>
  `,
  styles: [`
    .page { padding: clamp(1rem, 3vw, 2rem); max-width: 860px; margin: 0 auto; }
    .page-header { display:flex; gap:1rem; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; margin-bottom:1.25rem; }
    .page-header h1 { margin:0 0 .3rem; color: var(--text-strong); font-family:var(--font-display); font-size:clamp(1.4rem,2.4vw,1.8rem); }
    .page-header p { margin:0; color:var(--gray-500); max-width: 60ch; }
    .note { color: var(--gray-500); }
    .note--card { border:1px solid var(--border); border-radius:var(--r-md); padding:1rem; background:var(--surface); }
    .note--error { color: var(--danger-text); display:flex; gap:.75rem; align-items:center; flex-wrap:wrap; }
    .list { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:.75rem; }
    .item { border:1px solid var(--border); border-radius:var(--r-md); padding:.9rem 1rem; background:var(--surface); }
    .item__head { display:flex; gap:.75rem; justify-content:space-between; align-items:center; flex-wrap:wrap; }
    .item__title { font-weight:700; color: var(--text-strong); text-decoration:none; }
    .item__meta { margin:.3rem 0 0; font-size:.85rem; color: var(--gray-500); }
    .item__returned { margin:.5rem 0 0; font-size:.9rem; color: var(--danger-text); }
    .badge { font-size:.75rem; font-weight:700; border:1px solid var(--border); border-radius:999px; padding:.15rem .6rem; color: var(--text-strong); }
    .btn { display:inline-block; border-radius:var(--r-sm); padding:.55rem 1.1rem; font-size:.9rem; cursor:pointer; border:1px solid transparent; font-weight:600; text-decoration:none; }
    .btn--outline { background:var(--surface); border-color:var(--border); color: var(--text-strong); }
    .btn--primary { background: var(--primary); color: var(--on-primary); }
  `]
})
export class AgencyInvestmentsListPage implements OnInit {
  private readonly agencies = inject(AgenciesApiService);
  private readonly api = inject(AgencyInvestmentApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly loading = signal(true);
  readonly error = signal(false);
  readonly hasOffice = signal(true);
  readonly items = signal<AgencyInvestmentListItem[]>([]);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);

    this.agencies.getMine().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: office => {
        if (!office) {
          this.hasOffice.set(false);
          this.items.set([]);
          this.loading.set(false);
          return;
        }

        this.hasOffice.set(true);
        this.api.list().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: items => {
            this.items.set(items);
            this.loading.set(false);
          },
          error: () => {
            this.error.set(true);
            this.loading.set(false);
          }
        });
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      }
    });
  }

  trackById(_: number, item: AgencyInvestmentListItem): string {
    return item.id;
  }
}
