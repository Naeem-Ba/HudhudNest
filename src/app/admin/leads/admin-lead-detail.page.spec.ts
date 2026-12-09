import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { AdminLeadsService } from '../../core/api/admin-leads.service';
import { LocationNamesService } from '../../core/api/location-names.service';
import { AdminLeadDetail } from '../../core/models/public-lead.model';
import { ToastService } from '../../shared/services/toast.service';
import { AdminLeadDetailPage } from './admin-lead-detail.page';

const detail = (o: Partial<AdminLeadDetail> = {}): AdminLeadDetail => ({
  leadId: 'l1', referenceCode: 'HN-ABCD2345', kind: 'Buy', customerName: 'Rana', phone: '+963944123456', preferredContact: 'Phone', email: null,
  contactTime: 'Anytime', governorateId: 1, districtId: null, neighborhoodId: null, propertyTypeId: null, budgetMin: null, budgetMax: null, currencyCode: null,
  details: null, personsCount: null, rentMonths: null, status: 'Distributed', isAccountRequest: false, marketingConsent: true,
  createdAt: '2026-12-05T10:00:00Z', distributedAt: '2026-12-05T10:00:01Z', rounds: 1, property: null, offices: [],
  personalDataErased: false, privacyPolicyVersion: '2026-12-07', marketingConsentWithdrawnAt: null, ...o
});

describe('AdminLeadDetailPage (follow-up)', () => {
  let api: jasmine.SpyObj<AdminLeadsService>;

  function create() {
    TestBed.configureTestingModule({
      imports: [AdminLeadDetailPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'l1' } } } },
        { provide: AdminLeadsService, useValue: api },
        { provide: LocationNamesService, useValue: { city: () => 'Damascus', region: () => '' } },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['error', 'success', 'info']) }
      ]
    });
    const f = TestBed.createComponent(AdminLeadDetailPage);
    f.detectChanges();
    return f;
  }

  beforeEach(() => { api = jasmine.createSpyObj('AdminLeadsService', ['detail', 'redistribute', 'withdrawMarketing']); });

  it('shows the target, the rounds, the reason nothing was added and a breach', () => {
    api.detail.and.returnValue(of(detail({
      responseTargetAt: '2026-12-13T09:00:00Z', escalationRounds: 1, lastEscalationOutcome: 'NoOfficeAvailable',
      unhandledSince: '2026-12-09T09:00:00Z', responseTargetBreachedAt: '2026-12-13T09:05:00Z'
    })));
    const el = create().nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="lead-followup"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="lead-escalation-outcome"]')?.textContent).toContain('LEADS.ADMIN.ESC.NoOfficeAvailable');
    expect(el.querySelector('[data-testid="lead-breached"]')).not.toBeNull();
  });

  it('hides the follow-up card for a server that does not send it', () => {
    api.detail.and.returnValue(of(detail()));
    expect((create().nativeElement as HTMLElement).querySelector('[data-testid="lead-followup"]')).toBeNull();
  });
});

describe('AdminLeadDetailPage (privacy parts)', () => {
  let api: jasmine.SpyObj<AdminLeadsService>;
  let toast: jasmine.SpyObj<ToastService>;

  function create() {
    TestBed.configureTestingModule({
      imports: [AdminLeadDetailPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'l1' } } } },
        { provide: AdminLeadsService, useValue: api },
        { provide: LocationNamesService, useValue: { city: () => 'Damascus', region: () => '' } },
        { provide: ToastService, useValue: toast }
      ]
    });
    const f = TestBed.createComponent(AdminLeadDetailPage);
    f.detectChanges();
    return f;
  }
  const q = (f: { nativeElement: unknown }, sel: string) => (f.nativeElement as HTMLElement).querySelector(sel);

  beforeEach(() => {
    api = jasmine.createSpyObj('AdminLeadsService', ['detail', 'redistribute', 'withdrawMarketing']);
    toast = jasmine.createSpyObj('ToastService', ['error', 'success', 'info']);
    api.detail.and.returnValue(of(detail()));
    api.withdrawMarketing.and.returnValue(of(undefined));
  });

  it('shows which policy version the visitor saw', () => {
    const f = create();
    expect((f.nativeElement as HTMLElement).textContent).toContain('2026-12-07');
  });

  it('withdraws the optional marketing consent and reloads, without touching the request', () => {
    const f = create();
    (q(f, '[data-testid="withdraw-marketing"]') as HTMLButtonElement).click();
    expect(api.withdrawMarketing).toHaveBeenCalledOnceWith('l1');
    expect(toast.success).toHaveBeenCalled();
    expect(api.detail).toHaveBeenCalledTimes(2);
    expect(api.redistribute).not.toHaveBeenCalled();
  });

  it('offers no withdrawal when there is no marketing consent', () => {
    api.detail.and.returnValue(of(detail({ marketingConsent: false, marketingConsentWithdrawnAt: '2026-12-06T10:00:00Z' })));
    const f = create();
    expect(q(f, '[data-testid="withdraw-marketing"]')).toBeNull();
  });

  it('tells the administrator when a request was anonymised by the retention job', () => {
    api.detail.and.returnValue(of(detail({ personalDataErased: true, customerName: '—', phone: 'erased' })));
    const f = create();
    expect(q(f, '[data-testid="lead-erased"]')).not.toBeNull();
  });

  it('shows the server message when the withdrawal fails', () => {
    api.withdrawMarketing.and.returnValue(throwError(() => ({ status: 500 })));
    const f = create();
    (q(f, '[data-testid="withdraw-marketing"]') as HTMLButtonElement).click();
    expect(toast.error).toHaveBeenCalled();
  });
});
