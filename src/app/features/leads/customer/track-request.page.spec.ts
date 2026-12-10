import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subject, of, throwError } from 'rxjs';

import { PublicLeadsService } from '../../../core/api/public-leads.service';
import { PublicLeadTracking } from '../../../core/models/public-lead.model';
import { TrackRequestPage } from './track-request.page';

const view = (o: Partial<PublicLeadTracking> = {}): PublicLeadTracking => ({
  referenceCode: 'HN-ABCD2345', kind: 'Buy', createdAt: '2026-12-09T09:00:00Z', state: 'NotViewed', graceEndsAt: null, closedAt: null,
  allowedActions: ['AgreedWithOffice', 'NoLongerNeeded'], stillFollowing: false, ...o
});

describe('TrackRequestPage', () => {
  let api: jasmine.SpyObj<PublicLeadsService>;
  let fixture: ComponentFixture<TrackRequestPage>;
  const q = <T extends HTMLElement>(sel: string) => (fixture.nativeElement as HTMLElement).querySelector<T>(sel);

  function create(query: Record<string, string> = {}) {
    TestBed.configureTestingModule({
      imports: [TrackRequestPage, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
        { provide: PublicLeadsService, useValue: api }
      ]
    });
    fixture = TestBed.createComponent(TrackRequestPage);
    fixture.detectChanges();
  }

  const type = (ref: string, code: string) => {
    fixture.componentInstance.reference.set(ref);
    fixture.componentInstance.code.set(code);
    fixture.detectChanges();
  };

  beforeEach(() => { api = jasmine.createSpyObj('PublicLeadsService', ['track', 'answer']); });

  it('prefills only the reference from the address bar and never reads a code from it', () => {
    create({ ref: 'hn-abcd2345', code: 'AAAA-AAAA-AAAA-AAAA' });
    expect(fixture.componentInstance.reference()).toBe('HN-ABCD2345');
    expect(fixture.componentInstance.code()).toBe('');
  });

  describe('the link in an e-mail', () => {
    const TOKEN = 'k1.1799999999.AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE';
    afterEach(() => window.history.replaceState(null, '', '/'));

    it('opens the request with the token (no code to type), removes the token from the address bar, and answers with it', () => {
      window.history.replaceState(null, '', `/request/track?ref=HN-ABCD2345#k=${TOKEN}`);
      api.track.and.returnValue(of(view()));
      api.answer.and.returnValue(of(view({ state: 'Closed' as never })));
      create({ ref: 'HN-ABCD2345' });
      expect(api.track).toHaveBeenCalledWith('HN-ABCD2345', TOKEN);
      expect(window.location.hash).toBe('');
      expect(window.location.search).toContain('ref=HN-ABCD2345');
      expect(q('[data-testid="track-result"]')).not.toBeNull();
      fixture.componentInstance.answer({ action: 'AgreedWithOffice' } as never);
      expect(api.answer).toHaveBeenCalledWith('HN-ABCD2345', TOKEN, 'AgreedWithOffice', undefined);
    });

    it('falls back to the form with a plain explanation when the link expired, and never keeps the token', () => {
      window.history.replaceState(null, '', `/request/track?ref=HN-ABCD2345#k=${TOKEN}`);
      api.track.and.returnValue(throwError(() => new HttpErrorResponse({ status: 404 })));
      create({ ref: 'HN-ABCD2345' });
      fixture.detectChanges();
      expect(q('[data-testid="track-form"]')).not.toBeNull();
      expect(q('[data-testid="track-error"]')?.textContent).toContain('CUSTOMER_LEADS.ERR.LINK_INVALID');
      type('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR');
      api.track.and.returnValue(of(view()));
      fixture.componentInstance.lookup();
      expect(api.track).toHaveBeenCalledWith('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR');
    });

    it('explains what the reference and the code are on the form', () => {
      create();
      expect(q('[data-testid="track-help"]')).not.toBeNull();
    });
  });

  it('needs a reference and a full-length code before it asks the server', () => {
    create();
    type('HN-ABCD2345', 'ABCD');
    expect(q<HTMLButtonElement>('[data-testid="track-submit"]')?.disabled).toBeTrue();
    fixture.componentInstance.lookup();
    expect(api.track).not.toHaveBeenCalled();
    type('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR');
    expect(q<HTMLButtonElement>('[data-testid="track-submit"]')?.disabled).toBeFalse();
  });

  it('shows the status of the request after a lookup, and does not keep the form', () => {
    api.track.and.returnValue(of(view({ state: 'ViewedNoContact' })));
    create();
    type(' HN-ABCD2345 ', ' ABCD-EFGH-JKLM-NPQR ');
    fixture.componentInstance.lookup();
    fixture.detectChanges();
    expect(api.track).toHaveBeenCalledWith('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR');
    expect(q('[data-testid="track-result"]')).not.toBeNull();
    expect(q('[data-testid="track-form"]')).toBeNull();
    expect(q('[data-testid="lead-state"]')?.textContent).toContain('ViewedNoContact');
  });

  it('every kind of wrong pair shows the same message, and a limit shows its own', () => {
    api.track.and.returnValues(
      throwError(() => new HttpErrorResponse({ status: 404 })),
      throwError(() => new HttpErrorResponse({ status: 422 })),
      throwError(() => new HttpErrorResponse({ status: 429 })));
    create();
    type('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR');
    fixture.componentInstance.lookup(); fixture.detectChanges();
    expect(q('[data-testid="track-error"]')?.textContent).toContain('CUSTOMER_LEADS.ERR.NOT_FOUND');
    fixture.componentInstance.lookup(); fixture.detectChanges();
    expect(q('[data-testid="track-error"]')?.textContent).toContain('CUSTOMER_LEADS.ERR.NOT_FOUND');
    fixture.componentInstance.lookup(); fixture.detectChanges();
    expect(q('[data-testid="track-error"]')?.textContent).toContain('CUSTOMER_LEADS.ERR.LIMIT');
  });

  it('one lookup at a time: a second call while the first is running is ignored', () => {
    const pending = new Subject<PublicLeadTracking>();
    api.track.and.returnValue(pending);
    create();
    type('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR');
    fixture.componentInstance.lookup();
    fixture.componentInstance.lookup();
    expect(api.track).toHaveBeenCalledTimes(1);
  });

  it('applies an answer through the server and shows the new state; a double answer sends once', () => {
    api.track.and.returnValue(of(view()));
    const pending = new Subject<PublicLeadTracking>();
    api.answer.and.returnValue(pending);
    create();
    type('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR');
    fixture.componentInstance.lookup();
    fixture.detectChanges();

    fixture.componentInstance.answer({ action: 'NoLongerNeeded' });
    fixture.componentInstance.answer({ action: 'NoLongerNeeded' });
    expect(api.answer).toHaveBeenCalledTimes(1);
    expect(api.answer).toHaveBeenCalledWith('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR', 'NoLongerNeeded', undefined);

    pending.next(view({ state: 'ClosedByCustomer', allowedActions: [], closedAt: '2026-12-09T10:00:00Z' }));
    pending.complete();
    fixture.detectChanges();
    expect(q('[data-testid="lead-state"]')?.textContent).toContain('ClosedByCustomer');
    expect(q('[data-testid="lead-actions"]')).toBeNull();
  });

  it('a refused answer (409) keeps the status and shows the "not available" message', () => {
    api.track.and.returnValue(of(view()));
    api.answer.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    create();
    type('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR');
    fixture.componentInstance.lookup();
    fixture.componentInstance.answer({ action: 'StillSearching' });
    fixture.detectChanges();
    expect(q('[data-testid="track-result"]')).not.toBeNull();
    expect(q('[data-testid="lead-answer-error"]')?.textContent).toContain('CUSTOMER_LEADS.ERR.NOT_AVAILABLE');
  });

  it('"forget" clears the code and the result; leaving the page clears the code too', () => {
    api.track.and.returnValue(of(view()));
    create();
    type('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR');
    fixture.componentInstance.lookup();
    fixture.detectChanges();
    q<HTMLButtonElement>('[data-testid="track-forget"]')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.code()).toBe('');
    expect(q('[data-testid="track-form"]')).not.toBeNull();

    type('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR');
    fixture.destroy();
    expect(fixture.componentInstance.code()).toBe('');
  });

  it('never stores the code in local or session storage', () => {
    api.track.and.returnValue(of(view()));
    create();
    type('HN-ABCD2345', 'ABCD-EFGH-JKLM-NPQR');
    fixture.componentInstance.lookup();
    const dump = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(dump).not.toContain('ABCD-EFGH');
  });
});
