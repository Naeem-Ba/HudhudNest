import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';

import { InvestmentDetailsPage } from './investment-details.page';
import { InvestmentApiService } from '../../../core/api/investment-api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { PageMetaService } from '../../../core/services/page-meta.service';
import { ToastService } from '../../../shared/services/toast.service';
import { LocationNamesService } from '../../../core/api/location-names.service';
import { InvestmentCalculatorResult, InvestmentProjectDetails } from '../../../core/models/investment.model';

/** Project ids are GUIDs; the page answers "not found" to anything else without asking the API. */
const PROJECT_ID = '7d3c9a52-1b0e-4f6a-9c1d-2e8f5a6b7c8d';

function project(maximumInvestment: number | null): InvestmentProjectDetails {
  return {
    id: 'p1', propertyId: 'pr1', title: 'Project', shortDescription: null, description: 'desc',
    projectType: 'Residential', status: 'Published', targetAmount: 100000, raisedAmount: 0,
    minimumInvestment: 1000, maximumInvestment, currency: 'USD', investmentTermMonths: 12,
    expectedReturnMin: 5, expectedReturnMax: 10, startDate: null, endDate: null
  } as unknown as InvestmentProjectDetails;
}

describe('InvestmentDetailsPage calculator (QA phase 10, D07)', () => {
  let api: jasmine.SpyObj<InvestmentApiService>;

  function create(maximumInvestment: number | null) {
    api.getProjectById.and.returnValue(of(project(maximumInvestment)));
    api.getFinancials.and.returnValue(of(null as never));
    api.getRisk.and.returnValue(of(null as never));
    api.getDocuments.and.returnValue(of([]));
    api.getUpdates.and.returnValue(of([]));
    TestBed.configureTestingModule({
      imports: [InvestmentDetailsPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: InvestmentApiService, useValue: api },
        { provide: AuthService, useValue: { getAccessToken: () => null } },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['success', 'error', 'show']) },
        { provide: PageMetaService, useValue: jasmine.createSpyObj('PageMetaService', ['applyDynamic', 'clear', 'markNotFound']) },
        { provide: LocationNamesService, useValue: { city: (f: { city?: string }) => f.city ?? '' } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => PROJECT_ID } } } }
      ]
    });
    const fixture = TestBed.createComponent(InvestmentDetailsPage);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  beforeEach(() => {
    api = jasmine.createSpyObj('InvestmentApiService', [
      'getProjectById', 'getFinancials', 'getRisk', 'getDocuments', 'getUpdates', 'calculate'
    ]);
  });

  it('does not call the API for an amount below the project minimum', () => {
    const page = create(null);
    page.calculatorAmount = 999;

    page.runCalculator();

    expect(api.calculate).not.toHaveBeenCalled();
    expect(page.calculatorError()).toBe('INVESTMENTS.CALCULATOR.BELOW_PROJECT_MIN');
  });

  it('does not call the API for an amount above the project maximum', () => {
    const page = create(50000);
    page.calculatorAmount = 50001;

    page.runCalculator();

    expect(api.calculate).not.toHaveBeenCalled();
    expect(page.calculatorError()).toBe('INVESTMENTS.CALCULATOR.ABOVE_PROJECT_MAX');
  });

  it('calls the API for an amount inside the project range', () => {
    api.calculate.and.returnValue(of({} as never));
    const page = create(50000);
    page.calculatorAmount = 50000;

    page.runCalculator();

    expect(api.calculate).toHaveBeenCalledOnceWith(PROJECT_ID, 50000, 12);
  });

  it('gives the error text both project limits as formatted money', () => {
    // The number format follows <html lang>, which other specs leave behind: pin it so the test
    // does not depend on spec order.
    const previousLang = document.documentElement.lang;
    document.documentElement.lang = 'en';
    const page = create(50000);

    const params = page.calculatorErrorParams();

    expect(String(params['minAmount'])).toContain('1,000');
    expect(String(params['projectMax'])).toContain('50,000');
    document.documentElement.lang = previousLang;
  });
});

