import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { NEVER, of, throwError } from 'rxjs';

import { AdminListingReportsPage } from './admin-listing-reports.page';
import { AdminListingReportsService } from '../../core/api/admin-listing-reports.service';

describe('AdminListingReportsPage', () => {
  let api: jasmine.SpyObj<AdminListingReportsService>;

  function create(query: Record<string, string> = {}, items: any[] = []) {
    api.search.and.returnValue(of({ items, total: 45, page: 1, pageSize: 20 }));
    api.stats.and.returnValue(of({
      total: 0, new: 0, underReview: 0, waitingForInformation: 0, actionRequired: 0, open: 0, resolved: 0,
      dismissed: 0, highPriorityOpen: 0, overdue: 0, averageResolutionHours: null, resolvedSampleSize: 0
    }));
    api.assignees.and.returnValue(of([]));
    TestBed.configureTestingModule({
      imports: [AdminListingReportsPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: AdminListingReportsService, useValue: api },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: (k: string) => query[k] ?? null } } } }
      ]
    });
    const fixture = TestBed.createComponent(AdminListingReportsPage);
    fixture.detectChanges();
    return Object.assign(fixture.componentInstance, { fixture });
  }

  beforeEach(() => { api = jasmine.createSpyObj('AdminListingReportsService', ['search', 'stats', 'assignees']); });

  it('starts on the open queue, sorted by priority, 20 per page', () => {
    const page = create();
    expect(api.search.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ open: true, sort: 'Priority', page: 1, pageSize: 20 }));
    expect(page.totalPages()).toBe(3);
  });

  it('the overdue card filters open reports that are overdue; a status card replaces "open"', () => {
    const page = create();
    page.setQuick('overdue');
    expect(api.search.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ open: true, overdue: true }));

    page.setQuick('Resolved');
    expect(api.search.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ open: false, overdue: false, status: 'Resolved' }));
  });

  it('a listing link shows all its reports, closed ones included', () => {
    create({ propertyId: 'p1' });
    expect(api.search.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ propertyId: 'p1', open: false }));
  });

  it('changing a filter returns to page 1', () => {
    const page = create();
    page.goTo(2);
    page.reason = 'Fraud';
    page.applyFilters();
    expect(api.search.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ reason: 'Fraud', page: 1 }));
  });

  it('shows an excerpt of what the reporter wrote on the row, so the admin does not open every report', () => {
    const row = {
      id: 'r1', referenceNumber: 'RPT-000001', propertyId: 'p1', listingTitle: 'Flat', listingType: 'ForRent', listingDeleted: false,
      listingTakenDown: false, reason: 'Fraud', status: 'New', priority: 'High', isOverdue: false, reporterUserId: 'u1',
      reporterName: 'Sami', assignedAdminId: null, assignedAdminName: null, createdAt: '2026-10-29T10:00:00Z',
      updatedAt: '2026-10-29T10:00:00Z', detailsPreview: 'the photos belong to another listing'
    };
    const page = create({}, [row]);
    page.fixture.detectChanges();
    expect((page.fixture.nativeElement as HTMLElement).querySelector('[data-testid="report-preview"]')?.textContent)
      .toContain('the photos belong to another listing');
  });

  describe('short stays', () => {
    const row = (id: string, kind: 'Property' | 'ShortStay') => ({
      id, referenceNumber: 'RPT-' + id, propertyId: 'l-' + id, listingKind: kind, listingTitle: 'Listing ' + id, listingType: kind === 'ShortStay' ? null : 'ForRent',
      listingDeleted: false, listingTakenDown: false, reason: 'Fraud', status: 'New', priority: 'Normal', isOverdue: false, reporterUserId: 'u1',
      reporterName: 'Sami', assignedAdminId: null, assignedAdminName: null, createdAt: '2026-10-29T10:00:00Z', updatedAt: '2026-10-29T10:00:00Z', detailsPreview: null
    });

    it('marks a short-stay report with its kind badge; a property report has none', () => {
      const page = create({}, [row('1', 'ShortStay'), row('2', 'Property')]);
      page.fixture.detectChanges();

      const rows = Array.from((page.fixture.nativeElement as HTMLElement).querySelectorAll('a.row'));
      expect(rows[0].querySelector('[data-testid="kind-badge"]')).not.toBeNull();
      expect(rows[1].querySelector('[data-testid="kind-badge"]')).toBeNull();
    });

    it('filters the queue by listing kind and starts with no kind filter, so nothing is hidden by default', () => {
      const page = create();
      expect(api.search.calls.mostRecent().args[0].listingKind).toBe('');

      page.listingKind = 'ShortStay';
      page.applyFilters();

      expect(api.search.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ listingKind: 'ShortStay', page: 1 }));
    });
  });

  // UI performance audit 2026-11-17: the cards appeared only with the numbers and pushed the page down (CLS 0.27).
  it('keeps the stat cards in place with dashes until the numbers arrive', () => {
    api.search.and.returnValue(of({ items: [], total: 0, page: 1, pageSize: 20 }));
    api.stats.and.returnValue(NEVER);
    api.assignees.and.returnValue(of([]));
    TestBed.configureTestingModule({
      imports: [AdminListingReportsPage, TranslateModule.forRoot()],
      providers: [provideRouter([]), { provide: AdminListingReportsService, useValue: api },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } }]
    });
    const fixture = TestBed.createComponent(AdminListingReportsPage);
    fixture.detectChanges();
    const cards = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('[data-testid="report-stats"] button.stat')];
    expect(cards.length).toBe(8);
    expect(cards.every(c => c.disabled && c.querySelector('strong')?.textContent?.trim() === '–')).toBeTrue();
  });

  it('leaves the stat cards out when the numbers cannot be loaded', () => {
    api.search.and.returnValue(of({ items: [], total: 0, page: 1, pageSize: 20 }));
    api.stats.and.returnValue(throwError(() => new Error('down')));
    api.assignees.and.returnValue(of([]));
    TestBed.configureTestingModule({
      imports: [AdminListingReportsPage, TranslateModule.forRoot()],
      providers: [provideRouter([]), { provide: AdminListingReportsService, useValue: api },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } }]
    });
    const fixture = TestBed.createComponent(AdminListingReportsPage);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="report-stats"]')).toBeNull();
  });
});
