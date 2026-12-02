import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';

import { AdminInvestmentDetailPage } from './admin-investment-detail.page';
import { AdminInvestmentApiService } from '../../../../core/api/admin-investment-api.service';
import {
  AdminInvestmentDocument, AdminInvestmentInterest, InvestmentOfferingReview, InvestmentProjectReview, InvestmentProjectStatus
} from '../../../../core/models/investment.model';
import { AuthService } from '../../../../core/auth/auth.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { provideLocationNamesStub } from '../../../../core/api/location-names.service.testing';

function review(status: InvestmentProjectStatus, raisedAmount = 0): InvestmentProjectReview {
  return {
    project: {
      id: 'p1', title: 'Project', shortDescription: null, description: 'desc', projectType: 'Residential', status,
      targetAmount: 100000, raisedAmount, minimumInvestment: 1000, maximumInvestment: null, currency: 'USD',
      investmentTermMonths: 12, expectedReturnMin: 5, expectedReturnMax: 10, startDate: null, endDate: null
    },
    rejectionReason: null, financials: null, risk: null, publicDocumentCount: 0,
    readiness: { hasTitleAndDescription: true, hasFinancials: false, hasRiskAssessment: false, hasRequiredDocuments: false, isReady: false }
  } as unknown as InvestmentProjectReview;
}

const interest: AdminInvestmentInterest = {
  id: 'i1', userId: 'u1', userName: 'Sami', email: 'sami@example.com', phoneNumber: '+49123',
  status: 'Active', createdAt: '2026-10-29T10:00:00Z', updatedAt: '2026-10-29T10:00:00Z'
};

const ME = 'admin-me';

function offering(patch: Partial<InvestmentOfferingReview> = {}): InvestmentOfferingReview {
  return {
    agencyId: 'a1', name: 'Test Office', slug: 'test-office', verificationStatus: 'Verified', licenseNumber: 'L-1',
    contactEmail: 'o@example.com', contactPhone: '+963111', city: 'Damascus', officeIsActive: true,
    ownershipVerified: false, ownershipVerifiedAt: null, ownershipVerifiedByUserId: null, ownershipVerificationNote: null,
    creatorUserId: 'office-user', ...patch
  };
}

const ownershipDoc: AdminInvestmentDocument = {
  id: 'd1', documentType: 'OwnershipDocument', fileName: 'deed.pdf', version: 1, publishedAt: null,
  url: 'https://signed.example/deed', isPublic: false
};

