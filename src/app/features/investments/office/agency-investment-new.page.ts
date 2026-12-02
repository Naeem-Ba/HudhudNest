// =============================================================
// New investment project of my office — /my-agency/investments/new (audit 2026-12-01, D-02).
// The office picks one of ITS OWN listings, names the project and describes it; everything else (amounts,
// financials, the ownership document) is filled in on the project's page, the same two-step shape as the API.
// The listing list is a convenience: the API re-checks that the listing belongs to the caller's office.
// =============================================================

import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { forkJoin } from 'rxjs';

import { AgenciesApiService } from '../../../core/api/agencies-api.service';
import { AgencyInvestmentApiService } from '../../../core/api/agency-investment-api.service';
import { PropertyApiService } from '../../../core/api/property-api.service';
import { apiErrorText } from '../../../core/api/api-error-text';
import { InvestmentProjectType } from '../../../core/models/investment.model';
import { Property } from '../../../core/models/property.model';
import { ToastService } from '../../../shared/services/toast.service';
import { FormErrorComponent } from '../../../shared/ui/form-error.component';
import { LocationNamesService } from '../../../core/api/location-names.service';

const PROJECT_TYPES: InvestmentProjectType[] = [
  'Residential', 'Commercial', 'Mixed', 'Industrial', 'Land', 'Renovation', 'NewConstruction'
];

