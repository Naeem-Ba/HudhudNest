import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { AgencyInvestmentNewPage } from './agency-investment-new.page';
import { AgenciesApiService } from '../../../core/api/agencies-api.service';
import { AgencyInvestmentApiService } from '../../../core/api/agency-investment-api.service';
import { PropertyApiService } from '../../../core/api/property-api.service';
import { Agency } from '../../../core/models/agency.model';
import { Property } from '../../../core/models/property.model';
import { ToastService } from '../../../shared/services/toast.service';
import { provideLocationNamesStub } from '../../../core/api/location-names.service.testing';

const prop = (id: string, agencyId: string | null): Property => ({ id, title: `T-${id}`, city: 'Damascus', agencyId } as Property);

describe('AgencyInvestmentNewPage', () => {
  let agencies: jasmine.SpyObj<AgenciesApiService>;
  let properties: jasmine.SpyObj<PropertyApiService>;
  let api: jasmine.SpyObj<AgencyInvestmentApiService>;
  let toast: jasmine.SpyObj<ToastService>;

  function create(office: Agency | null, mine: Property[]) {
    agencies.getMine.and.returnValue(of(office));
    properties.getMyProperties.and.returnValue(of(mine));
    TestBed.configureTestingModule({
      imports: [AgencyInvestmentNewPage, TranslateModule.forRoot()],
      providers: [
        provideLocationNamesStub(),
        provideRouter([]),
        { provide: AgenciesApiService, useValue: agencies },
        { provide: PropertyApiService, useValue: properties },
        { provide: AgencyInvestmentApiService, useValue: api },
        { provide: ToastService, useValue: toast }
      ]
    });
    const fixture = TestBed.createComponent(AgencyInvestmentNewPage);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    agencies = jasmine.createSpyObj('AgenciesApiService', ['getMine']);
    properties = jasmine.createSpyObj('PropertyApiService', ['getMyProperties']);
    api = jasmine.createSpyObj('AgencyInvestmentApiService', ['create']);
    toast = jasmine.createSpyObj('ToastService', ['success', 'error', 'show']);
  });

  it('offers only the listings tied to the caller\'s office, not the person\'s other listings', () => {
    const fixture = create({ id: 'a1' } as Agency, [prop('x', 'a1'), prop('y', null), prop('z', 'other')]);

    expect(fixture.componentInstance.listings().map(p => p.id)).toEqual(['x']);
  });

  it('says so when the office has no listings, and shows no form', () => {
    const fixture = create({ id: 'a1' } as Agency, [prop('y', null)]);
    const html = fixture.nativeElement as HTMLElement;

    expect(html.querySelector('[data-testid="office-investment-no-listings"]')).not.toBeNull();
    expect(html.querySelector('form')).toBeNull();
  });

  it('does not submit an incomplete form', () => {
    const fixture = create({ id: 'a1' } as Agency, [prop('x', 'a1')]);

    fixture.componentInstance.submit();

    expect(api.create).not.toHaveBeenCalled();
    expect(fixture.componentInstance.submitted()).toBeTrue();
  });

  it('creates the draft with the chosen listing (no office id) and opens the project', () => {
    const fixture = create({ id: 'a1' } as Agency, [prop('x', 'a1')]);
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    api.create.and.returnValue(of({ id: 'new1' }));

    fixture.componentInstance.form.patchValue({ propertyId: 'x', title: ' Villa ', description: ' Nice ', currency: 'usd' });
    fixture.componentInstance.submit();

    expect(api.create).toHaveBeenCalledOnceWith({
      propertyId: 'x', title: 'Villa', description: 'Nice', projectType: 'Residential', currency: 'USD'
    });
    expect(navigate).toHaveBeenCalledWith(['/my-agency/investments', 'new1']);
  });

  it('shows the API refusal (for example a second open project) and stays on the page', () => {
    const fixture = create({ id: 'a1' } as Agency, [prop('x', 'a1')]);
    const navigate = spyOn(TestBed.inject(Router), 'navigate');
    api.create.and.returnValue(throwError(() => new Error('409')));

    fixture.componentInstance.form.patchValue({ propertyId: 'x', title: 'V', description: 'D' });
    fixture.componentInstance.submit();

    expect(toast.error).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(fixture.componentInstance.saving()).toBeFalse();
  });
});
