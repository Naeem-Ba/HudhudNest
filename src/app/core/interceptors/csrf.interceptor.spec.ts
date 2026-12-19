// =====================================================================
// ✅ Unit Tests – csrf.interceptor.spec.ts
// تغطية: RELEASE-BLOCKERS-AR.md B-20 — إرفاق X-XSRF-TOKEN على الطلبات غير
// الآمنة فقط، ولمسارات الـ API فقط، وفقط عند وجود توكن مخزَّن.
// =====================================================================
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { CsrfTokenService } from '../services/csrf-token.service';
import { CsrfInterceptor } from './csrf.interceptor';

describe('CsrfInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let csrfTokenService: CsrfTokenService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([CsrfInterceptor])),
        provideHttpClientTesting()
      ]
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    csrfTokenService = TestBed.inject(CsrfTokenService);
  });

  afterEach(() => httpMock.verify());

  it('✅ يُرفق X-XSRF-TOKEN على POST تجاه الـ API عندما يوجد توكن مخزَّن', () => {
    (csrfTokenService as unknown as { token: string | null }).token = 'cached-token';

    http.post(`${environment.apiUrl}/auth/logout`, {}).subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/auth/logout`);
    expect(req.request.headers.get('X-XSRF-TOKEN')).toBe('cached-token');
    req.flush({});
  });

  it('✅ لا يُرفق أي رأس على GET حتى لو وُجد توكن مخزَّن (طريقة آمنة)', () => {
    (csrfTokenService as unknown as { token: string | null }).token = 'cached-token';

    http.get(`${environment.apiUrl}/listings/1`).subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/listings/1`);
    expect(req.request.headers.has('X-XSRF-TOKEN')).toBeFalse();
    req.flush({});
  });

  it('✅ لا يُرفق أي رأس عندما لا يوجد توكن مخزَّن، ولا يُجلب توكن لطلب خارج /auth/ (الكوكي لا يصل إليه أصلًا)', () => {
    http.post(`${environment.apiUrl}/listings/1/favorite`, {}).subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/listings/1/favorite`);
    expect(req.request.headers.has('X-XSRF-TOKEN')).toBeFalse();
    req.flush({});
  });

  it('✅ لا يُرفق أي رأس على طلب خارج الـ API (مثل i18n) حتى مع وجود توكن', () => {
    (csrfTokenService as unknown as { token: string | null }).token = 'cached-token';

    http.post('/i18n/ar.json', {}).subscribe();

    const req = httpMock.expectOne('/i18n/ar.json');
    expect(req.request.headers.has('X-XSRF-TOKEN')).toBeFalse();
    req.flush({});
  });

  // ───────────────────────── R-04: the token on demand, and one more chance ─────────────────────────

  const url = (path: string) => `${environment.apiUrl}${path}`;
  const csrfUrl = () => httpMock.match(r => r.url.endsWith('/security/csrf-token'));
  const csrfFailure = { code: 'CSRF_VALIDATION_FAILED' };
  const forbidden = { status: 403, statusText: 'Forbidden' };

  it('an unsafe request under /auth/ with no token fetches one first and sends it', () => {
    let answered = false;
    http.post(url('/auth/login'), { email: 'a@example.com' }).subscribe(() => (answered = true));

    httpMock.expectNone(url('/auth/login')); // nothing leaves before the token is here
    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).flush({ csrfToken: 'fresh-token' });

    const login = httpMock.expectOne(url('/auth/login'));
    expect(login.request.headers.get('X-XSRF-TOKEN')).toBe('fresh-token');
    login.flush({});
    expect(answered).toBeTrue();
  });

  it('anonymous forgot-password gets the same treatment as sign-in', () => {
    http.post(url('/auth/forgot-password'), { email: 'a@example.com' }).subscribe();

    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).flush({ csrfToken: 'fresh-token' });
    const req = httpMock.expectOne(url('/auth/forgot-password'));
    expect(req.request.headers.get('X-XSRF-TOKEN')).toBe('fresh-token');
    req.flush({});
  });

  it('with a token in memory nothing is fetched', () => {
    (csrfTokenService as unknown as { token: string | null }).token = 'cached-token';

    http.post(url('/auth/login'), {}).subscribe();

    const req = httpMock.expectOne(url('/auth/login'));
    expect(req.request.headers.get('X-XSRF-TOKEN')).toBe('cached-token');
    expect(csrfUrl().length).toBe(0);
    req.flush({});
  });

  it('a safe request under /auth/ never fetches a token', () => {
    http.get(url('/auth/me')).subscribe();

    httpMock.expectOne(url('/auth/me')).flush({});
    expect(csrfUrl().length).toBe(0);
  });

  it('two requests that need a token in the same moment share ONE fetch', () => {
    http.post(url('/auth/login'), {}).subscribe();
    http.post(url('/auth/forgot-password'), {}).subscribe();

    const fetches = csrfUrl();
    expect(fetches.length).toBe(1);
    fetches[0].flush({ csrfToken: 'shared-token' });

    for (const path of ['/auth/login', '/auth/forgot-password']) {
      const req = httpMock.expectOne(url(path));
      expect(req.request.headers.get('X-XSRF-TOKEN')).toBe('shared-token');
      req.flush({});
    }
  });

  it('if the token cannot be fetched the request still goes out (without a header) and is judged by the server', () => {
    let status = 0;
    http.post(url('/auth/login'), {}).subscribe({ error: e => (status = e.status) });

    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).error(new ProgressEvent('offline'));
    const login = httpMock.expectOne(url('/auth/login'));
    expect(login.request.headers.has('X-XSRF-TOKEN')).toBeFalse();
    login.flush({ message: 'no' }, { status: 500, statusText: 'Server Error' });
    expect(status).toBe(500);
  });

  it('403 CSRF_VALIDATION_FAILED: a fresh token is fetched and the request is sent ONCE more', () => {
    (csrfTokenService as unknown as { token: string | null }).token = 'stale-token';
    let answered = false;
    http.post(url('/auth/login'), { email: 'a@example.com' }).subscribe(() => (answered = true));

    const first = httpMock.expectOne(url('/auth/login'));
    expect(first.request.headers.get('X-XSRF-TOKEN')).toBe('stale-token');
    first.flush(csrfFailure, forbidden);

    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).flush({ csrfToken: 'new-token' });
    const second = httpMock.expectOne(url('/auth/login'));
    expect(second.request.headers.get('X-XSRF-TOKEN')).toBe('new-token');
    expect(second.request.body).toEqual({ email: 'a@example.com' });
    second.flush({});
    expect(answered).toBeTrue();
  });

  it('a second CSRF refusal reaches the caller: exactly two requests, no third, no second fetch', () => {
    (csrfTokenService as unknown as { token: string | null }).token = 'stale-token';
    let status = 0;
    http.post(url('/auth/login'), {}).subscribe({ error: e => (status = e.status) });

    httpMock.expectOne(url('/auth/login')).flush(csrfFailure, forbidden);
    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).flush({ csrfToken: 'new-token' });
    httpMock.expectOne(url('/auth/login')).flush(csrfFailure, forbidden);

    expect(status).toBe(403);
    httpMock.expectNone(url('/auth/login'));
    expect(csrfUrl().length).toBe(0);
  });

  it('a retry whose token fetch fails is sent once, without a header, and its answer is final', () => {
    (csrfTokenService as unknown as { token: string | null }).token = 'stale-token';
    let status = 0;
    http.post(url('/auth/login'), {}).subscribe({ error: e => (status = e.status) });

    httpMock.expectOne(url('/auth/login')).flush(csrfFailure, forbidden);
    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).error(new ProgressEvent('offline'));
    const retry = httpMock.expectOne(url('/auth/login'));
    expect(retry.request.headers.has('X-XSRF-TOKEN')).toBeFalse();
    retry.flush(csrfFailure, forbidden);

    expect(status).toBe(403);
    httpMock.expectNone(url('/auth/login'));
  });

  it('errors that are not CSRF failures are never retried (403 other code, 401, 422, 500, network)', () => {
    (csrfTokenService as unknown as { token: string | null }).token = 'cached-token';
    const failures: { body: unknown; init: { status: number; statusText: string } }[] = [
      { body: { code: 'FORBIDDEN' }, init: forbidden },
      { body: {}, init: { status: 401, statusText: 'Unauthorized' } },
      { body: {}, init: { status: 422, statusText: 'Unprocessable' } },
      { body: {}, init: { status: 500, statusText: 'Server Error' } }
    ];

    for (const failure of failures) {
      http.post(url('/auth/register'), {}).subscribe({ error: () => undefined });
      httpMock.expectOne(url('/auth/register')).flush(failure.body, failure.init);
      httpMock.expectNone(url('/auth/register'));
    }

    http.post(url('/auth/register'), {}).subscribe({ error: () => undefined });
    httpMock.expectOne(url('/auth/register')).error(new ProgressEvent('offline'));
    httpMock.expectNone(url('/auth/register'));
    expect(csrfUrl().length).toBe(0);
  });

  it('a request that already carries the header (the sign-out retry) is left alone: no fetch, no second retry here', () => {
    http.post(url('/auth/logout'), {}, { headers: { 'X-XSRF-TOKEN': 'explicit' } }).subscribe({ error: () => undefined });

    const req = httpMock.expectOne(url('/auth/logout'));
    expect(req.request.headers.get('X-XSRF-TOKEN')).toBe('explicit');
    req.flush(csrfFailure, forbidden);
    httpMock.expectNone(url('/auth/logout'));
    expect(csrfUrl().length).toBe(0);
  });

  it('sign-out is never retried by this interceptor (AuthApiService.logout owns that single retry)', () => {
    (csrfTokenService as unknown as { token: string | null }).token = 'stale-token';
    http.post(url('/auth/logout'), {}).subscribe({ error: () => undefined });

    httpMock.expectOne(url('/auth/logout')).flush(csrfFailure, forbidden);

    httpMock.expectNone(url('/auth/logout'));
    expect(csrfUrl().length).toBe(0);
  });
});
