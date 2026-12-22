import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService, TranslationObject } from '@ngx-translate/core';
import { of } from 'rxjs';

import { LookupsApiService } from '../../../core/api/lookups-api.service';
import { LocationNamesService } from '../../../core/api/location-names.service';
import { OfficeLeadsService } from '../../../core/api/office-leads.service';
import { OfficeLeadDetail } from '../../../core/models/public-lead.model';
import { ToastService } from '../../../shared/services/toast.service';
import { OfficeLeadDetailPage, whatsappUrl } from './office-lead-detail.page';
import de from '../../../../../public/i18n/de.json';
import tr from '../../../../../public/i18n/tr.json';

const detail = (o: Partial<OfficeLeadDetail> = {}): OfficeLeadDetail => ({
  assignmentId: 'a1', referenceCode: 'HN-ABCD2345', kind: 'Rent', customerName: 'Rana', phone: '+963944123456', preferredContact: 'WhatsApp', email: null,
  contactTime: 'Evening', governorateId: 1, districtId: null, neighborhoodId: null, propertyTypeId: null, budgetMin: null, budgetMax: 500, currencyCode: 'USD',
  details: 'Two rooms', personsCount: 3, rentMonths: 12, status: 'Viewed', lastOutcome: 'None', receivedAt: '2026-12-05T10:00:00Z', viewedAt: '2026-12-05T10:05:00Z',
  firstContactedAt: null, property: { id: 'p1', title: 'Flat' }, otherOfficesCount: 2, isAccountRequest: false, notes: [], history: [], ...o
});

