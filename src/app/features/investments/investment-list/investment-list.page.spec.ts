import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, of, throwError } from 'rxjs';

import { InvestmentListPage } from './investment-list.page';
import { InvestmentApiService } from '../../../core/api/investment-api.service';
import { LocationNamesService } from '../../../core/api/location-names.service';
import { PageMetaService } from '../../../core/services/page-meta.service';
import { InvestmentProjectSummary } from '../../../core/models/investment.model';
import { PagedResult } from '../../../core/models/api.model';

function summary(id: string, over: Partial<InvestmentProjectSummary> = {}): InvestmentProjectSummary {
  return {
    id, title: `Project ${id}`, shortDescription: null, projectType: 'Residential', status: 'Published',
    propertyCity: 'حلب', propertyCountryCode: 'SY', propertyMainImageUrl: null, targetAmount: 100000,
    raisedAmount: 10000, minimumInvestment: 1000, maximumInvestment: null, currency: 'USD',
    investmentTermMonths: 12, expectedReturnMin: 5, expectedReturnMax: 10, riskLevel: 'Low', publishedAt: null,
    remainingAmount: 90000, fundingProgressPercent: 10, ...over
  };
}

function paged(items: InvestmentProjectSummary[], page = 1, totalCount = items.length): PagedResult<InvestmentProjectSummary> {
  return { items, totalCount, page, pageSize: 12 } as PagedResult<InvestmentProjectSummary>;
}

describe('InvestmentListPage (audit 2026-12-22)', () => {
  let api: jasmine.SpyObj<InvestmentApiService>;

  function create() {
    TestBed.configureTestingModule({
      imports: [InvestmentListPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: InvestmentApiService, useValue: api },
        // The real service reads the lookup tables from the API; the test only needs to see that the page asks it.
        { provide: LocationNamesService, useValue: { city: (f: { city?: string }) => `city:${f.city}` } },
        { provide: PageMetaService, useValue: jasmine.createSpyObj('PageMetaService', ['applyTranslated', 'clear']) }
      ]
    });
    const fixture = TestBed.createComponent(InvestmentListPage);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    api = jasmine.createSpyObj('InvestmentApiService', ['getProjects']);
  });

  it('makes every card a real link to the project, so keyboard users and crawlers can follow it', () => {
    api.getProjects.and.returnValue(of(paged([summary('a1'), summary('b2')])));
    const html = create().nativeElement as HTMLElement;

    const links = Array.from(html.querySelectorAll<HTMLAnchorElement>('article a.invl__card-link'));
    expect(links.map(a => a.getAttribute('href'))).toEqual(['/investments/a1', '/investments/b2']);
    expect(links[0].closest('h2')).not.toBeNull();
  });

  it('shows the city through the location lookup (the stored text is usually Arabic)', () => {
    api.getProjects.and.returnValue(of(paged([summary('a1', { propertyCity: 'حلب' })])));
    const html = create().nativeElement as HTMLElement;

    expect(html.querySelector('.invl__card-meta')?.textContent).toContain('city:حلب');
  });

  it('shows the empty state, not an error, when there are no projects', () => {
    api.getProjects.and.returnValue(of(paged([])));
    const html = create().nativeElement as HTMLElement;

    expect(html.querySelector('app-empty-state')).not.toBeNull();
    expect(html.querySelector('.invl__error')).toBeNull();
  });

  it('shows a retry button on a load error and loads again when it is pressed', () => {
    api.getProjects.and.returnValues(throwError(() => new Error('down')), of(paged([summary('a1')])));
    const fixture = create();
    const html = fixture.nativeElement as HTMLElement;

    expect(html.querySelector('.invl__error')?.textContent).toContain('INVESTMENTS.LIST.LOAD_ERROR');
    html.querySelector<HTMLButtonElement>('.invl__error button')!.click();
    fixture.detectChanges();

    expect(api.getProjects).toHaveBeenCalledTimes(2);
    expect(html.querySelector('.invl__error')).toBeNull();
    expect(html.querySelectorAll('article.invl__card').length).toBe(1);
  });

  it('ignores a slow answer to an old filter once a newer request was made', () => {
    const slow = new Subject<PagedResult<InvestmentProjectSummary>>();
    api.getProjects.and.returnValues(of(paged([summary('first')])), slow, of(paged([summary('latest')])));
    const fixture = create();
    const page = fixture.componentInstance;

    page.search = 'old filter';
    page.applyFilters();      // slow, still pending
    page.search = '';
    page.applyFilters();      // newer, answers at once
    slow.next(paged([]));     // the old answer arrives last: it must not replace the list
    slow.complete();
    fixture.detectChanges();

    expect(page.projects().map(p => p.id)).toEqual(['latest']);
  });

  it('names the pagination and its buttons, and moves to the top when the page changes', () => {
    api.getProjects.and.returnValue(of(paged([summary('a1')], 1, 30)));
    const fixture = create();
    const html = fixture.nativeElement as HTMLElement;
    const top = jasmine.createSpy('scrollIntoView');
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = top;

    try {
      const nav = html.querySelector('nav.invl__pagination')!;
      expect(nav.getAttribute('aria-label')).toBe('COMMON.PAGINATION');
      const buttons = Array.from(nav.querySelectorAll('button'));
      expect(buttons.map(b => b.getAttribute('aria-label'))).toEqual(['COMMON.PREVIOUS', 'COMMON.NEXT']);

      api.getProjects.and.returnValue(of(paged([summary('b2')], 2, 30)));
      buttons[1].click();
      expect(top).toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});