describe('InvestmentDetailsPage offering party (audit 2026-12-01, D-02)', () => {
  let api: jasmine.SpyObj<InvestmentApiService>;

  function render(offeringParty: InvestmentProjectDetails['offeringParty']) {
    api = jasmine.createSpyObj('InvestmentApiService', [
      'getProjectById', 'getFinancials', 'getRisk', 'getDocuments', 'getUpdates', 'calculate'
    ]);
    api.getProjectById.and.returnValue(of({ ...project(null), offeringParty } as InvestmentProjectDetails));
    api.getFinancials.and.returnValue(of(null as never));
    api.getRisk.and.returnValue(of(null as never));
    api.getDocuments.and.returnValue(of([]));
    api.getUpdates.and.returnValue(of([]));
    TestBed.configureTestingModule({
      imports: [InvestmentDetailsPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: InvestmentApiService, useValue: api },
        { provide: AuthService, useValue: { getAccessToken: () => null } },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['success', 'error', 'show']) },
        { provide: PageMetaService, useValue: jasmine.createSpyObj('PageMetaService', ['applyDynamic', 'clear', 'markNotFound']) },
        { provide: LocationNamesService, useValue: { city: (f: { city?: string }) => f.city ?? '' } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => PROJECT_ID } } } }
      ]
    });
    const fixture = TestBed.createComponent(InvestmentDetailsPage);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('names the offering office and links to its public page', () => {
    const html = render({ agencyId: 'a1', name: 'Cedar Realty', slug: 'cedar-realty', isVerified: false });

    expect(html.querySelector('[data-testid="investment-offering-party"]')).not.toBeNull();
    const link = html.querySelector('[data-testid="investment-offering-party-link"]') as HTMLAnchorElement;
    expect(link.textContent).toContain('Cedar Realty');
    expect(link.getAttribute('href')).toBe('/offices/cedar-realty');
  });

  it('shows the verified mark only for a verified office', () => {
    expect(render({ agencyId: 'a1', name: 'Cedar', slug: 'cedar', isVerified: false })
      .querySelector('[data-testid="investment-offering-party-verified"]')).toBeNull();

    TestBed.resetTestingModule();

    expect(render({ agencyId: 'a1', name: 'Cedar', slug: 'cedar', isVerified: true })
      .querySelector('[data-testid="investment-offering-party-verified"]')).not.toBeNull();
  });

  it('shows no offering party section for a project that predates the feature', () => {
    expect(render(null).querySelector('[data-testid="investment-offering-party"]')).toBeNull();

    TestBed.resetTestingModule();

    expect(render(undefined).querySelector('[data-testid="investment-offering-party"]')).toBeNull();
  });
});

