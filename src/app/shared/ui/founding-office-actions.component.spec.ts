import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { FoundingOfficeActionsComponent } from './founding-office-actions.component';
import { AdminFoundingOfficesService } from '../../core/api/admin-founding-offices.service';
import { LocationNamesService } from '../../core/api/location-names.service';
import { FoundingOfficeEligibility } from '../../core/models/founding-office.model';
import { ToastService } from '../services/toast.service';

function eligibility(overrides: Partial<FoundingOfficeEligibility> = {}): FoundingOfficeEligibility {
  return {
    agencyId: 'a1', name: 'Alpha', slug: 'alpha', governorateId: 1, districtId: null, city: null, isActive: true,
    verificationStatus: 'Verified', badgeStatus: null, eligible: true, blockers: [], provinceKnown: true,
    provinceCurrentCount: 0, provinceTargetCount: null, wouldExceedTarget: false, ...overrides
  };
}

describe('FoundingOfficeActionsComponent', () => {
  let api: jasmine.SpyObj<AdminFoundingOfficesService>;
  let toast: jasmine.SpyObj<ToastService>;
  let changed: jasmine.Spy;

  function create(status: 'Active' | 'Revoked' | null = null) {
    TestBed.configureTestingModule({
      imports: [FoundingOfficeActionsComponent, TranslateModule.forRoot()],
      providers: [
        { provide: AdminFoundingOfficesService, useValue: api },
        { provide: ToastService, useValue: toast },
        { provide: LocationNamesService, useValue: { city: () => 'Damascus', region: () => 'Mezzeh' } }
      ]
    });
    const fixture = TestBed.createComponent(FoundingOfficeActionsComponent);
    fixture.componentRef.setInput('agencyId', 'a1');
    fixture.componentRef.setInput('agencyName', 'Alpha');
    fixture.componentRef.setInput('status', status);
    changed = jasmine.createSpy('changed');
    fixture.componentInstance.changed.subscribe(changed);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    api = jasmine.createSpyObj('AdminFoundingOfficesService', ['eligibility', 'grant', 'revoke']);
    toast = jasmine.createSpyObj('ToastService', ['success', 'error', 'warning', 'show']);
    api.eligibility.and.returnValue(of(eligibility()));
  });

  it('offers grant when the office does not hold the badge, and withdraw when it does', () => {
    expect(create(null).nativeElement.querySelector('[data-testid="founding-grant"]')).toBeTruthy();
    TestBed.resetTestingModule();
    const active = create('Active');
    expect(active.nativeElement.querySelector('[data-testid="founding-revoke"]')).toBeTruthy();
    expect(active.nativeElement.querySelector('[data-testid="founding-grant"]')).toBeNull();
  });

  it('loads the eligibility preview before confirming, and grants once confirmed', () => {
    api.grant.and.returnValue(of({ agencyId: 'a1', badgeStatus: 'Active', changedAt: 'x', alreadyApplied: false, exceedsRegionalTarget: false }));
    const c = create().componentInstance;
    c.openGrant();
    expect(api.eligibility).toHaveBeenCalledWith('a1');
    expect(c.canGrant()).toBeTrue();
    c.grant();
    expect(api.grant).toHaveBeenCalledWith('a1');
    expect(toast.success).toHaveBeenCalled();
    expect(c.grantOpen()).toBeFalse();
    expect(changed).toHaveBeenCalled();
  });

  it('cannot grant an ineligible office, and shows its blockers', () => {
    api.eligibility.and.returnValue(of(eligibility({ eligible: false, blockers: ['AGENCY_NOT_VERIFIED'] })));
    const fixture = create();
    fixture.componentInstance.openGrant();
    fixture.detectChanges();
    expect(fixture.componentInstance.canGrant()).toBeFalse();
    fixture.componentInstance.grant();
    expect(api.grant).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="founding-blockers"]')?.textContent).toContain('FOUNDING.BLOCKER.AGENCY_NOT_VERIFIED');
  });

  it('shows the target notice but still allows the grant (advisory only)', () => {
    api.eligibility.and.returnValue(of(eligibility({ wouldExceedTarget: true, provinceCurrentCount: 10, provinceTargetCount: 10 })));
    const fixture = create();
    fixture.componentInstance.openGrant();
    fixture.detectChanges();
    expect(document.querySelector('[data-testid="founding-target-warning"]')).toBeTruthy();
    expect(fixture.componentInstance.canGrant()).toBeTrue();
  });

  it('warns when the office has no governorate instead of guessing one', () => {
    api.eligibility.and.returnValue(of(eligibility({ provinceKnown: false, governorateId: null })));
    const fixture = create();
    fixture.componentInstance.openGrant();
    fixture.detectChanges();
    expect(document.querySelector('[data-testid="founding-unclassified-warning"]')).toBeTruthy();
    expect(fixture.componentInstance.canGrant()).toBeTrue();
  });

  it('requires a reason to withdraw', () => {
    api.revoke.and.returnValue(of({ agencyId: 'a1', badgeStatus: 'Revoked', changedAt: 'x', alreadyApplied: false, exceedsRegionalTarget: false }));
    const c = create('Active').componentInstance;
    c.openRevoke();
    expect(c.canRevoke()).toBeFalse();
    c.reason = '   ';
    expect(c.canRevoke()).toBeFalse();
    c.revoke();
    expect(api.revoke).not.toHaveBeenCalled();
    c.reason = 'Policy changed';
    expect(c.canRevoke()).toBeTrue();
    c.revoke();
    expect(api.revoke).toHaveBeenCalledWith('a1', 'Policy changed');
    expect(changed).toHaveBeenCalled();
    expect(c.revokeOpen()).toBeFalse();
  });

  it('keeps the dialog open and shows the server message when granting fails', () => {
    api.grant.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'لا يمكن منح الشارة لمكتب غير موثّق.' } })));
    const c = create().componentInstance;
    c.openGrant();
    c.grant();
    expect(toast.error).toHaveBeenCalled();
    expect(c.grantOpen()).toBeTrue();
    expect(c.saving()).toBeFalse();
    expect(changed).not.toHaveBeenCalled();
  });

  it('shows an error line when the eligibility cannot be loaded', () => {
    api.eligibility.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    const c = create().componentInstance;
    c.openGrant();
    expect(c.eligibilityFailed()).toBeTrue();
    expect(c.canGrant()).toBeFalse();
  });
});
