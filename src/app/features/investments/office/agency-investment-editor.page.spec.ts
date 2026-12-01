import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { AgencyInvestmentEditorPage } from './agency-investment-editor.page';
import { AgencyInvestmentApiService } from '../../../core/api/agency-investment-api.service';
import {
  AgencyInvestmentDetails, AgencyInvestmentReadiness, InvestmentProjectStatus
} from '../../../core/models/investment.model';
import { ToastService } from '../../../shared/services/toast.service';

function readiness(over: Partial<AgencyInvestmentReadiness> = {}): AgencyInvestmentReadiness {
  return {
    hasTitleAndDescription: true, hasFinancials: true, hasOwnershipDocument: true, officeIsVerified: true,
    isOwner: true, canSubmit: true, ...over
  };
}

function details(status: InvestmentProjectStatus = 'Draft', over: Partial<AgencyInvestmentDetails> = {}): AgencyInvestmentDetails {
  return {
    project: {
      id: 'p1', propertyId: 'x', title: 'Villa project', shortDescription: null, description: 'desc', projectType: 'Residential',
      status, propertyTitle: 'Villa', propertyCity: 'Damascus', propertyCountryCode: 'SY', propertyLatitude: null,
      propertyLongitude: null, propertyMainImageUrl: null, targetAmount: 100000, raisedAmount: 0, minimumInvestment: 1000,
      maximumInvestment: null, currency: 'USD', investmentTermMonths: 12, expectedReturnMin: 5, expectedReturnMax: 10,
      riskLevel: null, startDate: null, endDate: null, publishedAt: null, remainingAmount: 100000, fundingProgressPercent: 0
    },
    rejectionReason: null, isOwnershipVerified: false, canEdit: status === 'Draft' || status === 'Rejected',
    financials: null, documents: [], readiness: readiness(), ...over
  };
}

describe('AgencyInvestmentEditorPage', () => {
  let api: jasmine.SpyObj<AgencyInvestmentApiService>;
  let toast: jasmine.SpyObj<ToastService>;

  function create(first: AgencyInvestmentDetails) {
    api.get.and.returnValue(of(first));
    TestBed.configureTestingModule({
      imports: [AgencyInvestmentEditorPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: AgencyInvestmentApiService, useValue: api },
        { provide: ToastService, useValue: toast },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'p1' } } } }
      ]
    });
    const fixture = TestBed.createComponent(AgencyInvestmentEditorPage);
    fixture.detectChanges();
    return fixture;
  }

  const q = (fixture: { nativeElement: unknown }, testId: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${testId}"]`);

  beforeEach(() => {
    api = jasmine.createSpyObj('AgencyInvestmentApiService', [
      'get', 'update', 'setFinancials', 'uploadDocument', 'removeDocument', 'submit'
    ]);
    toast = jasmine.createSpyObj('ToastService', ['success', 'error', 'show']);
  });

  it('shows the return reason and keeps the project editable when it was sent back', () => {
    const fixture = create(details('Rejected', { rejectionReason: 'Deed is blurry' }));

    expect(q(fixture, 'office-investment-returned')?.textContent).toContain('Deed is blurry');
    expect(q(fixture, 'office-investment-readonly')).toBeNull();
    expect(q(fixture, 'office-investment-save-overview')).not.toBeNull();
  });

  it('is read-only once the project is with the administrators: no save, no upload, no submit', () => {
    const fixture = create(details('UnderReview'));

    expect(q(fixture, 'office-investment-readonly')).not.toBeNull();
    expect(q(fixture, 'office-investment-save-overview')).toBeNull();
    expect(q(fixture, 'office-investment-upload')).toBeNull();
    expect(q(fixture, 'office-investment-submit')).toBeNull();
  });

  it('disables submit and says why for a member who is not the office owner', () => {
    const fixture = create(details('Draft', { readiness: readiness({ isOwner: false, canSubmit: false }) }));

    expect(q(fixture, 'office-investment-owner-only')).not.toBeNull();
    expect((q(fixture, 'office-investment-submit') as HTMLButtonElement).disabled).toBeTrue();
  });

  it('disables submit and says why while the office is not verified', () => {
    const fixture = create(details('Draft', { readiness: readiness({ officeIsVerified: false, canSubmit: false }) }));

    expect(q(fixture, 'office-investment-office-not-verified')).not.toBeNull();
    expect((q(fixture, 'office-investment-submit') as HTMLButtonElement).disabled).toBeTrue();
  });

  it('submits for review when the API says it is ready, then reloads', () => {
    const fixture = create(details('Draft'));
    api.submit.and.returnValue(of(undefined));

    (q(fixture, 'office-investment-submit') as HTMLButtonElement).click();

    expect(api.submit).toHaveBeenCalledOnceWith('p1');
    expect(toast.success).toHaveBeenCalled();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('shows the API refusal when submit is refused and does not claim success', () => {
    const fixture = create(details('Draft'));
    api.submit.and.returnValue(throwError(() => new Error('409')));

    (q(fixture, 'office-investment-submit') as HTMLButtonElement).click();

    expect(toast.error).toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('sends no raised amount when saving the basics, and empty dates as null', () => {
    const fixture = create(details('Draft'));
    api.update.and.returnValue(of(undefined));

    fixture.componentInstance.saveOverview();

    const request = api.update.calls.mostRecent().args[1];
    expect('raisedAmount' in request).toBeFalse();
    expect(request.startDate).toBeNull();
    expect(request.shortDescription).toBeNull();
  });

  it('uploads the ownership document by default, with no visibility flag, then reloads', () => {
    const fixture = create(details('Draft'));
    api.uploadDocument.and.returnValue(of({ id: 'd1' }));
    const file = new File(['x'], 'deed.pdf');

    fixture.componentInstance.selectedFile = file;
    fixture.componentInstance.uploadDocument();

    expect(api.uploadDocument).toHaveBeenCalledOnceWith('p1', file, 'OwnershipDocument');
    expect(fixture.componentInstance.selectedFile).toBeNull();
  });

  it('shows a retry when the project cannot be loaded (for example not this office\'s project)', () => {
    api.get.and.returnValue(throwError(() => new Error('404')));
    TestBed.configureTestingModule({
      imports: [AgencyInvestmentEditorPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: AgencyInvestmentApiService, useValue: api },
        { provide: ToastService, useValue: toast },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'p1' } } } }
      ]
    });
    const fixture = TestBed.createComponent(AgencyInvestmentEditorPage);
    fixture.detectChanges();

    expect(q(fixture, 'office-investment-load-error')).not.toBeNull();
    expect(fixture.componentInstance.details()).toBeNull();
  });
});