describe('InvestmentDetailsPage states and language (audit 2026-12-22)', () => {
  const ID = PROJECT_ID;
  let api: jasmine.SpyObj<InvestmentApiService>;
  let token: string | null;

  function create(routeId: string = ID) {
    TestBed.configureTestingModule({
      imports: [InvestmentDetailsPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: InvestmentApiService, useValue: api },
        { provide: AuthService, useValue: { getAccessToken: () => token } },
        { provide: ToastService, useValue: jasmine.createSpyObj('ToastService', ['success', 'error', 'show']) },
        { provide: PageMetaService, useValue: jasmine.createSpyObj('PageMetaService', ['applyDynamic', 'clear', 'markNotFound']) },
        { provide: LocationNamesService, useValue: { city: (f: { city?: string }) => `city:${f.city}` } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => routeId } } } }
      ]
    });
    const fixture = TestBed.createComponent(InvestmentDetailsPage);
    fixture.detectChanges();
    return fixture;
  }

  function loadOk() {
    api.getProjectById.and.returnValue(of({ ...project(null), id: ID, propertyCity: 'حلب', propertyCountryCode: 'SY' } as InvestmentProjectDetails));
    api.getFinancials.and.returnValue(of(null as never));
    api.getRisk.and.returnValue(of(null as never));
    api.getDocuments.and.returnValue(of([]));
    api.getUpdates.and.returnValue(of([]));
  }

  beforeEach(() => {
    token = null;
    api = jasmine.createSpyObj('InvestmentApiService', [
      'getProjectById', 'getFinancials', 'getRisk', 'getDocuments', 'getUpdates', 'calculate',
      'getMyWatchlist', 'getInterestStatus', 'addToWatchlist'
    ]);
  });

  it('says "not found" without any request when the id is not a GUID', () => {
    const fixture = create('not-a-guid');

    expect(api.getProjectById).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).querySelector('.invd__error')?.textContent).toContain('INVESTMENTS.DETAILS.NOT_FOUND');
  });

  it('says "not found" (no retry) on a 404 and "could not load" (with retry) on any other failure', () => {
    api.getProjectById.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
    api.getFinancials.and.returnValue(of(null as never));
    api.getRisk.and.returnValue(of(null as never));
    api.getDocuments.and.returnValue(of([]));
    api.getUpdates.and.returnValue(of([]));
    let html = create().nativeElement as HTMLElement;
    expect(html.querySelector('.invd__error')?.textContent).toContain('INVESTMENTS.DETAILS.NOT_FOUND');
    expect(html.querySelector('.invd__error button')).toBeNull();

    TestBed.resetTestingModule();
    api.getProjectById.and.returnValue(throwError(() => new HttpErrorResponse({ status: 503 })));
    const fixture = create();
    html = fixture.nativeElement as HTMLElement;
    expect(html.querySelector('.invd__error')?.textContent).toContain('INVESTMENTS.DETAILS.LOAD_ERROR');

    loadOk();
    html.querySelector<HTMLButtonElement>('.invd__error button')!.click();
    fixture.detectChanges();
    expect(html.querySelector('.invd__error')).toBeNull();
    expect(html.querySelector('h1')).not.toBeNull();
  });

  it('shows the city through the location lookup, not the stored (Arabic) text', () => {
    loadOk();
    const html = create().nativeElement as HTMLElement;

    const line = html.querySelector('.invd__hero-overlay p')?.textContent ?? '';
    expect(line).toContain('city:حلب');
    expect(line).not.toContain('SY');
  });

  it('sends a visitor without an account to log in and back to this project', () => {
    loadOk();
    const fixture = create();
    const router = TestBed.inject(Router);
    const navigate = spyOn(router, 'navigate').and.resolveTo(true);
    spyOnProperty(router, 'url').and.returnValue(`/investments/${ID}`);

    fixture.componentInstance.toggleWatchlist();
    fixture.componentInstance.expressInterest();

    expect(navigate.calls.allArgs()).toEqual([
      [['/auth/login'], { queryParams: { returnUrl: `/investments/${ID}` } }],
      [['/auth/login'], { queryParams: { returnUrl: `/investments/${ID}` } }]
    ]);
  });

  it('refuses a term below one month in the page language, without calling the API', () => {
    loadOk();
    const page = create().componentInstance;
    page.calculatorAmount = 5000;
    page.calculatorTermMonths = 0;

    page.runCalculator();

    expect(api.calculate).not.toHaveBeenCalled();
    expect(page.calculatorError()).toBe('INVESTMENTS.CALCULATOR.TERM_ERROR');
  });

  it('shows the translated calculator disclaimer, not the fixed Arabic sentence the API sends', () => {
    loadOk();
    const fixture = create();
    fixture.componentInstance.calculatorResult.set({
      currency: 'USD', disclaimer: 'جملة عربية من الخادم',
      conservative: { estimatedTotal: 1, estimatedReturnAmount: 1 },
      base: { estimatedTotal: 1, estimatedReturnAmount: 1 },
      optimistic: { estimatedTotal: 1, estimatedReturnAmount: 1 }
    } as unknown as InvestmentCalculatorResult);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).querySelector('.invd__disclaimer--full')?.textContent ?? '';
    expect(text).toContain('INVESTMENTS.CALCULATOR.DISCLAIMER');
    expect(text).not.toContain('جملة عربية');
  });
});
