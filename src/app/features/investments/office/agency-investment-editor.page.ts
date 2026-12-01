// =============================================================
// One investment project of my office — /my-agency/investments/:id (audit 2026-12-01, D-02).
//
// The office prepares the project: basics, financials and the ownership / authorisation document (private,
// opened only by the administrators through a short-lived signed link). It never sets the risk assessment and
// never sees who showed interest. Only the office OWNER may send the project to the administrators, and only
// while the office is verified; the screen shows why a button is unavailable, the API is what refuses.
// Once sent, the project is frozen for the office until the administrators return it.
// =============================================================

import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AgencyInvestmentApiService } from '../../../core/api/agency-investment-api.service';
import { apiErrorText } from '../../../core/api/api-error-text';
import {
  AgencyInvestmentDetails,
  AgencyInvestmentDocument,
  InvestmentDocumentType,
  InvestmentProjectType
} from '../../../core/models/investment.model';
import { ToastService } from '../../../shared/services/toast.service';
import { FormErrorComponent } from '../../../shared/ui/form-error.component';

const PROJECT_TYPES: InvestmentProjectType[] = [
  'Residential', 'Commercial', 'Mixed', 'Industrial', 'Land', 'Renovation', 'NewConstruction'
];

/** Everything an office may attach. An ownership document is always private on the server. */
const DOCUMENT_TYPES: InvestmentDocumentType[] = [
  'OwnershipDocument', 'ProjectPlan', 'FinancialStatement', 'Valuation', 'LegalDocument', 'Permit', 'Prospectus', 'Other'
];

