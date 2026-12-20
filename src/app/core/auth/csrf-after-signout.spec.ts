// =====================================================================
// R-04: after a sign-out the next anonymous /auth/ request must work WITHOUT an app restart, whether or not the browser
// still holds a refresh cookie (the HttpOnly cookie cannot be inspected from here, so every case assumes it may be there).
// Real AuthApiService + real interceptor chain + real token services; only the network is replaced.
// =====================================================================
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { shareReplay } from 'rxjs';

import { environment } from '../../../environments/environment';
import { CsrfInterceptor } from '../interceptors/csrf.interceptor';
import { SignInBarrierInterceptor } from '../interceptors/sign-in-barrier.interceptor';
import { CsrfTokenService } from '../services/csrf-token.service';
import { TokenStorageService } from '../services/token-storage.service';
import { AttributionContextService } from '../sharing/attribution-context.service';
import { ReferralCodeService } from '../sharing/referral-code.service';
import { AuthApiService } from './auth-api.service';
import { LogoutBarrierService } from './logout-barrier.service';

describe('Sign-out followed by sign-in without a restart (R-04)', () => {
  let api: AuthApiService;
  let httpMock: HttpTestingController;
  let csrf: CsrfTokenService;
  let storage: TokenStorageService;
  let barrier: LogoutBarrierService;

  const url = (path: string) => `${environment.apiBaseUrl}${path}`;
  const csrfRequests = () => httpMock.match(r => r.url.endsWith('/security/csrf-token'));
  const csrfFailure = { code: 'CSRF_VALIDATION_FAILED' };
  const forbidden = { status: 403, statusText: 'Forbidden' };
  const loginAnswer = { accessToken: 'access-2', expiresIn: 1800 };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([SignInBarrierInterceptor, CsrfInterceptor])), provideHttpClientTesting()]
    });
    api = TestBed.inject(AuthApiService);
    httpMock = TestBed.inject(HttpTestingController);
    csrf = TestBed.inject(CsrfTokenService);
    storage = TestBed.inject(TokenStorageService);
    barrier = TestBed.inject(LogoutBarrierService);
    TestBed.inject(AttributionContextService).clear();
    TestBed.inject(ReferralCodeService).clear();
  });

  afterEach(() => httpMock.verify());

  function setToken(value: string): void {
    (csrf as unknown as { token: string | null }).token = value;
  }

  /** What AuthService.logout does with the request: tracked by the barrier, then the session (and the token) is dropped. */
  function signOutLocally(pushToken?: string): void {
    setToken('old'); // a signed-in page that already holds a token: the sign-out request leaves at once, with it
    const server$ = api.logout(pushToken).pipe(shareReplay({ bufferSize: 1, refCount: false }));
    server$.subscribe();
    barrier.track(server$);
    storage.clear();
    csrf.clear();
  }

  function signInWithFreshToken(token: string): void {
    let signedIn = false;
    api.login({ email: 'a@example.com' } as never).subscribe(() => (signedIn = true));
    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).flush({ csrfToken: token });
    const login = httpMock.expectOne(url('/auth/login'));
    expect(login.request.headers.get('X-XSRF-TOKEN')).toBe(token);
    login.flush(loginAnswer);
    expect(signedIn).toBeTrue();
  }

  it('sign-out answered 204, then sign-in: the token is fetched on demand and sent', () => {
    signOutLocally();
    httpMock.expectOne(url('/auth/logout')).flush(null, { status: 204, statusText: 'No Content' });

    signInWithFreshToken('token-for-login');
  });

  it('sign-out that never reached the server (network error), then sign-in: works with no restart', () => {
    signOutLocally();
    httpMock.expectOne(url('/auth/logout')).error(new ProgressEvent('offline'));

    signInWithFreshToken('token-for-login');
  });

  it('sign-out whose answer is still pending: the sign-in waits for it, then fetches its token and goes out', () => {
    signOutLocally();
    const logout = httpMock.expectOne(url('/auth/logout'));

    let signedIn = false;
    api.login({ email: 'a@example.com' } as never).subscribe(() => (signedIn = true));
    expect(csrfRequests().length).toBe(0); // held by the barrier
    httpMock.expectNone(url('/auth/login'));

    logout.flush(null, { status: 204, statusText: 'No Content' });
    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).flush({ csrfToken: 'token-for-login' });
    const login = httpMock.expectOne(url('/auth/login'));
    expect(login.request.headers.get('X-XSRF-TOKEN')).toBe('token-for-login');
    login.flush(loginAnswer);
    expect(signedIn).toBeTrue();
  });

  it('a dead refresh cookie still in the browser: forgot-password after the sign-out carries a token', () => {
    signOutLocally();
    httpMock.expectOne(url('/auth/logout')).flush(null, { status: 204, statusText: 'No Content' });

    api.forgotPassword({ email: 'a@example.com' } as never).subscribe();
    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).flush({ csrfToken: 'token-for-reset' });
    const req = httpMock.expectOne(url('/auth/forgot-password'));
    expect(req.request.headers.get('X-XSRF-TOKEN')).toBe('token-for-reset');
    req.flush({});
  });

  it('the token bootstrap fails (offline): the request is still sent, once, and its own failure reaches the form', () => {
    signOutLocally();
    httpMock.expectOne(url('/auth/logout')).error(new ProgressEvent('offline'));

    let status = -1;
    api.login({ email: 'a@example.com' } as never).subscribe({ error: e => (status = e.status) });
    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).error(new ProgressEvent('offline'));
    const login = httpMock.expectOne(url('/auth/login'));
    expect(login.request.headers.has('X-XSRF-TOKEN')).toBeFalse();
    login.flush(csrfFailure, forbidden);
    // The one retry fetches again; the network is still down, so it goes out without a header and fails for good.
    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).error(new ProgressEvent('offline'));
    httpMock.expectOne(url('/auth/login')).flush(csrfFailure, forbidden);

    expect(status).toBe(403);
    httpMock.expectNone(url('/auth/login'));
  });

  it('an expired token (403) on the sign-in is replaced and the sign-in is sent once more, then succeeds', () => {
    setToken('expired');
    let signedIn = false;
    api.login({ email: 'a@example.com' } as never).subscribe(() => (signedIn = true));

    httpMock.expectOne(url('/auth/login')).flush(csrfFailure, forbidden);
    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).flush({ csrfToken: 'renewed' });
    const retry = httpMock.expectOne(url('/auth/login'));
    expect(retry.request.headers.get('X-XSRF-TOKEN')).toBe('renewed');
    retry.flush(loginAnswer);

    expect(signedIn).toBeTrue();
    expect(csrfRequests().length).toBe(0);
  });

  it('a token answer that arrives after another sign-out/sign-in cycle cannot overwrite the new session\'s token', () => {
    signOutLocally();
    httpMock.expectOne(url('/auth/logout')).flush(null, { status: 204, statusText: 'No Content' });

    api.forgotPassword({ email: 'a@example.com' } as never).subscribe();
    const stale = httpMock.expectOne(r => r.url.endsWith('/security/csrf-token'));

    // Meanwhile the session changes (another tab's sign-in reached this one): the epoch moves.
    storage.clear();
    csrf.clear();
    csrf.fetchToken().subscribe();
    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).flush({ csrfToken: 'token-of-the-new-session' });

    stale.flush({ csrfToken: 'token-of-the-old-session' });

    expect(csrf.getToken()).toBe('token-of-the-new-session');
    // The waiting request goes out with what the NEW session holds, never with the stale answer.
    const req = httpMock.expectOne(url('/auth/forgot-password'));
    expect(req.request.headers.get('X-XSRF-TOKEN')).toBe('token-of-the-new-session');
    req.flush({});
  });
});