@Component({
  selector: 'app-agency-investment-new',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterModule, ReactiveFormsModule, TranslateModule, FormErrorComponent],
  template: `
    <section class="page">
      <header class="page-header">
        <h1>{{ 'OFFICE_INVESTMENTS.NEW_TITLE' | translate }}</h1>
        <p>{{ 'OFFICE_INVESTMENTS.NEW_SUBTITLE' | translate }}</p>
      </header>

      <p *ngIf="loading()" class="note">{{ 'COMMON.LOADING' | translate }}</p>

      <div *ngIf="!loading() && !hasOffice()" class="note note--card" data-testid="office-investment-new-no-office">
        <p>{{ 'OFFICE_INVESTMENTS.NO_OFFICE' | translate }}</p>
        <a class="btn btn--outline" routerLink="/my-agency">{{ 'OFFICE_INVESTMENTS.SET_UP_OFFICE' | translate }}</a>
      </div>

      <p *ngIf="!loading() && hasOffice() && listings().length === 0" class="note note--card" data-testid="office-investment-no-listings">
        {{ 'OFFICE_INVESTMENTS.NO_LISTINGS' | translate }}
      </p>

      <form *ngIf="!loading() && hasOffice() && listings().length" class="form" [formGroup]="form" (ngSubmit)="submit()">
        <div class="field">
          <label for="propertyId">{{ 'OFFICE_INVESTMENTS.LISTING' | translate }}</label>
          <select id="propertyId" formControlName="propertyId">
            <option value="" disabled>{{ 'OFFICE_INVESTMENTS.LISTING_PLACEHOLDER' | translate }}</option>
            <option *ngFor="let property of listings()" [value]="property.id">{{ property.title }} — {{ locations.city(property) }}</option>
          </select>
          <app-form-error [control]="form.controls.propertyId" [submitted]="submitted()"></app-form-error>
          <p class="field-hint">{{ 'OFFICE_INVESTMENTS.LISTING_HINT' | translate }}</p>
        </div>

        <div class="field">
          <label for="title">{{ 'ADMIN_INVESTMENTS.FORM.TITLE_FIELD' | translate }}</label>
          <input id="title" type="text" formControlName="title" maxlength="200" />
          <app-form-error [control]="form.controls.title" [submitted]="submitted()"></app-form-error>
        </div>

        <div class="field">
          <label for="description">{{ 'ADMIN_INVESTMENTS.FORM.DESCRIPTION' | translate }}</label>
          <textarea id="description" rows="5" formControlName="description" maxlength="8000"></textarea>
          <app-form-error [control]="form.controls.description" [submitted]="submitted()"></app-form-error>
        </div>

        <div class="field-row">
          <div class="field">
            <label for="projectType">{{ 'ADMIN_INVESTMENTS.FORM.PROJECT_TYPE' | translate }}</label>
            <select id="projectType" formControlName="projectType">
              <option *ngFor="let type of projectTypes" [value]="type">{{ 'INVESTMENTS.PROJECT_TYPE.' + type.toUpperCase() | translate }}</option>
            </select>
          </div>
          <div class="field">
            <label for="currency">{{ 'ADMIN_INVESTMENTS.FORM.CURRENCY' | translate }}</label>
            <input id="currency" type="text" formControlName="currency" maxlength="3" />
            <app-form-error [control]="form.controls.currency" [submitted]="submitted()"></app-form-error>
          </div>
        </div>

        <div class="form-actions">
          <a class="btn btn--outline" routerLink="/my-agency/investments">{{ 'COMMON.CANCEL' | translate }}</a>
          <button type="submit" class="btn btn--primary" [disabled]="saving()" data-testid="office-investment-create">
            {{ saving() ? ('COMMON.SAVING' | translate) : ('OFFICE_INVESTMENTS.CREATE_SUBMIT' | translate) }}
          </button>
        </div>
      </form>
    </section>
  `,
  styles: [`
    .page { padding: clamp(1rem, 3vw, 2rem); max-width: 720px; margin: 0 auto; }
    .page-header h1 { margin:0 0 .3rem; color: var(--text-strong); font-family:var(--font-display); font-size:clamp(1.4rem,2.4vw,1.8rem); }
    .page-header p { margin:0 0 1.5rem; color:var(--gray-500); }
    .note { color: var(--gray-500); }
    .note--card { border:1px solid var(--border); border-radius:var(--r-md); padding:1rem; background:var(--surface); }
    .form { display:flex; flex-direction:column; gap:1.1rem; }
    .field { display:flex; flex-direction:column; gap:.35rem; }
    .field-row { display:flex; gap:1rem; flex-wrap:wrap; }
    .field-row .field { flex: 1; min-width: 160px; }
    label { font-size:.85rem; font-weight:600; color:var(--gray-700); }
    input, select, textarea { border:1px solid var(--border); border-radius:var(--r-md); padding:.6rem .8rem; font-size:16px; background:var(--surface); font-family: inherit; }
    textarea { resize: vertical; }
    .field-hint { margin:0; font-size:.8rem; color: var(--gray-500); }
    .form-actions { display:flex; justify-content:flex-end; gap:.75rem; margin-top:.5rem; }
    .btn { display:inline-block; border-radius:var(--r-sm); padding:.55rem 1.1rem; font-size:.9rem; cursor:pointer; border:1px solid transparent; font-weight:600; text-decoration:none; }
    .btn--outline { background:var(--surface); border-color:var(--border); color: var(--text-strong); }
    .btn--primary { background: var(--primary); color: var(--on-primary); }
    .btn:disabled { opacity:.6; cursor:not-allowed; }
  `]
})
export class AgencyInvestmentNewPage implements OnInit {
  protected readonly locations = inject(LocationNamesService);
  private readonly fb = inject(FormBuilder);
  private readonly agencies = inject(AgenciesApiService);
  private readonly propertiesApi = inject(PropertyApiService);
  private readonly api = inject(AgencyInvestmentApiService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly projectTypes = PROJECT_TYPES;
  readonly loading = signal(true);
  readonly hasOffice = signal(true);
  readonly saving = signal(false);
  readonly submitted = signal(false);
  /** Only the office's own listings: a listing tied to the office (agencyId) that is not already taken down. */
  readonly listings = signal<Property[]>([]);

  readonly form = this.fb.nonNullable.group({
    propertyId: ['', [Validators.required]],
    title: ['', [Validators.required, Validators.maxLength(200)]],
    description: ['', [Validators.required, Validators.maxLength(8000)]],
    projectType: ['Residential' as InvestmentProjectType, [Validators.required]],
    currency: ['USD', [Validators.required, Validators.minLength(3), Validators.maxLength(3)]]
  });

  ngOnInit(): void {
    forkJoin({ office: this.agencies.getMine(), mine: this.propertiesApi.getMyProperties() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ office, mine }) => {
          this.hasOffice.set(!!office);
          this.listings.set(office ? mine.filter(p => p.agencyId === office.id) : []);
          this.loading.set(false);
        },
        error: () => {
          this.listings.set([]);
          this.loading.set(false);
        }
      });
  }

  submit(): void {
    this.submitted.set(true);
    if (this.form.invalid) return;

    this.saving.set(true);
    const value = this.form.getRawValue();

    this.api
      .create({
        propertyId: value.propertyId,
        title: value.title.trim(),
        description: value.description.trim(),
        projectType: value.projectType,
        currency: value.currency.toUpperCase()
      })
      .subscribe({
        next: result => {
          this.toast.success(this.translate.instant('OFFICE_INVESTMENTS.CREATE_SUCCESS'));
          this.saving.set(false);
          this.router.navigate(['/my-agency/investments', result.id]);
        },
        error: err => {
          this.toast.error(apiErrorText(err) || this.translate.instant('OFFICE_INVESTMENTS.CREATE_ERROR'));
          this.saving.set(false);
        }
      });
  }
}