@Component({
  selector: 'app-agency-investment-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterModule, ReactiveFormsModule, TranslateModule, FormErrorComponent],
  template: `
    <section class="page">
      <p><a routerLink="/my-agency/investments" data-testid="office-investment-back">{{ 'OFFICE_INVESTMENTS.BACK' | translate }}</a></p>

      <p *ngIf="loading()" class="note">{{ 'COMMON.LOADING' | translate }}</p>

      <div *ngIf="loadError()" class="note note--error" role="alert" data-testid="office-investment-load-error">
        {{ 'OFFICE_INVESTMENTS.LOAD_ERROR' | translate }}
        <button type="button" class="btn btn--outline" (click)="load()">{{ 'COMMON.RETRY' | translate }}</button>
      </div>

      <ng-container *ngIf="details() as d">
        <header class="page-header">
          <h1>{{ d.project.title }}</h1>
          <span class="badge" [attr.data-status]="d.project.status">{{ 'INVESTMENTS.STATUS.' + d.project.status.toUpperCase() | translate }}</span>
          <p class="meta">{{ d.project.propertyTitle }} · {{ d.project.propertyCity }}</p>
        </header>

        <div class="card card--returned" *ngIf="d.project.status === 'Rejected' && d.rejectionReason" data-testid="office-investment-returned">
          <strong>{{ 'OFFICE_INVESTMENTS.RETURNED_LABEL' | translate }}</strong>
          <p>{{ d.rejectionReason }}</p>
          <p class="hint">{{ 'OFFICE_INVESTMENTS.RETURNED_HINT' | translate }}</p>
        </div>

        <div class="card" *ngIf="!d.canEdit" data-testid="office-investment-readonly">
          {{ 'OFFICE_INVESTMENTS.READ_ONLY_NOTE' | translate }}
        </div>

        <!-- Readiness -->
        <section class="card" data-testid="office-investment-readiness">
          <h2>{{ 'OFFICE_INVESTMENTS.READINESS_TITLE' | translate }}</h2>
          <ul class="checks">
            <li [class.ok]="d.readiness.hasTitleAndDescription">{{ 'OFFICE_INVESTMENTS.READY_BASICS' | translate }}</li>
            <li [class.ok]="d.readiness.hasFinancials">{{ 'OFFICE_INVESTMENTS.READY_FINANCIALS' | translate }}</li>
            <li [class.ok]="d.readiness.hasOwnershipDocument">{{ 'OFFICE_INVESTMENTS.READY_OWNERSHIP_DOC' | translate }}</li>
            <li [class.ok]="d.readiness.officeIsVerified">{{ 'OFFICE_INVESTMENTS.READY_OFFICE_VERIFIED' | translate }}</li>
            <li [class.ok]="d.isOwnershipVerified">{{ 'OFFICE_INVESTMENTS.READY_OWNERSHIP_VERIFIED' | translate }}</li>
          </ul>
        </section>

        <!-- Basics -->
        <section class="card">
          <h2>{{ 'OFFICE_INVESTMENTS.SECTION_BASICS' | translate }}</h2>
          <form class="form" [formGroup]="overviewForm" (ngSubmit)="saveOverview()">
            <fieldset [disabled]="!d.canEdit" class="fieldset">
              <div class="field">
                <label for="title">{{ 'ADMIN_INVESTMENTS.FORM.TITLE_FIELD' | translate }}</label>
                <input id="title" type="text" formControlName="title" maxlength="200" />
                <app-form-error [control]="overviewForm.controls.title" [submitted]="overviewSubmitted()"></app-form-error>
              </div>
              <div class="field">
                <label for="shortDescription">{{ 'ADMIN_INVESTMENTS.FORM.SHORT_DESCRIPTION' | translate }}</label>
                <input id="shortDescription" type="text" formControlName="shortDescription" maxlength="300" />
              </div>
              <div class="field">
                <label for="description">{{ 'ADMIN_INVESTMENTS.FORM.DESCRIPTION' | translate }}</label>
                <textarea id="description" rows="5" formControlName="description" maxlength="8000"></textarea>
                <app-form-error [control]="overviewForm.controls.description" [submitted]="overviewSubmitted()"></app-form-error>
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
                </div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="targetAmount">{{ 'ADMIN_INVESTMENTS.FORM.TARGET_AMOUNT' | translate }}</label>
                  <input id="targetAmount" type="number" min="0" step="any" formControlName="targetAmount" />
                  <app-form-error [control]="overviewForm.controls.targetAmount" [submitted]="overviewSubmitted()"></app-form-error>
                </div>
                <div class="field">
                  <label for="minimumInvestment">{{ 'ADMIN_INVESTMENTS.FORM.MINIMUM_INVESTMENT' | translate }}</label>
                  <input id="minimumInvestment" type="number" min="0" step="any" formControlName="minimumInvestment" />
                  <app-form-error [control]="overviewForm.controls.minimumInvestment" [submitted]="overviewSubmitted()"></app-form-error>
                </div>
                <div class="field">
                  <label for="maximumInvestment">{{ 'ADMIN_INVESTMENTS.FORM.MAXIMUM_INVESTMENT' | translate }}</label>
                  <input id="maximumInvestment" type="number" min="0" step="any" formControlName="maximumInvestment" />
                </div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="investmentTermMonths">{{ 'ADMIN_INVESTMENTS.FORM.TERM_MONTHS' | translate }}</label>
                  <input id="investmentTermMonths" type="number" min="1" step="1" formControlName="investmentTermMonths" />
                </div>
                <div class="field">
                  <label for="expectedReturnMin">{{ 'ADMIN_INVESTMENTS.FORM.EXPECTED_RETURN_MIN' | translate }}</label>
                  <input id="expectedReturnMin" type="number" min="0" step="any" formControlName="expectedReturnMin" />
                </div>
                <div class="field">
                  <label for="expectedReturnMax">{{ 'ADMIN_INVESTMENTS.FORM.EXPECTED_RETURN_MAX' | translate }}</label>
                  <input id="expectedReturnMax" type="number" min="0" step="any" formControlName="expectedReturnMax" />
                </div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="startDate">{{ 'ADMIN_INVESTMENTS.FORM.START_DATE' | translate }}</label>
                  <input id="startDate" type="date" formControlName="startDate" />
                </div>
                <div class="field">
                  <label for="endDate">{{ 'ADMIN_INVESTMENTS.FORM.END_DATE' | translate }}</label>
                  <input id="endDate" type="date" formControlName="endDate" />
                </div>
              </div>
            </fieldset>
            <div class="form-actions" *ngIf="d.canEdit">
              <button type="submit" class="btn btn--primary" [disabled]="savingOverview()" data-testid="office-investment-save-overview">
                {{ savingOverview() ? ('COMMON.SAVING' | translate) : ('COMMON.SAVE' | translate) }}
              </button>
            </div>
          </form>
        </section>

        <!-- Financials -->
        <section class="card">
          <h2>{{ 'OFFICE_INVESTMENTS.SECTION_FINANCIALS' | translate }}</h2>
          <p class="hint">{{ 'OFFICE_INVESTMENTS.FINANCIALS_HINT' | translate }}</p>
          <form class="form" [formGroup]="financialsForm" (ngSubmit)="saveFinancials()">
            <fieldset [disabled]="!d.canEdit" class="fieldset">
              <div class="field-row field-row--wrap">
                <div class="field" *ngFor="let item of financialFields">
                  <label [for]="item.name">{{ item.label | translate }}</label>
                  <input [id]="item.name" type="number" min="0" step="any" [formControlName]="item.name" />
                </div>
              </div>
            </fieldset>
            <p class="total">{{ 'INVESTMENTS.FINANCIALS.TOTAL_COST' | translate }}: <strong>{{ totalProjectCost() | number }}</strong></p>
            <div class="form-actions" *ngIf="d.canEdit">
              <button type="submit" class="btn btn--primary" [disabled]="savingFinancials()" data-testid="office-investment-save-financials">
                {{ savingFinancials() ? ('COMMON.SAVING' | translate) : ('COMMON.SAVE' | translate) }}
              </button>
            </div>
          </form>
        </section>

        <!-- Documents -->
        <section class="card">
          <h2>{{ 'OFFICE_INVESTMENTS.SECTION_DOCUMENTS' | translate }}</h2>
          <p class="hint">{{ 'OFFICE_INVESTMENTS.DOCUMENTS_HINT' | translate }}</p>

          <p class="note" *ngIf="d.documents.length === 0" data-testid="office-investment-no-docs">{{ 'ADMIN_INVESTMENTS.DETAIL.NO_DOCUMENTS' | translate }}</p>
          <ul class="docs" *ngIf="d.documents.length">
            <li *ngFor="let doc of d.documents; trackBy: trackByDocId" data-testid="office-investment-doc">
              <span>
                <strong>{{ 'INVESTMENTS.DOCUMENT_TYPE.' + doc.documentType.toUpperCase() | translate }}</strong>
                — {{ doc.fileName }}
              </span>
              <span class="doc-actions">
                <a [href]="doc.url" target="_blank" rel="noopener noreferrer">{{ 'ADMIN_INVESTMENTS.OFFERING.OPEN_DOCUMENT' | translate }}</a>
                <button type="button" class="btn btn--danger" *ngIf="d.canEdit" [disabled]="deletingDocumentId() === doc.id" (click)="deleteDocument(doc)">
                  {{ 'COMMON.DELETE' | translate }}
                </button>
              </span>
            </li>
          </ul>

          <div class="upload" *ngIf="d.canEdit">
            <div class="field">
              <label for="documentType">{{ 'OFFICE_INVESTMENTS.DOCUMENT_TYPE_LABEL' | translate }}</label>
              <select id="documentType" [value]="selectedDocumentType" (change)="onDocumentTypeChange($event)">
                <option *ngFor="let type of documentTypes" [value]="type">{{ 'INVESTMENTS.DOCUMENT_TYPE.' + type.toUpperCase() | translate }}</option>
              </select>
            </div>
            <div class="field">
              <label for="documentFile">{{ 'OFFICE_INVESTMENTS.DOCUMENT_FILE' | translate }}</label>
              <input id="documentFile" type="file" (change)="onFileSelected($event)" data-testid="office-investment-file" />
            </div>
            <button type="button" class="btn btn--primary" [disabled]="!selectedFile || uploadingDocument()" (click)="uploadDocument()" data-testid="office-investment-upload">
              {{ uploadingDocument() ? ('COMMON.LOADING' | translate) : ('ADMIN_INVESTMENTS.DETAIL.UPLOAD' | translate) }}
            </button>
          </div>
        </section>

        <!-- Submit -->
        <section class="card" *ngIf="d.canEdit" data-testid="office-investment-submit-section">
          <h2>{{ 'OFFICE_INVESTMENTS.SECTION_SUBMIT' | translate }}</h2>
          <p class="hint">{{ 'OFFICE_INVESTMENTS.SUBMIT_HINT' | translate }}</p>
          <p class="note" *ngIf="!d.readiness.isOwner" data-testid="office-investment-owner-only">{{ 'OFFICE_INVESTMENTS.OWNER_ONLY' | translate }}</p>
          <p class="note" *ngIf="d.readiness.isOwner && !d.readiness.officeIsVerified" data-testid="office-investment-office-not-verified">
            {{ 'OFFICE_INVESTMENTS.OFFICE_NOT_VERIFIED' | translate }}
          </p>
          <button type="button" class="btn btn--primary" [disabled]="!d.readiness.canSubmit || submitting()" (click)="submitForReview()" data-testid="office-investment-submit">
            {{ submitting() ? ('COMMON.LOADING' | translate) : ('OFFICE_INVESTMENTS.SUBMIT_ACTION' | translate) }}
          </button>
        </section>
      </ng-container>
    </section>
  `,
  styles: [`
    .page { padding: clamp(1rem, 3vw, 2rem); max-width: 860px; margin: 0 auto; display:flex; flex-direction:column; gap:1rem; }
    .page > p { margin:0; }
    .page-header { display:flex; flex-wrap:wrap; gap:.5rem .75rem; align-items:center; }
    .page-header h1 { margin:0; color: var(--text-strong); font-family:var(--font-display); font-size:clamp(1.4rem,2.4vw,1.8rem); }
    .meta { flex-basis:100%; margin:0; color: var(--gray-500); }
    .card { border:1px solid var(--border); border-radius:var(--r-md); padding:1rem; background:var(--surface); }
    .card h2 { margin:0 0 .6rem; font-size:1.05rem; color: var(--text-strong); }
    .card--returned { border-color: var(--danger-text); }
    .card--returned p { margin:.3rem 0 0; }
    .hint { margin:0 0 .6rem; font-size:.85rem; color: var(--gray-500); }
    .note { color: var(--gray-500); margin:.3rem 0; }
    .note--error { color: var(--danger-text); display:flex; gap:.75rem; align-items:center; flex-wrap:wrap; }
    .badge { font-size:.75rem; font-weight:700; border:1px solid var(--border); border-radius:999px; padding:.15rem .6rem; color: var(--text-strong); }
    .checks { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:.3rem; }
    .checks li::before { content:'○ '; color: var(--gray-500); }
    .checks li.ok::before { content:'✓ '; color: var(--success-text); }
    .form { display:flex; flex-direction:column; gap:1rem; }
    .fieldset { border:0; padding:0; margin:0; display:flex; flex-direction:column; gap:1rem; min-width:0; }
    .field { display:flex; flex-direction:column; gap:.35rem; }
    .field-row { display:flex; gap:1rem; flex-wrap:wrap; }
    .field-row .field { flex: 1; min-width: 150px; }
    label { font-size:.85rem; font-weight:600; color:var(--gray-700); }
    input, select, textarea { border:1px solid var(--border); border-radius:var(--r-md); padding:.6rem .8rem; font-size:16px; background:var(--surface); font-family: inherit; }
    textarea { resize: vertical; }
    .total { margin:0; color: var(--text-strong); }
    .docs { list-style:none; padding:0; margin:0 0 1rem; display:flex; flex-direction:column; gap:.5rem; }
    .docs li { display:flex; gap:.75rem; justify-content:space-between; align-items:center; flex-wrap:wrap; }
    .doc-actions { display:flex; gap:.75rem; align-items:center; }
    .upload { display:flex; flex-direction:column; gap:.75rem; }
    .form-actions { display:flex; justify-content:flex-end; gap:.75rem; }
    .btn { display:inline-block; border-radius:var(--r-sm); padding:.55rem 1.1rem; font-size:.9rem; cursor:pointer; border:1px solid transparent; font-weight:600; text-decoration:none; align-self:flex-start; }
    .btn--outline { background:var(--surface); border-color:var(--border); color: var(--text-strong); }
    .btn--primary { background: var(--primary); color: var(--on-primary); }
    .btn--danger { background: var(--surface); border-color: var(--danger-text); color: var(--danger-text); padding:.3rem .7rem; }
    .btn:disabled { opacity:.6; cursor:not-allowed; }
  `]
})
export class AgencyInvestmentEditorPage implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(AgencyInvestmentApiService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly projectTypes = PROJECT_TYPES;
  readonly documentTypes = DOCUMENT_TYPES;

  readonly financialFields: { name: 'purchasePrice' | 'renovationCost' | 'constructionCost' | 'taxes' | 'notaryCost' | 'brokerCost' | 'financingCost' | 'operatingCost' | 'contingencyReserve' | 'expectedRevenue' | 'expectedProfit'; label: string }[] = [
    { name: 'purchasePrice', label: 'INVESTMENTS.FINANCIALS.PURCHASE_PRICE' },
    { name: 'renovationCost', label: 'INVESTMENTS.FINANCIALS.RENOVATION' },
    { name: 'constructionCost', label: 'INVESTMENTS.FINANCIALS.CONSTRUCTION' },
    { name: 'taxes', label: 'INVESTMENTS.FINANCIALS.TAXES' },
    { name: 'notaryCost', label: 'ADMIN_INVESTMENTS.FINANCIALS.NOTARY_COST' },
    { name: 'brokerCost', label: 'ADMIN_INVESTMENTS.FINANCIALS.BROKER_COST' },
    { name: 'financingCost', label: 'ADMIN_INVESTMENTS.FINANCIALS.FINANCING_COST' },
    { name: 'operatingCost', label: 'ADMIN_INVESTMENTS.FINANCIALS.OPERATING_COST' },
    { name: 'contingencyReserve', label: 'ADMIN_INVESTMENTS.FINANCIALS.CONTINGENCY_RESERVE' },
    { name: 'expectedRevenue', label: 'INVESTMENTS.FINANCIALS.EXPECTED_REVENUE' },
    { name: 'expectedProfit', label: 'INVESTMENTS.FINANCIALS.EXPECTED_PROFIT' }
  ];

  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly details = signal<AgencyInvestmentDetails | null>(null);

  readonly overviewSubmitted = signal(false);
  readonly savingOverview = signal(false);
  readonly savingFinancials = signal(false);
  readonly uploadingDocument = signal(false);
  readonly deletingDocumentId = signal<string | null>(null);
  readonly submitting = signal(false);

  selectedFile: File | null = null;
  selectedDocumentType: InvestmentDocumentType = 'OwnershipDocument';

  private projectId = '';

  readonly overviewForm = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(200)]],
    shortDescription: ['', [Validators.maxLength(300)]],
    description: ['', [Validators.required, Validators.maxLength(8000)]],
    projectType: ['Residential' as InvestmentProjectType, [Validators.required]],
    targetAmount: [0, [Validators.required, Validators.min(0.01)]],
    minimumInvestment: [0, [Validators.required, Validators.min(0.01)]],
    maximumInvestment: [null as number | null],
    currency: ['USD', [Validators.required, Validators.minLength(3), Validators.maxLength(3)]],
    investmentTermMonths: [12, [Validators.required, Validators.min(1)]],
    expectedReturnMin: [0, [Validators.required, Validators.min(0)]],
    expectedReturnMax: [0, [Validators.required, Validators.min(0)]],
    startDate: [null as string | null],
    endDate: [null as string | null]
  });

  readonly financialsForm = this.fb.nonNullable.group({
    purchasePrice: [0, [Validators.required, Validators.min(0)]],
    renovationCost: [0, [Validators.required, Validators.min(0)]],
    constructionCost: [0, [Validators.required, Validators.min(0)]],
    taxes: [0, [Validators.required, Validators.min(0)]],
    notaryCost: [0, [Validators.required, Validators.min(0)]],
    brokerCost: [0, [Validators.required, Validators.min(0)]],
    financingCost: [0, [Validators.required, Validators.min(0)]],
    operatingCost: [0, [Validators.required, Validators.min(0)]],
    contingencyReserve: [0, [Validators.required, Validators.min(0)]],
    expectedRevenue: [0, [Validators.required, Validators.min(0)]],
    expectedProfit: [0, [Validators.required, Validators.min(0)]]
  });

  private readonly financialsValue = signal(this.financialsForm.getRawValue());
  readonly totalProjectCost = computed(() => {
    const v = this.financialsValue();
    return v.purchasePrice + v.renovationCost + v.constructionCost + v.taxes + v.notaryCost +
      v.brokerCost + v.financingCost + v.operatingCost + v.contingencyReserve;
  });

  ngOnInit(): void {
    this.projectId = this.route.snapshot.paramMap.get('id') ?? '';
    this.financialsForm.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.financialsValue.set(this.financialsForm.getRawValue()));
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(false);

    this.api.get(this.projectId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: details => {
        this.applyDetails(details);
        this.loading.set(false);
      },
      error: () => {
        this.loadError.set(true);
        this.loading.set(false);
      }
    });
  }

  private applyDetails(details: AgencyInvestmentDetails): void {
    this.details.set(details);
    const p = details.project;

    this.overviewForm.reset({
      title: p.title,
      shortDescription: p.shortDescription ?? '',
      description: p.description,
      projectType: p.projectType,
      targetAmount: p.targetAmount,
      minimumInvestment: p.minimumInvestment,
      maximumInvestment: p.maximumInvestment,
      currency: p.currency,
      investmentTermMonths: p.investmentTermMonths,
      expectedReturnMin: p.expectedReturnMin,
      expectedReturnMax: p.expectedReturnMax,
      startDate: p.startDate ? p.startDate.slice(0, 10) : null,
      endDate: p.endDate ? p.endDate.slice(0, 10) : null
    });

    if (details.financials) {
      this.financialsForm.patchValue(details.financials);
    }
  }

  /** Reloads the details without flashing the whole page (after a save, upload or delete). */
  private refresh(): void {
    this.api.get(this.projectId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: details => this.applyDetails(details),
      error: () => this.loadError.set(true)
    });
  }

  saveOverview(): void {
    this.overviewSubmitted.set(true);
    if (this.overviewForm.invalid) return;

    const v = this.overviewForm.getRawValue();
    this.savingOverview.set(true);

    this.api.update(this.projectId, {
      title: v.title.trim(),
      shortDescription: v.shortDescription.trim() || null,
      description: v.description.trim(),
      projectType: v.projectType,
      targetAmount: v.targetAmount,
      minimumInvestment: v.minimumInvestment,
      maximumInvestment: v.maximumInvestment ?? null,
      currency: v.currency.toUpperCase(),
      investmentTermMonths: v.investmentTermMonths,
      expectedReturnMin: v.expectedReturnMin,
      expectedReturnMax: v.expectedReturnMax,
      startDate: v.startDate || null,
      endDate: v.endDate || null
    }).subscribe({
      next: () => {
        this.toast.success(this.translate.instant('ADMIN_INVESTMENTS.DETAIL.SAVED'));
        this.savingOverview.set(false);
        this.refresh();
      },
      error: err => {
        this.toast.error(apiErrorText(err) || this.translate.instant('ADMIN_INVESTMENTS.DETAIL.SAVE_ERROR'));
        this.savingOverview.set(false);
      }
    });
  }

  saveFinancials(): void {
    if (this.financialsForm.invalid) return;

    this.savingFinancials.set(true);
    this.api.setFinancials(this.projectId, this.financialsForm.getRawValue()).subscribe({
      next: () => {
        this.toast.success(this.translate.instant('ADMIN_INVESTMENTS.DETAIL.SAVED'));
        this.savingFinancials.set(false);
        this.refresh();
      },
      error: err => {
        this.toast.error(apiErrorText(err) || this.translate.instant('ADMIN_INVESTMENTS.DETAIL.SAVE_ERROR'));
        this.savingFinancials.set(false);
      }
    });
  }

  onDocumentTypeChange(event: Event): void {
    this.selectedDocumentType = (event.target as HTMLSelectElement).value as InvestmentDocumentType;
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.selectedFile = input.files?.[0] ?? null;
  }

  uploadDocument(): void {
    if (!this.selectedFile) return;

    this.uploadingDocument.set(true);
    this.api.uploadDocument(this.projectId, this.selectedFile, this.selectedDocumentType).subscribe({
      next: () => {
        this.toast.success(this.translate.instant('ADMIN_INVESTMENTS.DETAIL.DOCUMENT_UPLOADED'));
        this.uploadingDocument.set(false);
        this.selectedFile = null;
        this.refresh();
      },
      error: err => {
        this.toast.error(apiErrorText(err) || this.translate.instant('ADMIN_INVESTMENTS.DETAIL.UPLOAD_ERROR'));
        this.uploadingDocument.set(false);
      }
    });
  }

  deleteDocument(doc: AgencyInvestmentDocument): void {
    if (!confirm(this.translate.instant('ADMIN_INVESTMENTS.DETAIL.CONFIRM_DELETE_DOCUMENT', { name: doc.fileName }))) return;

    this.deletingDocumentId.set(doc.id);
    this.api.removeDocument(this.projectId, doc.id).subscribe({
      next: () => {
        this.deletingDocumentId.set(null);
        this.refresh();
      },
      error: err => {
        this.toast.error(apiErrorText(err) || this.translate.instant('OFFICE_INVESTMENTS.DELETE_DOCUMENT_ERROR'));
        this.deletingDocumentId.set(null);
      }
    });
  }

  submitForReview(): void {
    this.submitting.set(true);
    this.api.submit(this.projectId).subscribe({
      next: () => {
        this.toast.success(this.translate.instant('OFFICE_INVESTMENTS.SUBMIT_SUCCESS'));
        this.submitting.set(false);
        this.refresh();
      },
      error: err => {
        this.toast.error(apiErrorText(err) || this.translate.instant('OFFICE_INVESTMENTS.SUBMIT_ERROR'));
        this.submitting.set(false);
      }
    });
  }

  trackByDocId(_: number, doc: AgencyInvestmentDocument): string {
    return doc.id;
  }
}
