import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { InvestmentWatchlistPage } from './investment-watchlist.page';
import { InvestmentApiService } from '../../../core/api/investment-api.service';
import { LocationNamesService } from '../../../core/api/location-names.service';
import { ToastService } from '../../../shared/services/toast.service';
import { InvestmentWatchlistItem } from '../../../core/models/investment.model';

function entry(id: string): InvestmentWatchlistItem {
  return {
    investmentProjectId: id,
    project: { id, title: `Project ${id}`, propertyCity: 'دمشق', propertyMainImageUrl: null, minimumInvestment: 1000, currency: 'USD' }
  } as unknown as InvestmentWatchlistItem;
}

describe('InvestmentWatchlistPage (audit 2026-12-22)', () => {
  let api: jasmine.SpyObj<InvestmentApiService>;
  let toast: jasmine.SpyObj<ToastService>;

  function create() {
    TestBed.configureTestingModule({
      imports: [InvestmentWatchlistPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: InvestmentApiService, useValue: api },
        { provide: ToastService, useValue: toast },
        { provide: LocationNamesService, useValue: { city: (f: { city?: string }) => `city:${f.city}` } }
      ]
    });
    const fixture = TestBed.createComponent(InvestmentWatchlistPage);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    api = jasmine.createSpyObj('InvestmentApiService', ['getMyWatchlist', 'removeFromWatchlist']);
    toast = jasmine.createSpyObj('ToastService', ['show']);
  });

  it('links each card to its project and shows the city through the location lookup', () => {
    api.getMyWatchlist.and.returnValue(of([entry('a1')]));
    const html = create().nativeElement as HTMLElement;

    expect(html.querySelector('a.invw__link')?.getAttribute('href')).toBe('/investments/a1');
    expect(html.querySelector('.invw__meta')?.textContent).toContain('city:دمشق');
  });

  it('tells the person when removing a project fails, instead of doing nothing', () => {
    api.getMyWatchlist.and.returnValue(of([entry('a1')]));
    api.removeFromWatchlist.and.returnValue(throwError(() => new Error('down')));
    const fixture = create();

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.invw__remove')!.click();

    expect(toast.show).toHaveBeenCalledWith('INVESTMENTS.DETAILS.WATCHLIST_ERROR', 'error');
    expect(fixture.componentInstance.items().length).toBe(1);
  });
});