describe('OfficeLeadDetailPage', () => {
  let api: jasmine.SpyObj<OfficeLeadsService>;
  let lookups: jasmine.SpyObj<LookupsApiService>;

  function create() {
    TestBed.configureTestingModule({
      imports: [OfficeLeadDetailPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'a1' } } } },
        { provide: OfficeLeadsService, useValue: api },
        { provide: LookupsApiService, useValue: lookups },
        { provide: LocationNamesService, useValue: { city: () => 'Damascus', region: () => '' } },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['error', 'success', 'info']) }
      ]
    });
    const f = TestBed.createComponent(OfficeLeadDetailPage);
    f.detectChanges();
    return f;
  }
  const q = (f: { nativeElement: unknown }, sel: string) => (f.nativeElement as HTMLElement).querySelector(sel);

  beforeEach(() => {
    api = jasmine.createSpyObj('OfficeLeadsService', ['open', 'changeStatus', 'addNote']);
    api.open.and.returnValue(of(detail()));
    lookups = jasmine.createSpyObj('LookupsApiService', ['getPropertyTypeCatalog', 'getNeighborhoods']);
    lookups.getPropertyTypeCatalog.and.returnValue(of([{ id: 7, code: 'apartment', nameAr: 'شقة', nameEn: 'Apartment', category: 'Residential' }]));
    lookups.getNeighborhoods.and.returnValue(of([{ id: 5, nameAr: 'المزة', nameEn: 'Mezzeh' } as never]));
  });

  it('shows what the customer is looking for: property type, neighbourhood and the written details', () => {
    api.open.and.returnValue(of(detail({ propertyTypeId: 7, districtId: 2, neighborhoodId: 5, details: 'Quiet, second floor' })));
    const f = create();
    expect(q(f, '[data-testid="lead-property-type"]')?.textContent).toContain('Apartment');
    expect(q(f, '[data-testid="lead-place"]')?.textContent).toContain('Mezzeh');
    expect(q(f, '[data-testid="lead-details"]')?.textContent).toContain('Quiet, second floor');
    expect(lookups.getNeighborhoods).toHaveBeenCalledWith(2);
  });

  it('reads the history without arrows and shows the contact result of each entry', () => {
    api.open.and.returnValue(of(detail({
      status: 'Completed',
      history: [
        { from: 'Viewed', to: 'Contacted', outcome: 'Reached', at: '2026-12-05T10:10:00Z' },
        { from: 'Contacted', to: 'Contacted', outcome: 'NoAnswer', at: '2026-12-05T10:20:00Z' },
        { from: 'Contacted', to: 'Completed', outcome: 'None', at: '2026-12-05T10:30:00Z' }
      ]
    })));
    const f = create();
    const items = Array.from((f.nativeElement as HTMLElement).querySelectorAll('[data-testid="lead-history-item"]'));
    expect(items.length).toBe(3);
    expect(items.some(i => (i.textContent ?? '').includes('→'))).toBeFalse();
    const outcomes = Array.from((f.nativeElement as HTMLElement).querySelectorAll('[data-testid="lead-history-outcome"]'));
    expect(outcomes.length).toBe(2); // the entry without a contact result shows none
    expect(outcomes[0].textContent).toContain('LEADS.OUTCOME.Reached');
    // An entry that did not change the status shows the status once, not "X to X".
    expect(items[1].textContent).toContain('LEADS.STATUS.Contacted');
    expect(items[1].textContent).not.toContain('HISTORY_CHANGE');
  });

  it('tells the office it can move a completed request back to follow-up', () => {
    api.open.and.returnValue(of(detail({ status: 'Completed' })));
    expect(q(create(), '[data-testid="lead-reopen-hint"]')).not.toBeNull();
    api.open.and.returnValue(of(detail({ status: 'Contacted' })));
    TestBed.resetTestingModule();
    expect(q(create(), '[data-testid="lead-reopen-hint"]')).toBeNull();
  });

  it('says so when the customer wrote no details or chose no property type, instead of hiding the section', () => {
    api.open.and.returnValue(of(detail({ details: null, propertyTypeId: null })));
    const f = create();
    expect(q(f, '[data-testid="lead-details-empty"]')).not.toBeNull();
    expect(q(f, '[data-testid="lead-details"]')).toBeNull();
    expect(q(f, '[data-testid="lead-property-type"]')?.textContent).toContain('LEADS.DETAIL.NOT_SPECIFIED');
  });

  it('opens the request (which marks it as viewed on the server) and shows who to call', () => {
    const f = create();
    expect(api.open).toHaveBeenCalledWith('a1');
    expect(q(f, '[data-testid="lead-phone"]')?.textContent).toContain('+963944123456');
  });

  it('offers call, WhatsApp, copy and the listing', () => {
    const f = create();
    expect(q(f, '[data-testid="lead-call"]')?.getAttribute('href')).toBe('tel:+963944123456');
    const wa = q(f, '[data-testid="lead-whatsapp"]');
    expect(wa?.getAttribute('href')).toBe('https://wa.me/963944123456');
    expect(wa?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(q(f, '[data-testid="lead-copy"]')).not.toBeNull();
    expect(q(f, '[data-testid="lead-property"]')?.getAttribute('href')).toBe('/properties/p1');
  });

  it('after the retention job removed the personal data there is nobody to call, and the page says so', () => {
    api.open.and.returnValue(of(detail({ customerName: '—', phone: 'erased', personalDataErased: true })));
    const f = create();
    expect(q(f, '[data-testid="lead-erased"]')).not.toBeNull();
    expect(q(f, '[data-testid="lead-call"]')).toBeNull();
    expect(q(f, '[data-testid="lead-whatsapp"]')).toBeNull();
    expect(q(f, '[data-testid="lead-copy"]')).toBeNull();
  });

  it('shows the number of competing offices but never their names', () => {
    const f = create();
    expect((f.nativeElement as HTMLElement).textContent).toContain('LEADS.DETAIL.COMPETING_COUNT');
  });

  it('applies a status with the contact outcome', () => {
    api.changeStatus.and.returnValue(of(detail({ status: 'Contacted', lastOutcome: 'Reached' })));
    const f = create();
    f.componentInstance.newStatus.set('Contacted');
    f.componentInstance.outcome.set('Reached');
    f.componentInstance.applyStatus();
    expect(api.changeStatus).toHaveBeenCalledWith('a1', 'Contacted', 'Reached');
    expect(f.componentInstance.lead()?.status).toBe('Contacted');
    expect(f.componentInstance.outcome()).toBe('None');
  });

  it('saves a private note and clears the box', () => {
    api.addNote.and.returnValue(of(detail({ notes: [{ id: 'n1', text: ' called ', outcome: 'NoAnswer', createdAt: '2026-12-05T11:00:00Z', isMine: true }] })));
    const f = create();
    f.componentInstance.note.set(' called ');
    f.componentInstance.outcome.set('NoAnswer');
    f.componentInstance.saveNote();
    expect(api.addNote).toHaveBeenCalledWith('a1', 'called', 'NoAnswer');
    expect(f.componentInstance.note()).toBe('');
  });

  it('only lets an office set the statuses it may set by hand', () => {
    const f = create();
    expect(f.componentInstance.settable).toEqual(['Contacted', 'InProgress', 'Completed', 'ClosedNoResult']);
  });

  it('a closed request is read-only: a closed banner and no status or note controls', () => {
    api.open.and.returnValue(of(detail({ status: 'LeadClosed', leadClosed: true })));
    const f = create();
    expect(q(f, '[data-testid="lead-closed"]')).not.toBeNull();
    expect(q(f, '[data-testid="lead-readonly"]')).not.toBeNull();
    expect(q(f, '[data-testid="lead-apply-status"]')).toBeNull();
    expect(q(f, '[data-testid="lead-add-note"]')).toBeNull();
  });

  it('tells an office that another one may have completed the request, still lets it work, and names nobody', () => {
    api.open.and.returnValue(of(detail({ maybeCompletedElsewhere: true })));
    const f = create();
    expect(q(f, '[data-testid="lead-maybe-elsewhere"]')).not.toBeNull();
    expect(q(f, '[data-testid="lead-closed"]')).toBeNull();
    expect(q(f, '[data-testid="lead-apply-status"]')).not.toBeNull();
  });

  it('tells the completing office that the customer was asked to confirm', () => {
    api.open.and.returnValue(of(detail({ status: 'Completed', awaitingCustomerConfirmation: true })));
    expect(q(create(), '[data-testid="lead-awaiting-customer"]')).not.toBeNull();
  });

  it('builds a wa.me link from digits only', () => {
    expect(whatsappUrl('+49 171-2345678')).toBe('https://wa.me/491712345678');
  });

  // Audit G-01: the property type of the request was the API's English name in German and Turkish.
  for (const [language, file, expected] of [['de', de, 'Wohnung'], ['tr', tr, 'Daire']] as const) {
    it(`names the property type "${expected}" in ${language}, not the English from the API`, () => {
      api.open.and.returnValue(of(detail({ propertyTypeId: 7 })));
      const f = create();
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation(language, file as TranslationObject);
      translate.use(language); // a language change while the page is open, as the language selector does
      f.detectChanges();
      expect(q(f, '[data-testid="lead-property-type"]')?.textContent?.trim()).toBe(expected);
    });
  }
});
