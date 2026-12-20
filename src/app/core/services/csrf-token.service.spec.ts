// =====================================================================
// ✅ Unit Tests – csrf-token.service.spec.ts
// تغطية: RELEASE-BLOCKERS-AR.md B-20 — fetchToken()/getToken()/clear().
// =====================================================================
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { CsrfTokenService } from './csrf-token.service';
import { TokenStorageService } from './token-storage.service';

describe('CsrfTokenService', () => {
  let service: CsrfTokenService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });

    service = TestBed.inject(CsrfTokenService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('✅ لا يوجد توكن قبل أي استدعاء لـ fetchToken()', () => {
    expect(service.getToken()).toBeNull();
  });

  it('✅ fetchToken() يقرأ csrfToken من جسم الاستجابة ويخزّنه', done => {
    service.fetchToken().subscribe(() => {
      expect(service.getToken()).toBe('token-value-123');
      done();
    });

    const req = httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`);
    expect(req.request.method).toBe('GET');
    expect(req.request.withCredentials).toBeTrue();
    req.flush({ csrfToken: 'token-value-123' });
  });

  it('✅ فشل الجلب (خطأ شبكة) لا يرمي — يُفرغ التوكن ويكمل بهدوء', done => {
    service.fetchToken().subscribe(() => {
      expect(service.getToken()).toBeNull();
      done();
    });

    const req = httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`);
    req.error(new ProgressEvent('network error'));
  });

  it('✅ clear() يمسح التوكن المخزَّن', done => {
    service.fetchToken().subscribe(() => {
      expect(service.getToken()).toBe('abc');
      service.clear();
      expect(service.getToken()).toBeNull();
      done();
    });

    httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`).flush({ csrfToken: 'abc' });
  });

  // ───────────────────────── R-04: shared fetch and session epoch ─────────────────────────

  it('concurrent fetchToken() calls of one session share ONE request', () => {
    let done = 0;
    service.fetchToken().subscribe(() => done++);
    service.fetchToken().subscribe(() => done++);

    const requests = httpMock.match(`${environment.apiUrl}/security/csrf-token`);
    expect(requests.length).toBe(1);
    requests[0].flush({ csrfToken: 'one' });
    expect(done).toBe(2);
    expect(service.getToken()).toBe('one');
  });

  it('a later fetchToken() after the first one finished sends a new request', () => {
    service.fetchToken().subscribe();
    httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`).flush({ csrfToken: 'one' });

    service.fetchToken().subscribe();
    httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`).flush({ csrfToken: 'two' });
    expect(service.getToken()).toBe('two');
  });

  it('an answer that arrives after the session was ended is dropped and does not overwrite anything', () => {
    const storage = TestBed.inject(TokenStorageService);
    service.fetchToken().subscribe();
    const late = httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`);

    storage.clear(); // sign-out moves the session epoch
    late.flush({ csrfToken: 'token-of-the-old-session' });

    expect(service.getToken()).toBeNull();
  });

  it('a late answer never overwrites the token a newer session already fetched', () => {
    const storage = TestBed.inject(TokenStorageService);
    service.fetchToken().subscribe();
    const old = httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`);

    storage.clear();
    service.fetchToken().subscribe(); // the newer session asks again: its own request, not the old one
    const fresh = httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`);
    fresh.flush({ csrfToken: 'new-session-token' });
    old.flush({ csrfToken: 'old-session-token' });

    expect(service.getToken()).toBe('new-session-token');
  });

  it('a late FAILURE of an old fetch does not empty the token of the newer session', () => {
    const storage = TestBed.inject(TokenStorageService);
    service.fetchToken().subscribe();
    const old = httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`);

    storage.clear();
    service.fetchToken().subscribe();
    httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`).flush({ csrfToken: 'new-session-token' });
    old.error(new ProgressEvent('offline'));

    expect(service.getToken()).toBe('new-session-token');
  });

  it('clear() lets the next fetchToken() start its own request even while an old one is on the wire', () => {
    service.fetchToken().subscribe();
    const old = httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`);

    service.clear();
    service.fetchToken().subscribe();
    const next = httpMock.expectOne(`${environment.apiUrl}/security/csrf-token`);
    expect(next).not.toBe(old);
    old.flush({ csrfToken: 'a' });
    next.flush({ csrfToken: 'b' });
  });
});
