import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';

import { AdminOfficePickerComponent } from './admin-office-picker.component';
import { AdminAgenciesService } from '../../../../core/api/admin-agencies.service';
import { AdminAgencySummary } from '../../../../core/models/agency.model';
import { PagedResult } from '../../../../core/models/api.model';

function office(id: string, name: string, status: AdminAgencySummary['verificationStatus'] = 'Verified'): AdminAgencySummary {
  return {
    id, name, slug: id, isActive: true, verificationStatus: status, ownerUserId: 'o', ownerName: 'Owner',
    memberCount: 1, activeListingCount: 0, createdAt: '2026-01-01T00:00:00Z'
  };
}

function page(items: AdminAgencySummary[]): PagedResult<AdminAgencySummary> {
  return { items, totalCount: items.length, page: 1, pageSize: 8, totalPages: 1, hasNext: false, hasPrevious: false };
}

describe('AdminOfficePickerComponent', () => {
  let agencies: jasmine.SpyObj<AdminAgenciesService>;
  let fixture: ComponentFixture<AdminOfficePickerComponent>;

  beforeEach(() => {
    agencies = jasmine.createSpyObj('AdminAgenciesService', ['search']);
    TestBed.configureTestingModule({
      imports: [AdminOfficePickerComponent, TranslateModule.forRoot()],
      providers: [{ provide: AdminAgenciesService, useValue: agencies }]
    });
    fixture = TestBed.createComponent(AdminOfficePickerComponent);
    fixture.detectChanges();
  });

  it('does not search for fewer than two characters', fakeAsync(() => {
    fixture.componentInstance.onTerm('a');
    tick(400);

    expect(agencies.search).not.toHaveBeenCalled();
    expect(fixture.componentInstance.results()).toEqual([]);
  }));

  it('searches once after the typing pauses and lists the offices with their verification state', fakeAsync(() => {
    agencies.search.and.returnValue(of(page([office('a1', 'Alpha'), office('a2', 'Alpine', 'Pending')])));

    fixture.componentInstance.onTerm('al');
    fixture.componentInstance.onTerm('alp');
    tick(400);
    fixture.detectChanges();

    expect(agencies.search).toHaveBeenCalledOnceWith({ search: 'alp', pageSize: 8 });
    expect(fixture.componentInstance.results().map(o => o.id)).toEqual(['a1', 'a2']);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Alpha');
  }));

  it('reports the chosen office, shows it in place of the search and can be cleared', fakeAsync(() => {
    const picked: (AdminAgencySummary | null)[] = [];
    fixture.componentInstance.officeSelected.subscribe(o => picked.push(o));
    agencies.search.and.returnValue(of(page([office('a1', 'Alpha')])));
    fixture.componentInstance.onTerm('alpha');
    tick(400);

    fixture.componentInstance.choose(office('a1', 'Alpha'));
    fixture.detectChanges();
    expect(fixture.componentInstance.chosen()?.id).toBe('a1');
    expect(fixture.componentInstance.results()).toEqual([]);

    fixture.componentInstance.clear();
    expect(picked.map(o => o?.id ?? null)).toEqual(['a1', null]);
  }));

  it('survives a failing search without throwing', fakeAsync(() => {
    agencies.search.and.returnValue(throwError(() => new Error('boom')));

    fixture.componentInstance.onTerm('alpha');
    tick(400);

    expect(fixture.componentInstance.loading()).toBeFalse();
    expect(fixture.componentInstance.results()).toEqual([]);
  }));
});
