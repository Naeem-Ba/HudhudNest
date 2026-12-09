import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';

import { AdminLeadsService } from '../../core/api/admin-leads.service';
import { LocationNamesService } from '../../core/api/location-names.service';
import { LookupsApiService } from '../../core/api/lookups-api.service';
import { AdminLeadListItem, AdminOfficeLeadPerformance } from '../../core/models/public-lead.model';
import { ToastService } from '../../shared/services/toast.service';
import { AdminLeadsPage } from './admin-leads.page';

const lead = (o: Partial<AdminLeadListItem> = {}): AdminLeadListItem => ({
  leadId: 'l1', referenceCode: 'HN-ABCD2345', kind: 'Buy', customerName: 'Rana', phone: '+963944123456', governorateId: 1, districtId: null, neighborhoodId: null,
  status: 'Distributed', isAccountRequest: false, createdAt: '2026-12-05T10:00:00Z', officesCount: 3, viewedCount: 2, contactedCount: 1, rounds: 1, isUnhandled: false, ...o
});
const office = (o: Partial<AdminOfficeLeadPerformance> = {}): AdminOfficeLeadPerformance => ({
  agencyId: 'ag1', agencyName: 'Alpha', governorateId: 1, assigned: 4, viewed: 3, contacted: 2, completed: 1, contactRate: 0.5, avgFirstContactMinutes: 30,
  blocked: false, blockedReason: null, blockedAt: null, acceptsBuy: true, acceptsRent: true, ...o
});
const paged = <T>(items: T[]) => ({ items, totalCount: items.length, page: 1, pageSize: 20, totalPages: 1, hasNext: false, hasPrevious: false });

describe('AdminLeadsPage', () => {
  let api: jasmine.SpyObj<AdminLeadsService>;

  function create() {
    TestBed.configureTestingModule({
      imports: [AdminLeadsPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: AdminLeadsService, useValue: api },
        { provide: LookupsApiService, useValue: { getGovernorates: () => of([{ id: 1, nameAr: 'دمشق', nameEn: 'Damascus' }]) } },
        { provide: LocationNamesService, useValue: { city: () => 'Damascus', region: () => '' } },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['error', 'success', 'info']) }
      ]
    });
    const f = TestBed.createComponent(AdminLeadsPage);
    f.detectChanges();
    return f;
  }

  beforeEach(() => {
    api = jasmine.createSpyObj('AdminLeadsService', ['list', 'stats', 'offices', 'blockOffice', 'unblockOffice']);
    api.list.and.returnValue(of(paged([lead(), lead({ leadId: 'l2', referenceCode: 'HN-ZZZZ2222', isUnhandled: true, status: 'NoEligibleOffice' })])));
    api.offices.and.returnValue(of(paged([office()])));
    api.stats.and.returnValue(of({
      days: 30, totalLeads: 10, buyLeads: 6, rentLeads: 4, accountLeads: 3, anonymousLeads: 7, noEligibleOffice: 1, unhandled: 2, assignments: 20, viewed: 15,
      contacted: 9, completed: 3, viewRate: 0.75, contactRate: 0.45, avgFirstContactMinutes: 42, byGovernorate: [{ governorateId: 1, count: 10 }]
    }));
    api.blockOffice.and.returnValue(of(undefined));
    api.unblockOffice.and.returnValue(of(undefined));
  });

  it('marks a request that passed its response target', () => {
    api.list.and.returnValue(of(paged([lead({ responseOverdue: true }), lead({ leadId: 'l2', referenceCode: 'HN-ZZZZ2345' })])));
    const f = create();
    expect((f.nativeElement as HTMLElement).querySelectorAll('[data-testid="lead-overdue"]').length).toBe(1);
  });

  it('lists every request with a link to its detail', () => {
    const f = create();
    const rows = (f.nativeElement as HTMLElement).querySelectorAll('[data-testid="admin-lead-row"]');
    expect(rows.length).toBe(2);
    expect(rows[0].getAttribute('href')).toBe('/admin/leads/l1');
  });

  it('filters by the unhandled switch', () => {
    const f = create();
    f.componentInstance.unhandled.set(true);
    f.componentInstance.applyFilters();
    expect(api.list).toHaveBeenCalledWith(jasmine.objectContaining({ unhandled: true, page: 1 }));
  });

  it('searches by reference', () => {
    const f = create();
    f.componentInstance.reference.set('HN-ABCD');
    f.componentInstance.applyFilters();
    expect(api.list).toHaveBeenCalledWith(jasmine.objectContaining({ reference: 'HN-ABCD' }));
  });

  it('shows the offices with their response numbers', () => {
    const f = create();
    f.componentInstance.setTab('offices');
    f.detectChanges();
    const table = (f.nativeElement as HTMLElement).querySelector('[data-testid="admin-offices-table"]');
    expect(table?.textContent).toContain('Alpha');
    expect(table?.textContent).toContain('50%');
  });

  it('will not block an office without a written reason', () => {
    const f = create();
    f.componentInstance.setTab('offices');
    f.componentInstance.startBlock(office());
    f.detectChanges();
    const confirm = (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-testid="block-confirm"]');
    expect(confirm?.disabled).toBeTrue();
    f.componentInstance.blockReason.set('Repeated complaints');
    f.detectChanges();
    expect(confirm?.disabled).toBeFalse();
    f.componentInstance.confirmBlock(office());
    expect(api.blockOffice).toHaveBeenCalledWith('ag1', 'Repeated complaints');
  });

  it('unblocks an office', () => {
    const f = create();
    f.componentInstance.setTab('offices');
    f.componentInstance.unblock(office({ blocked: true }));
    expect(api.unblockOffice).toHaveBeenCalledWith('ag1');
  });

  it('loads the response statistics for the chosen period', () => {
    const f = create();
    f.componentInstance.setTab('stats');
    f.detectChanges();
    expect(api.stats).toHaveBeenCalledWith(30);
    expect((f.nativeElement as HTMLElement).querySelector('[data-testid="admin-stats"]')?.textContent).toContain('75%');
  });
});
