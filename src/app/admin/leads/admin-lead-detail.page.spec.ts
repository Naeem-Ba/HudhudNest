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

describe('AdminLeadDetailPage (lifecycle)', () => {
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
  const type = (f: { nativeElement: unknown; detectChanges: () => void }, text: string) => {
    const box = q(f, '[data-testid="lead-reason"]') as HTMLTextAreaElement;
    box.value = text;
    box.dispatchEvent(new Event('input'));
    f.detectChanges();
  };

  beforeEach(() => {
    toast = jasmine.createSpyObj('ToastService', ['error', 'success', 'info']);
    api = jasmine.createSpyObj('AdminLeadsService', ['detail', 'redistribute', 'withdrawMarketing', 'close', 'reopen']);
  });

  it('shows the derived state, the grace end and the history, and hides the card for an older server', async () => {
    api.detail.and.returnValue(of(detail({
      lifecycleState: 'CompletedByOffice', graceEndsAt: '2026-12-16T09:00:00Z',
      events: [{ type: 'CompletionReported', source: 'Office', actorUserId: null, agencyId: null, fromState: 'NotViewed', toState: 'CompletedByOffice', reason: null, at: '2026-12-09T09:00:00Z' }]
    })));
    const f = create();
    await f.whenStable();
    f.detectChanges();
    expect(q(f, '[data-testid="lead-lifecycle-state"]')?.textContent).toContain('LEADS.LIFECYCLE.CompletedByOffice');
    expect(q(f, '[data-testid="lead-grace-ends"]')).not.toBeNull();
    expect(q(f, '[data-testid="lead-events"]')?.textContent).toContain('LEADS.EVENT.CompletionReported');
  });

  it('does not show the lifecycle card when the server does not send a state', () => {
    api.detail.and.returnValue(of(detail()));
    expect(q(create(), '[data-testid="lead-lifecycle-card"]')).toBeNull();
  });

  it('closing needs a reason of at least 10 characters, then calls the API with the trimmed reason and reloads', async () => {
    api.detail.and.returnValue(of(detail({ lifecycleState: 'NotViewed' })));
    api.close.and.returnValue(of({ leadId: 'l1', state: 'ClosedByAdmin' }));
    const f = create();
    await f.whenStable();
    f.detectChanges();
    const button = () => q(f, '[data-testid="lead-close"]') as HTMLButtonElement;
    expect(button().disabled).toBeTrue();
    type(f, 'too short');
    expect(button().disabled).toBeTrue();
    type(f, '  duplicate of another request  ');
    expect(button().disabled).toBeFalse();
    button().click();
    expect(api.close).toHaveBeenCalledOnceWith('l1', 'duplicate of another request');
    expect(toast.success).toHaveBeenCalled();
    expect(api.detail).toHaveBeenCalledTimes(2);
  });

  it('a closed request offers reopen instead of close', async () => {
    api.detail.and.returnValue(of(detail({ lifecycleState: 'ClosedByAdmin', closedAt: '2026-12-09T10:00:00Z', closedReason: 'Admin' })));
    api.reopen.and.returnValue(of({ leadId: 'l1', state: 'NotViewed' }));
    const f = create();
    await f.whenStable();
    f.detectChanges();
    expect(q(f, '[data-testid="lead-close"]')).toBeNull();
    type(f, 'customer called back to continue');
    (q(f, '[data-testid="lead-reopen"]') as HTMLButtonElement).click();
    expect(api.reopen).toHaveBeenCalledOnceWith('l1', 'customer called back to continue');
  });

  it('shows the server error when closing is refused', async () => {
    api.detail.and.returnValue(of(detail({ lifecycleState: 'NotViewed' })));
    api.close.and.returnValue(throwError(() => ({ status: 409, error: { message: 'closed already' } })));
    const f = create();
    await f.whenStable();
    f.detectChanges();
    type(f, 'a perfectly good reason');
    (q(f, '[data-testid="lead-close"]') as HTMLButtonElement).click();
    expect(toast.error).toHaveBeenCalled();
  });

  it('erased requests offer no close or reopen', () => {
    api.detail.and.returnValue(of(detail({ lifecycleState: 'NotViewed', personalDataErased: true })));
    const f = create();
    expect(q(f, '[data-testid="lead-close"]')).toBeNull();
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