describe('AdminInvestmentDetailPage (QA phase 10)', () => {
  let api: jasmine.SpyObj<AdminInvestmentApiService>;
  let toast: jasmine.SpyObj<ToastService>;

  function create(
    status: InvestmentProjectStatus, raised = 0, interests: AdminInvestmentInterest[] = [],
    offeringReview: InvestmentOfferingReview | null = null, documents: AdminInvestmentDocument[] = []
  ) {
    api.getProjectReview.and.returnValue(of({ ...review(status, raised), offering: offeringReview }));
    api.getAllDocuments.and.returnValue(of(documents));
    api.getInterests.and.returnValue(of(interests));
    TestBed.configureTestingModule({
      imports: [AdminInvestmentDetailPage, TranslateModule.forRoot()],
      providers: [
        provideLocationNamesStub(),
        provideRouter([]),
        { provide: AdminInvestmentApiService, useValue: api },
        { provide: ToastService, useValue: toast },
        { provide: AuthService, useValue: { getCurrentUserId: () => ME } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'p1' } } } }
      ]
    });
    const fixture = TestBed.createComponent(AdminInvestmentDetailPage);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    api = jasmine.createSpyObj('AdminInvestmentApiService', [
      'getProjectReview', 'getAllDocuments', 'getInterests', 'resume', 'updateProgress', 'schedule', 'suspend',
      'verifyOwnership', 'assignOfferingAgency', 'uploadDocument'
    ]);
    toast = jasmine.createSpyObj('ToastService', ['success', 'error', 'show']);
  });

  it('offers Resume (and Close) for a suspended project, so it is no longer a dead end', () => {
    const page = create('Suspended').componentInstance;
    expect(page.availableActions()).toEqual(['resume', 'close']);
  });

  it('does not offer Resume for a published project', () => {
    expect(create('Published').componentInstance.availableActions()).toEqual(['suspend', 'close']);
  });

  it('confirming Resume calls the API and reloads', () => {
    api.resume.and.returnValue(of(undefined));
    const page = create('Suspended').componentInstance;

    page.requestAction('resume');
    page.confirmAction();

    expect(api.resume).toHaveBeenCalledOnceWith('p1');
    expect(api.getProjectReview).toHaveBeenCalledTimes(2);
  });

  it('sends the scheduled time as a UTC instant, not as a zone-less local string', () => {
    api.schedule.and.returnValue(of(undefined));
    const page = create('Approved').componentInstance;

    page.requestAction('schedule');
    page.scheduledPublishAt = '2026-11-02T10:30';
    page.confirmAction();

    const sent = api.schedule.calls.mostRecent().args[1] as string;
    expect(sent).toBe(new Date('2026-11-02T10:30').toISOString());
    expect(sent.endsWith('Z')).toBeTrue();
  });

  it('schedules without a date as null', () => {
    api.schedule.and.returnValue(of(undefined));
    const page = create('Approved').componentInstance;

    page.requestAction('schedule');
    page.confirmAction();

    expect(api.schedule).toHaveBeenCalledOnceWith('p1', null);
  });

  it('shows the progress section only from Approved to Suspended', () => {
    for (const status of ['Approved', 'Scheduled', 'Published', 'Suspended'] as InvestmentProjectStatus[]) {
      TestBed.resetTestingModule();
      expect(create(status).componentInstance.canEditProgress()).withContext(status).toBeTrue();
    }
    for (const status of ['Draft', 'UnderReview', 'Rejected', 'Closed'] as InvestmentProjectStatus[]) {
      TestBed.resetTestingModule();
      expect(create(status).componentInstance.canEditProgress()).withContext(status).toBeFalse();
    }
  });

  it('saves the raised amount through the progress endpoint and starts from the current value', () => {
    api.updateProgress.and.returnValue(of(undefined));
    const page = create('Published', 40000).componentInstance;
    expect(page.progressRaisedAmount).toBe(40000);

    page.progressRaisedAmount = 55000;
    page.saveProgress();

    expect(api.updateProgress).toHaveBeenCalledOnceWith('p1', 55000);
    expect(toast.success).toHaveBeenCalled();
  });

  it('shows the API sentence when the progress is refused', () => {
    api.updateProgress.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 400, error: { message: 'المبلغ المجمّع لا يمكن أن يتجاوز المبلغ المستهدف.' }
    })));
    const page = create('Published').componentInstance;
    // The sentence is Arabic, shown as written only on an Arabic page (QA phase 25, P16-D04 stopgap). Set after create():
    // building the page initialises the language service, which writes <html lang>.
    document.documentElement.lang = 'ar';

    page.progressRaisedAmount = 999999;
    page.saveProgress();

    expect(toast.error).toHaveBeenCalledWith('المبلغ المجمّع لا يمكن أن يتجاوز المبلغ المستهدف.');
  });

  it('does not send a negative progress', () => {
    const page = create('Published').componentInstance;
    page.progressRaisedAmount = -5;
    page.saveProgress();
    expect(api.updateProgress).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it('lists the people who expressed interest, with their contact details', () => {
    const fixture = create('Published', 0, [interest]);
    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.interests().length).toBe(1);
    expect(el.textContent).toContain('Sami');
    expect(el.textContent).toContain('sami@example.com');
    expect(el.textContent).toContain('+49123');
  });

  it('says so when nobody has expressed interest, and when the list cannot be loaded', () => {
    expect(create('Published').componentInstance.interests()).toEqual([]);

    TestBed.resetTestingModule();
    api.getInterests.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    api.getProjectReview.and.returnValue(of(review('Published')));
    api.getAllDocuments.and.returnValue(of([]));
    TestBed.configureTestingModule({
      imports: [AdminInvestmentDetailPage, TranslateModule.forRoot()],
      providers: [
        provideLocationNamesStub(),
        provideRouter([]),
        { provide: AdminInvestmentApiService, useValue: api },
        { provide: ToastService, useValue: toast },
        { provide: AuthService, useValue: { getCurrentUserId: () => ME } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'p1' } } } }
      ]
    });
    const page = TestBed.createComponent(AdminInvestmentDetailPage);
    page.detectChanges();
    expect(page.componentInstance.interestsError()).toBeTrue();
  });
  // ── Offering office and ownership verification (audit D-02/D-03) ──

  describe('offering party', () => {
    it('blocks approval and says why while the office or the ownership is not verified', () => {
      const page = create('UnderReview', 0, [], offering({ verificationStatus: 'Pending', ownershipVerified: false })).componentInstance;

      expect(page.approvalBlockers()).toEqual(['OFFICE_NOT_VERIFIED', 'OWNERSHIP_NOT_VERIFIED']);
      expect(page.isActionDisabled('approve')).toBeTrue();
      expect(page.isActionDisabled('reject')).toBeFalse();
    });

    it('allows approval once the office and the ownership are verified and the administrator is not the creator', () => {
      const page = create('UnderReview', 0, [], offering({ ownershipVerified: true })).componentInstance;

      expect(page.approvalBlockers()).toEqual([]);
      expect(page.isActionDisabled('approve')).toBeFalse();
    });

    it('treats a project with no office as blocked (a project from before the offering party)', () => {
      const page = create('UnderReview', 0, [], null).componentInstance;

      expect(page.approvalBlockers()).toEqual(['NO_OFFICE']);
    });

    it('recognises the administrator who created the project and withholds verification and approval', () => {
      const page = create('UnderReview', 0, [], offering({ creatorUserId: ME.toUpperCase(), ownershipVerified: true }), [ownershipDoc]).componentInstance;

      expect(page.isCreator()).toBeTrue();
      expect(page.approvalBlockers()).toEqual(['IS_CREATOR']);
      expect(page.canVerifyOwnership()).toBeFalse();
    });

    it('offers ownership verification only with an ownership document attached, while under review, to a non-creator', () => {
      expect(create('UnderReview', 0, [], offering(), []).componentInstance.canVerifyOwnership()).toBeFalse();

      TestBed.resetTestingModule();
      expect(create('UnderReview', 0, [], offering(), [ownershipDoc]).componentInstance.canVerifyOwnership()).toBeTrue();

      TestBed.resetTestingModule();
      expect(create('Draft', 0, [], offering(), [ownershipDoc]).componentInstance.canVerifyOwnership()).toBeFalse();

      TestBed.resetTestingModule();
      expect(create('UnderReview', 0, [], offering({ ownershipVerified: true }), [ownershipDoc]).componentInstance.canVerifyOwnership()).toBeFalse();
    });

    it('verifies ownership through the API with the trimmed note, then reloads', () => {
      api.verifyOwnership.and.returnValue(of(undefined));
      const page = create('UnderReview', 0, [], offering(), [ownershipDoc]).componentInstance;

      page.verifyNote = '  سند طابو  ';
      page.verifyOwnership();

      expect(api.verifyOwnership).toHaveBeenCalledOnceWith('p1', 'سند طابو');
      expect(api.getProjectReview).toHaveBeenCalledTimes(2);
    });

    it('does not call the API when verification is not allowed', () => {
      const page = create('UnderReview', 0, [], offering(), []).componentInstance;

      page.verifyOwnership();

      expect(api.verifyOwnership).not.toHaveBeenCalled();
    });

    it('shows the API sentence when verification is refused', () => {
      api.verifyOwnership.and.returnValue(throwError(() => new HttpErrorResponse({
        status: 403, error: { message: 'لا يمكنك توثيق ملكية مشروع أنشأته أنت.' }
      })));
      const page = create('UnderReview', 0, [], offering(), [ownershipDoc]).componentInstance;
      document.documentElement.lang = 'ar';

      page.verifyOwnership();

      expect(toast.error).toHaveBeenCalledWith('لا يمكنك توثيق ملكية مشروع أنشأته أنت.');
    });

    it('lets the administrator change the office only on a draft or a returned project', () => {
      for (const status of ['Draft', 'Rejected'] as InvestmentProjectStatus[]) {
        TestBed.resetTestingModule();
        expect(create(status, 0, [], offering()).componentInstance.canChangeOffice()).withContext(status).toBeTrue();
      }
      for (const status of ['UnderReview', 'Approved', 'Published'] as InvestmentProjectStatus[]) {
        TestBed.resetTestingModule();
        expect(create(status, 0, [], offering()).componentInstance.canChangeOffice()).withContext(status).toBeFalse();
      }
    });

    it('assigns the chosen office through the API and reloads', () => {
      api.assignOfferingAgency.and.returnValue(of(undefined));
      const page = create('Draft', 0, [], offering()).componentInstance;

      page.onOfficeChosen({ id: 'a2' } as never);

      expect(api.assignOfferingAgency).toHaveBeenCalledOnceWith('p1', 'a2');
      expect(api.getProjectReview).toHaveBeenCalledTimes(2);
    });

    it('uploads an ownership document as private even if the public box was ticked before', () => {
      api.uploadDocument.and.returnValue(of({ id: 'd2' }));
      const page = create('Draft', 0, [], offering()).componentInstance;
      const file = new File(['%PDF-1.4'], 'deed.pdf', { type: 'application/pdf' });

      page.selectedFile = file;
      page.selectedDocumentType = 'OwnershipDocument';
      page.documentIsPublic = true;
      page.uploadDocument();

      expect(api.uploadDocument).toHaveBeenCalledOnceWith('p1', file, 'OwnershipDocument', false);
    });

    it('renders the office, its verification state and the document link; never a publish button for the deed', () => {
      const fixture = create('UnderReview', 0, [], offering({ ownershipVerified: false }), [ownershipDoc]);
      const el = fixture.nativeElement as HTMLElement;

      const card = el.querySelector('[data-testid="offering-card"]')!;
      expect(card.textContent).toContain('Test Office');
      expect(card.querySelector('a[href="https://signed.example/deed"]')).not.toBeNull();

      const documentSection = Array.from(el.querySelectorAll('section.card')).find(s => s.textContent?.includes('deed.pdf') && !s.matches('[data-testid="offering-card"]'))!;
      expect(documentSection.textContent).toContain('deed.pdf');
      expect(Array.from(documentSection.querySelectorAll('li')).find(li => li.textContent?.includes('deed.pdf'))!
        .querySelectorAll('button').length).toBe(1); // delete only, no publish/unpublish
    });
  });
});
