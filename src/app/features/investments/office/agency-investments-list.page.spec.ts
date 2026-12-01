import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { AgencyInvestmentsListPage } from './agency-investments-list.page';
import { AgenciesApiService } from '../../../core/api/agencies-api.service';
import { AgencyInvestmentApiService } from '../../../core/api/agency-investment-api.service';
import { Agency } from '../../../core/models/agency.model';
import { AgencyInvestmentListItem } from '../../../core/models/investment.model';

function item(over: Partial<AgencyInvestmentListItem> = {}): AgencyInvestmentListItem {
  return {
    id: 'p1', propertyId: 'x', propertyTitle: 'Villa', title: 'Villa project', status: 'Draft', projectType: 'Residential',
    targetAmount: 100000, currency: 'USD', createdAt: '2026-12-01T00:00:00Z', publishedAt: null, rejectionReason: null,
    isOwnershipVerified: false, canEdit: true, ...over
  };
}

describe('AgencyInvestmentsListPage', () => {
  let agencies: jasmine.SpyObj<AgenciesApiService>;
  let api: jasmine.SpyObj<AgencyInvestmentApiService>;

  function create(office: Agency | null) {
    agencies.getMine.and.returnValue(of(office));
    TestBed.configureTestingModule({
      imports: [AgencyInvestmentsListPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: AgenciesApiService, useValue: agencies },
        { provide: AgencyInvestmentApiService, useValue: api }
      ]
    });
    const fixture = TestBed.createComponent(AgencyInvestmentsListPage);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    agencies = jasmine.createSpyObj('AgenciesApiService', ['getMine']);
    api = jasmine.createSpyObj('AgencyInvestmentApiService', ['list']);
  });

  it('asks for an office instead of listing when the person has none, and never calls the list endpoint', () => {
    const fixture = create(null);
    const html = fixture.nativeElement as HTMLElement;

    expect(api.list).not.toHaveBeenCalled();
    expect(html.querySelector('[data-testid="office-investment-no-office"]')).not.toBeNull();
    expect(html.querySelector('[data-testid="office-investment-new"]')).toBeNull();
  });

  it('shows an empty state for an office without projects', () => {
    api.list.and.returnValue(of([]));
    const fixture = create({ id: 'a1' } as Agency);

    expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="office-investment-empty"]')).not.toBeNull();
  });

  it('shows the return reason only on a returned (Rejected) project', () => {
    api.list.and.returnValue(of([
      item({ id: 'a', status: 'Rejected', rejectionReason: 'Ownership document unreadable', canEdit: true }),
      item({ id: 'b', status: 'UnderReview', canEdit: false })
    ]));
    const fixture = create({ id: 'a1' } as Agency);
    const html = fixture.nativeElement as HTMLElement;

    expect(html.querySelectorAll('[data-testid="office-investment-item"]').length).toBe(2);
    const returned = html.querySelectorAll('[data-testid="office-investment-returned"]');
    expect(returned.length).toBe(1);
    expect(returned[0].textContent).toContain('Ownership document unreadable');
  });

  it('shows a retry when the list cannot be loaded', () => {
    api.list.and.returnValue(throwError(() => new Error('403')));
    const fixture = create({ id: 'a1' } as Agency);

    expect(fixture.componentInstance.error()).toBeTrue();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).not.toBeNull();
  });
});
