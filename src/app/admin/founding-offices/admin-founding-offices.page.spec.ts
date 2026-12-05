import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { AdminFoundingOfficesPage } from './admin-founding-offices.page';
import { AdminFoundingOfficesService } from '../../core/api/admin-founding-offices.service';
import { LocationNamesService } from '../../core/api/location-names.service';
import {
  FoundingOfficeHistoryItem, FoundingOfficeListItem, FoundingOfficeProvince, FoundingOfficeStatistics
} from '../../core/models/founding-office.model';
import { ToastService } from '../../shared/services/toast.service';

const stats: FoundingOfficeStatistics = {
  currentCount: 5, historicalCount: 7, revocationCount: 2, provincesWithOffices: 3, grantedLast30Days: 4, unclassifiedCurrentCount: 1
};

function province(id: number | null, overrides: Partial<FoundingOfficeProvince> = {}): FoundingOfficeProvince {
  return {
    governorateId: id, nameAr: `م${id}`, nameEn: `Province ${id}`, nameDe: null, nameTr: null, currentCount: 0,
    grantedHistoricalCount: 0, revokedCount: 0, percentOfTotal: 0, targetCount: null, targetState: 'NoTarget', remaining: null,
    ...overrides
  };
}

function office(overrides: Partial<FoundingOfficeListItem> = {}): FoundingOfficeListItem {
  return {
    agencyId: 'a1', slug: 'alpha', name: 'Alpha', governorateId: 1, districtId: null, officeIsActive: true,
    verificationStatus: 'Verified', badgeStatus: 'Active', grantedAt: '2026-12-01T00:00:00Z', firstGrantedAt: '2026-12-01T00:00:00Z',
    grantedByUserId: 'u1', grantedByName: 'Admin', grantCount: 1, ...overrides
  };
}

function paged<T>(items: T[], totalCount = items.length) {
  return { items, totalCount, page: 1, pageSize: 20, totalPages: 1, hasNext: false, hasPrevious: false };
}

