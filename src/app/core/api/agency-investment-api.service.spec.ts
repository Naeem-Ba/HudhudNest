import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';

import { AgencyInvestmentApiService } from './agency-investment-api.service';

describe('AgencyInvestmentApiService (office workbench, audit D-02)', () => {
  let service: AgencyInvestmentApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AgencyInvestmentApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists the office projects and reads one', () => {
    service.list().subscribe();
    http.expectOne(r => r.method === 'GET' && r.url.endsWith('/agency/investments')).flush([]);

    service.get('p1').subscribe();
    http.expectOne(r => r.method === 'GET' && r.url.endsWith('/agency/investments/p1')).flush({});
  });

  it('creates a project with the listing, never an office id (the server resolves the office)', () => {
    service.create({ propertyId: 'prop', title: 'T', description: 'D', projectType: 'Land', currency: 'USD' }).subscribe();
    const req = http.expectOne(r => r.url.endsWith('/agency/investments'));
    expect(req.request.method).toBe('POST');
    expect(Object.keys(req.request.body).sort()).toEqual(['currency', 'description', 'projectType', 'propertyId', 'title']);
    req.flush({ id: 'p1' });
  });

  it('edits the project and its financials with PUT', () => {
    service.setFinancials('p1', {
      purchasePrice: 1, renovationCost: 0, constructionCost: 0, taxes: 0, notaryCost: 0, brokerCost: 0,
      financingCost: 0, operatingCost: 0, contingencyReserve: 0, expectedRevenue: 0, expectedProfit: 0
    }).subscribe();
    const req = http.expectOne(r => r.url.endsWith('/agency/investments/p1/financials'));
    expect(req.request.method).toBe('PUT');
    req.flush(null);
  });

  it('uploads a document as multipart with its type and no visibility flag', () => {
    const file = new File(['x'], 'deed.pdf', { type: 'application/pdf' });
    service.uploadDocument('p1', file, 'OwnershipDocument').subscribe();
    const req = http.expectOne(r => r.url.endsWith('/agency/investments/p1/documents'));
    expect(req.request.method).toBe('POST');
    const body = req.request.body as FormData;
    expect(body.get('documentType')).toBe('OwnershipDocument');
    expect(body.has('isPublic')).toBeFalse();
    expect((body.get('file') as File).name).toBe('deed.pdf');
    req.flush({ id: 'd1' });
  });

  it('removes a document and submits with a bodiless POST', () => {
    service.removeDocument('p1', 'd1').subscribe();
    expect(http.expectOne(r => r.url.endsWith('/agency/investments/p1/documents/d1')).request.method).toBe('DELETE');

    service.submit('p1').subscribe();
    const req = http.expectOne(r => r.url.endsWith('/agency/investments/p1/submit'));
    expect(req.request.method).toBe('POST');
  });
});
