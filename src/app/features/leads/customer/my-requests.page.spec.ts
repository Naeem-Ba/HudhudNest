import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, of, throwError } from 'rxjs';

import { MyPublicLeadsService } from '../../../core/api/public-leads.service';
import { MyPublicLead } from '../../../core/models/public-lead.model';
import { MyRequestsPage } from './my-requests.page';

const lead = (id: string, o: Partial<MyPublicLead> = {}): MyPublicLead => ({
  leadId: id, referenceCode: 'HN-' + id.toUpperCase().padEnd(8, '2'), kind: 'Rent', createdAt: '2026-12-09T09:00:00Z', state: 'NotViewed',
  graceEndsAt: null, closedAt: null, allowedActions: ['AgreedWithOffice', 'NoLongerNeeded'], stillFollowing: false, ...o
});

const page = (items: MyPublicLead[], totalCount = items.length) => ({ items, totalCount, page: 1, pageSize: 20, totalPages: 1, hasNext: false, hasPrevious: false });

describe('MyRequestsPage', () => {
  let api: jasmine.SpyObj<MyPublicLeadsService>;
  let fixture: ComponentFixture<MyRequestsPage>;
  const all = (sel: string) => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(sel));

  function create() {
    TestBed.configureTestingModule({
      imports: [MyRequestsPage, TranslateModule.forRoot()],
      providers: [provideRouter([]), { provide: MyPublicLeadsService, useValue: api }]
    });
    fixture = TestBed.createComponent(MyRequestsPage);
    fixture.detectChanges();
  }

  beforeEach(() => { api = jasmine.createSpyObj('MyPublicLeadsService', ['list', 'answer']); });

  it('lists the customer\'s requests with their state', () => {
    api.list.and.returnValue(of(page([lead('aaaa'), lead('bbbb', { state: 'CompletedByOffice' })])));
    create();
    expect(all('[data-testid="my-request"]').length).toBe(2);
    expect(api.list).toHaveBeenCalledWith(1, 20);
  });

  it('shows an empty state with a way to send a request', () => {
    api.list.and.returnValue(of(page([])));
    create();
    expect(all('[data-testid="my-requests-empty"]').length).toBe(1);
  });

  it('a load failure offers a retry', () => {
    api.list.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    create();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')).not.toBeNull();
  });

  it('loads the next page and appends it', () => {
    api.list.and.returnValues(of(page([lead('aaaa')], 25)), of(page([lead('bbbb')], 25)));
    create();
    all('[data-testid="my-requests-more"]')[0].click();
    fixture.detectChanges();
    expect(api.list).toHaveBeenCalledWith(2, 20);
    expect(all('[data-testid="my-request"]').length).toBe(2);
    expect(all('[data-testid="my-requests-more"]').length).toBe(0);
  });

  it('an answer updates only that request, and a second answer while one runs is ignored', () => {
    api.list.and.returnValue(of(page([lead('aaaa'), lead('bbbb')])));
    const pending = new Subject<MyPublicLead>();
    api.answer.and.returnValue(pending);
    create();
    const first = fixture.componentInstance.items()[0];
    fixture.componentInstance.answer(first, { action: 'NoLongerNeeded' });
    fixture.componentInstance.answer(fixture.componentInstance.items()[1], { action: 'NoLongerNeeded' });
    expect(api.answer).toHaveBeenCalledTimes(1);
    expect(api.answer).toHaveBeenCalledWith('aaaa', 'NoLongerNeeded', undefined);

    pending.next(lead('aaaa', { state: 'ClosedByCustomer', allowedActions: [], closedAt: '2026-12-09T10:00:00Z' }));
    pending.complete();
    fixture.detectChanges();
    expect(fixture.componentInstance.items()[0].state).toBe('ClosedByCustomer');
    expect(fixture.componentInstance.items()[1].state).toBe('NotViewed');
  });

  it('a refused answer shows the error under that request only', () => {
    api.list.and.returnValue(of(page([lead('aaaa'), lead('bbbb')])));
    api.answer.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    create();
    fixture.componentInstance.answer(fixture.componentInstance.items()[1], { action: 'StillSearching' });
    fixture.detectChanges();
    expect(all('[data-testid="lead-answer-error"]').length).toBe(1);
  });
});