describe('AdminFoundingOfficesPage', () => {
  let api: jasmine.SpyObj<AdminFoundingOfficesService>;
  let toast: jasmine.SpyObj<ToastService>;

  function create(lang = 'en') {
    TestBed.configureTestingModule({
      imports: [AdminFoundingOfficesPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: AdminFoundingOfficesService, useValue: api },
        { provide: ToastService, useValue: toast },
        { provide: LocationNamesService, useValue: { city: () => 'Damascus', region: () => 'Mezzeh' } }
      ]
    });
    TestBed.inject(TranslateService).use(lang);
    const fixture = TestBed.createComponent(AdminFoundingOfficesPage);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    api = jasmine.createSpyObj('AdminFoundingOfficesService',
      ['statistics', 'provinces', 'provinceDetail', 'list', 'history', 'targets', 'setTarget', 'cancelTarget', 'eligibility', 'grant', 'revoke']);
    toast = jasmine.createSpyObj('ToastService', ['success', 'error', 'warning', 'show']);
    api.statistics.and.returnValue(of(stats));
    api.provinces.and.returnValue(of([province(1, { currentCount: 3 }), province(2), province(null, { currentCount: 1 })]));
    api.list.and.returnValue(of(paged([office()])));
    api.history.and.returnValue(of(paged<FoundingOfficeHistoryItem>([])));
    api.targets.and.returnValue(of([province(1, { targetCount: 5, targetState: 'Below', remaining: 2 })]));
    api.provinceDetail.and.returnValue(of({ province: province(1, { currentCount: 3 }), districts: [{ districtId: 10, nameAr: 'ا', nameEn: 'Mezzeh', currentCount: 2 }, { districtId: null, currentCount: 1 }] }));
  });

  it('shows the server statistics without computing anything itself', () => {
    const el = create().nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="stat-current"] .card__n')?.textContent).toBe('5');
    expect(el.querySelector('[data-testid="stat-historical"] .card__n')?.textContent).toBe('7');
    expect(el.querySelector('[data-testid="stat-revocations"] .card__n')?.textContent).toBe('2');
    expect(el.querySelector('[data-testid="stat-provinces"] .card__n')?.textContent).toBe('3');
    expect(el.querySelector('[data-testid="stat-last30"] .card__n')?.textContent).toBe('4');
  });

  it('lists every governorate row returned (zeros included) in the visitor language', () => {
    const el = create('en').nativeElement as HTMLElement;
    const rows = Array.from(el.querySelectorAll('[data-testid="province-row"]')).map(r => r.textContent);
    expect(rows.length).toBe(3);
    expect(rows[0]).toContain('Province 1');
    expect(rows[1]).toContain('Province 2');
    expect(rows[2]).toContain('FOUNDING.UNCLASSIFIED'); // the unclassified row
  });

  it('shows Arabic names when the language is Arabic', () => {
    const fixture = create('en');
    expect(fixture.componentInstance.provinceName(province(1))).toBe('Province 1');
    TestBed.inject(TranslateService).use('ar');
    expect(fixture.componentInstance.provinceName(province(1))).toBe('م1');
  });

  it('sorts on the server and flips the direction on a second click', () => {
    const page = create().componentInstance;
    page.sortProvinces('name');
    expect(api.provinces).toHaveBeenCalledWith('', 'name', false);
    page.sortProvinces('name');
    expect(api.provinces).toHaveBeenCalledWith('', 'name', true);
    page.sortProvinces('granted');
    expect(api.provinces).toHaveBeenCalledWith('', 'granted', true);
  });

  it('opens a governorate: loads its detail and filters the offices to it', () => {
    const page = create().componentInstance;
    page.openProvince(province(1));
    expect(api.provinceDetail).toHaveBeenCalledWith(1);
    expect(api.list).toHaveBeenCalledWith(jasmine.objectContaining({ governorateId: 1, unclassified: false, page: 1 }));
    expect(page.detail()?.districts.length).toBe(2);
  });

  it('opening the unclassified row filters offices without a governorate', () => {
    const page = create().componentInstance;
    page.openProvince(province(null));
    expect(api.list).toHaveBeenCalledWith(jasmine.objectContaining({ unclassified: true, governorateId: null }));
    expect(api.provinceDetail).not.toHaveBeenCalledWith(null as unknown as number);
  });

  it('filters by district and by status and always sends the page', () => {
    const page = create().componentInstance;
    page.openProvince(province(1));
    page.filterByDistrict(10);
    expect(api.list).toHaveBeenCalledWith(jasmine.objectContaining({ districtId: 10, governorateId: 1 }));
    page.statusFilter = 'Revoked';
    page.onOfficeFilterChange();
    expect(api.list).toHaveBeenCalledWith(jasmine.objectContaining({ status: 'Revoked', page: 1, pageSize: 20 }));
  });

  it('pages the offices on the server', () => {
    api.list.and.returnValue(of(paged([office()], 45)));
    const page = create().componentInstance;
    expect(page.officesTotalPages()).toBe(3);
    page.goToOfficesPage(2);
    expect(api.list).toHaveBeenCalledWith(jasmine.objectContaining({ page: 2 }));
    page.goToOfficesPage(99);
    expect(api.list).toHaveBeenCalledWith(jasmine.objectContaining({ page: 3 }));
  });

  it('shows the empty state, and an error with retry, for the offices', () => {
    api.list.and.returnValue(of(paged<FoundingOfficeListItem>([])));
    let fixture = create();
    expect(fixture.nativeElement.querySelector('app-empty-state')).toBeTruthy();
    TestBed.resetTestingModule();
    api.list.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    fixture = create();
    expect(fixture.componentInstance.officesFailed()).toBeTrue();
  });

  it('re-reads every section from the server after a change, without reloading the page', () => {
    const page = create().componentInstance;
    api.statistics.calls.reset();
    api.list.calls.reset();
    api.history.calls.reset();
    page.refreshAll();
    expect(api.statistics).toHaveBeenCalledTimes(1);
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.history).toHaveBeenCalledTimes(1);
    expect(api.provinces).toHaveBeenCalled();
    expect(api.targets).toHaveBeenCalled();
  });

  it('renders the office rows with the badge status, the granting admin and an open-office link', () => {
    const el = create().nativeElement as HTMLElement;
    const row = el.querySelector('[data-testid="office-row"]') as HTMLElement;
    expect(row.textContent).toContain('Alpha');
    expect(row.textContent).toContain('Admin');
    expect(row.querySelector('[data-testid="badge-status"]')?.textContent).toContain('FOUNDING.STATUS.ACTIVE');
    expect(row.querySelector('[data-testid="office-link"]')?.getAttribute('href')).toBe('/offices/alpha');
    expect(row.querySelector('[data-testid="founding-revoke"]')).toBeTruthy();
  });

  it('saves a target and refreshes; rejects a target below 1', () => {
    api.setTarget.and.returnValue(of(province(1, { targetCount: 8 })));
    const page = create().componentInstance;
    page.targetProvinceId = '1';
    page.targetValue = 0;
    expect(page.canSaveTarget()).toBeFalse();
    page.targetValue = 8;
    expect(page.canSaveTarget()).toBeTrue();
    page.saveTarget();
    expect(api.setTarget).toHaveBeenCalledWith(1, 8);
    expect(toast.success).toHaveBeenCalled();
    expect(api.statistics).toHaveBeenCalledTimes(2);
  });

  it('cancels a target', () => {
    api.cancelTarget.and.returnValue(of(province(1)));
    const page = create().componentInstance;
    page.cancelTarget(province(1, { targetCount: 5 }));
    expect(api.cancelTarget).toHaveBeenCalledWith(1);
    expect(toast.success).toHaveBeenCalled();
  });

  it('points out the governorates still below their target', () => {
    const el = create().nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="recruitment-note"]')).toBeTruthy();
  });

  it('shows history rows with their governorate at the time and the reason', () => {
    api.history.and.returnValue(of(paged<FoundingOfficeHistoryItem>([{
      id: 'h1', type: 'Revoked', agencyId: 'a1', officeName: 'Alpha', officeNameAtTime: 'Alpha', actorUserId: 'u1', actorName: 'Admin',
      governorateIdAtTime: 1, reason: 'Policy', createdAt: '2026-12-02T00:00:00Z'
    }])));
    const el = create().nativeElement as HTMLElement;
    const item = el.querySelector('[data-testid="history-list"] li') as HTMLElement;
    expect(item.textContent).toContain('FOUNDING.EVENT.REVOKED');
    expect(item.textContent).toContain('Policy');
    expect(item.textContent).toContain('Damascus');
  });
});
