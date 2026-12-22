import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService, TranslationObject } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { LocationNamesService } from '../../../core/api/location-names.service';
import { LookupsApiService } from '../../../core/api/lookups-api.service';
import { OfficeLeadsService } from '../../../core/api/office-leads.service';
import { OfficeLeadListItem } from '../../../core/models/public-lead.model';
import { ToastService } from '../../../shared/services/toast.service';
import de from '../../../../../public/i18n/de.json';
import tr from '../../../../../public/i18n/tr.json';
import { OfficeLeadsPage } from './office-leads.page';

const item = (o: Partial<OfficeLeadListItem> = {}): OfficeLeadListItem => ({
  assignmentId: 'a1', referenceCode: 'HN-ABCD2345', kind: 'Buy', customerName: 'Rana', preferredContact: 'Phone', governorateId: 1, districtId: null,
  neighborhoodId: null, budgetMin: null, budgetMax: 90000, currencyCode: 'USD', status: 'New', receivedAt: '2026-12-05T10:00:00Z', propertyId: null, ...o
});
const paged = (items: OfficeLeadListItem[]) => ({ items, totalCount: items.length, page: 1, pageSize: 20, totalPages: 1, hasNext: false, hasPrevious: false });

describe('OfficeLeadsPage', () => {
  let api: jasmine.SpyObj<OfficeLeadsService>;

  function create() {
    TestBed.configureTestingModule({
      imports: [OfficeLeadsPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: OfficeLeadsService, useValue: api },
        { provide: LookupsApiService, useValue: { getGovernorates: () => of([{ id: 1, nameAr: 'دمشق', nameEn: 'Damascus' }]), getDistricts: () => of([]), getPropertyTypeCatalog: () => of([{ id: 7, code: 'apartment', nameAr: 'شقة', nameEn: 'Apartment', category: 'Residential' }]) } },
        { provide: LocationNamesService, useValue: { city: () => 'Damascus', region: () => '' } },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['error', 'success', 'info']) }
      ]
    });
    const f = TestBed.createComponent(OfficeLeadsPage);
    f.detectChanges();
    return f;
  }

  beforeEach(() => {
    api = jasmine.createSpyObj('OfficeLeadsService', ['list', 'stats', 'settings', 'updatePreferences', 'addCoverage', 'removeCoverage']);
    api.list.and.returnValue(of(paged([item()])));
    api.stats.and.returnValue(of({ total: 5, new: 2, viewed: 1, contacted: 1, inProgress: 1, completed: 0, closedNoResult: 0 }));
    api.settings.and.returnValue(of({ acceptsBuy: true, acceptsRent: true, blocked: false, coverage: [] }));
  });

  it('lists the requests with the counters of every status', () => {
    const f = create();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('[data-testid="office-lead-row"]').length).toBe(1);
    expect(el.querySelector('[data-testid="office-stats"]')?.textContent).toContain('5');
    expect(el.querySelectorAll('[data-testid="office-stats"] .chip').length).toBe(7);
  });

  it('shows on each row what the customer wants: the property type and the start of their details', () => {
    api.list.and.returnValue(of(paged([item({ propertyTypeId: 7, detailsPreview: 'Two bedrooms, quiet street' })])));
    const el = create().nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="office-lead-type"]')?.textContent).toContain('Apartment');
    expect(el.querySelector('[data-testid="office-lead-details"]')?.textContent).toContain('Two bedrooms');
  });

  it('links each row to its own detail page', () => {
    const f = create();
    const row = (f.nativeElement as HTMLElement).querySelector('[data-testid="office-lead-row"]');
    expect(row?.getAttribute('href')).toBe('/my-agency/leads/a1');
  });

  it('filters by the clicked counter', () => {
    const f = create();
    f.componentInstance.setStatus('Contacted');
    expect(api.list).toHaveBeenCalledWith(jasmine.objectContaining({ status: 'Contacted', page: 1 }));
  });

  it('says there is no inbox when the account has no office', () => {
    api.list.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    const f = create();
    expect(f.componentInstance.missing()).toBe('no-office');
    expect(f.nativeElement.textContent).toContain('LEADS.OFFICE.NO_OFFICE_TITLE');
  });

  it('shows a retry, not the no-office text, when loading fails for another reason', () => {
    api.list.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    const f = create();
    expect(f.componentInstance.missing()).toBeNull();
    expect(f.componentInstance.failed()).toBeTrue();
  });

  it('warns when the administration blocked the office', () => {
    api.settings.and.returnValue(of({ acceptsBuy: true, acceptsRent: true, blocked: true, coverage: [] }));
    const f = create();
    expect((f.nativeElement as HTMLElement).querySelector('[data-testid="office-blocked"]')).not.toBeNull();
  });

  it('saves the buy/rent preference', () => {
    api.updatePreferences.and.returnValue(of({ acceptsBuy: false, acceptsRent: true, blocked: false, coverage: [] }));
    const f = create();
    f.componentInstance.togglePref('buy', false);
    expect(api.updatePreferences).toHaveBeenCalledWith(false, true);
    expect(f.componentInstance.settings()?.acceptsBuy).toBeFalse();
  });

  it('saves who is notified, keeping the two kind switches', () => {
    api.settings.and.returnValue(of({ acceptsBuy: true, acceptsRent: true, blocked: false, coverage: [], notifyMode: 'AllAuthorizedMembers', notifyRecipientCount: 4, notifyRecipientsCapped: false }));
    api.updatePreferences.and.returnValue(of({ acceptsBuy: true, acceptsRent: true, blocked: false, coverage: [], notifyMode: 'OwnerOnly', notifyRecipientCount: 1, notifyRecipientsCapped: false }));
    const f = create();
    f.componentInstance.setNotifyMode('OwnerOnly');
    expect(api.updatePreferences).toHaveBeenCalledWith(true, true, 'OwnerOnly');
    expect(f.componentInstance.settings()?.notifyMode).toBe('OwnerOnly');
    api.updatePreferences.calls.reset();
    f.componentInstance.setNotifyMode('OwnerOnly');           // unchanged: no second call
    expect(api.updatePreferences).not.toHaveBeenCalled();
  });

  it('shows the recipient count and the cap warning only when the server sends them', () => {
    api.settings.and.returnValue(of({ acceptsBuy: true, acceptsRent: true, blocked: false, coverage: [], notifyMode: 'AllAuthorizedMembers', notifyRecipientCount: 25, notifyRecipientsCapped: true }));
    const f = create();
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('[data-testid="office-notify-mode"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="notify-capped"]')).not.toBeNull();
  });

  it('hides the notice section for a server that does not send the mode yet', () => {
    const f = create();
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('[data-testid="office-notify-mode"]')).toBeNull();
  });

  it('adds and removes a coverage area', () => {
    api.addCoverage.and.returnValue(of({ id: 'c1', governorateId: 1, districtId: null }));
    api.removeCoverage.and.returnValue(of(undefined));
    const f = create();
    f.componentInstance.newGov.set(1);
    f.componentInstance.addCoverage();
    expect(api.addCoverage).toHaveBeenCalledWith(1, null);
    f.componentInstance.removeCoverage('c1');
    expect(api.removeCoverage).toHaveBeenCalledWith('c1');
  });

  // Audit G-01: the property type on each row was the API's English name in German and Turkish.
  for (const [language, file, expected] of [['de', de, 'Wohnung'], ['tr', tr, 'Daire']] as const) {
    it(`names the property type "${expected}" in ${language}, not the English from the API`, () => {
      api.list.and.returnValue(of(paged([item({ propertyTypeId: 7 })])));
      const f = create();
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation(language, file as TranslationObject);
      translate.use(language); // a language change while the page is open, as the language selector does
      f.detectChanges();
      const el = f.nativeElement as HTMLElement;
      const label = el.querySelector('[data-testid="office-lead-type"]')?.textContent?.trim();
      expect(label).toBe(expected);
    });
  }
});
