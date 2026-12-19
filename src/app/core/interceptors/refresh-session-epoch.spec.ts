// A refresh that belongs to a session which has ended (sign-out, then maybe another account signing in) must leave NO
// trace on the current session, whichever way it ends: not a token, not a CSRF reset, not the session hint, not a
// "session ended" notice (which stops push), not a redirect, not an expiry message. These specs run the real
// interceptor, token storage, CSRF service and AuthService; only the network is faked. Every case watches the side
// effects themselves, not just the final token, so a wrongly cleared CSRF token or a wrong hint fails the test too.
import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { environment } from '../../../environments/environment';
import { AuthGuard } from '../guards/auth-guard';
import { AuthService } from '../auth/auth.service';
import { SESSION_HINT_KEY, readSessionHint } from '../auth/session-hint';
import { CsrfTokenService } from '../services/csrf-token.service';
import { TokenStorageService } from '../services/token-storage.service';
import { RefreshAuthInterceptor } from './refresh-auth.interceptor';

const jwt = (sub: string) =>
  `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 }))}.sig`;

describe('RefreshAuthInterceptor: session epoch and the shared refresh', () => {
  const USER_A = jwt('user-a');
  const USER_B = jwt('user-b');
  const REFRESH_URL = `${environment.apiUrl}/auth/refresh`;
  const LISTINGS_URL = `${environment.apiUrl}/listings/mine`;

  let http: HttpClient;
  let httpMock: HttpTestingController;
  let tokens: TokenStorageService;
  let csrf: CsrfTokenService;
  let auth: AuthService;
  let router: { url: string; navigateByUrl: jasmine.Spy; routerState: unknown };
  let sideEffects: {
    tokenClear: jasmine.Spy;
    csrfClear: jasmine.Spy;
    ended: jasmine.Spy;
    expired: jasmine.Spy;
  };

  function routerOn(protectedRoute: boolean) {
    return {
      url: protectedRoute ? '/profile' : '/home',
      navigateByUrl: jasmine.createSpy('navigateByUrl').and.resolveTo(true),
      routerState: {
        snapshot: { root: { routeConfig: protectedRoute ? { canActivate: [AuthGuard] } : null, firstChild: null } }
      }
    };
  }

  beforeEach(() => {
    localStorage.removeItem(SESSION_HINT_KEY);
    router = routerOn(true);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([RefreshAuthInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: router }
      ]
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    tokens = TestBed.inject(TokenStorageService);
    csrf = TestBed.inject(CsrfTokenService);
    auth = TestBed.inject(AuthService);
    (csrf as unknown as { token: string | null }).token = 'csrf-a';
    signIn(USER_A);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.removeItem(SESSION_HINT_KEY);
  });

  /** A real sign-in: stores the token and lets AuthService load the profile, whose request is answered at once. */
  function signIn(accessToken: string): void {
    auth.login({ accessToken, expiresIn: 1800 });
    for (const profile of httpMock.match(request => request.url.endsWith('/users/me'))) {
      profile.flush({});
    }
  }

  /** Called once the world is as the test wants it, right before the late answer arrives. */
  function watchSideEffects(): void {
    sideEffects = {
      tokenClear: spyOn(tokens, 'clear').and.callThrough(),
      csrfClear: spyOn(csrf, 'clear').and.callThrough(),
      ended: spyOn(auth, 'notifySessionEnded').and.callThrough(),
      expired: spyOn(auth, 'notifySessionExpired').and.callThrough()
    };
  }

  /** A request of user A answers 401, which starts a refresh. Returns that refresh. */
  function startRefreshOfUserA(): { refresh: TestRequest; failed: () => unknown } {
    let failure: unknown = null;
    http.get(LISTINGS_URL).subscribe({ next: () => undefined, error: error => (failure = error) });
    httpMock.expectOne(LISTINGS_URL).flush({ message: 'unauthorized' }, { status: 401, statusText: 'Unauthorized' });
    return { refresh: httpMock.expectOne(REFRESH_URL), failed: () => failure };
  }

  /** User A signs out while the refresh is on the wire, then user B signs in. */
  function switchToUserB(): void {
    auth.logoutLocal();
    signIn(USER_B);
    (csrf as unknown as { token: string | null }).token = 'csrf-b';
  }

  function expectUserBUntouched(): void {
    expect(tokens.getAccessToken()).withContext('access token of user B').toBe(USER_B);
    expect(csrf.getToken()).withContext('CSRF token of user B').toBe('csrf-b');
    expect(readSessionHint()).withContext('session hint').toBe('yes');
    expect(sideEffects.tokenClear).withContext('token storage cleared').not.toHaveBeenCalled();
    expect(sideEffects.csrfClear).withContext('CSRF cleared').not.toHaveBeenCalled();
    expect(sideEffects.ended).withContext('"session ended" (stops push)').not.toHaveBeenCalled();
    expect(sideEffects.expired).withContext('"session expired" message').not.toHaveBeenCalled();
    expect(router.navigateByUrl).withContext('redirect to login').not.toHaveBeenCalled();
  }

  describe('a refresh of user A that ends AFTER user B signed in', () => {
    const failures: Array<[string, (request: TestRequest) => void]> = [
      ['401 with the session error code', r => r.flush({ errorCode: 'REFRESH_TOKEN_REVOKED' }, { status: 401, statusText: 'Unauthorized' })],
      ['401 without a code (a guest cookie)', r => r.flush({ message: 'no' }, { status: 401, statusText: 'Unauthorized' })],
      ['400', r => r.flush({ message: 'bad' }, { status: 400, statusText: 'Bad Request' })],
      ['403', r => r.flush({ message: 'forbidden' }, { status: 403, statusText: 'Forbidden' })],
      ['network error (status 0)', r => r.error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' })],
      ['timeout (504)', r => r.flush({ message: 'timeout' }, { status: 504, statusText: 'Gateway Timeout' })]
    ];

    for (const [name, answer] of failures) {
      it(`fails with ${name}: nothing of user B is touched`, () => {
        const { refresh } = startRefreshOfUserA();
        switchToUserB();
        watchSideEffects();

        answer(refresh);

        expectUserBUntouched();
      });
    }

    it('succeeds: the old token is dropped, user B keeps hers, and the old request is not replayed', () => {
      const { refresh, failed } = startRefreshOfUserA();
      switchToUserB();
      watchSideEffects();

      refresh.flush({ accessToken: jwt('late-a'), expiresIn: 900 });

      expectUserBUntouched();
      httpMock.expectNone(LISTINGS_URL);
      expect(failed()).withContext('the old request ends with its own 401').toEqual(jasmine.any(HttpErrorResponse));
      expect((failed() as HttpErrorResponse).status).toBe(401);
    });

    it('a guest refresh that started after sign-out and fails after user B signed in cannot touch user B either', () => {
      auth.logoutLocal();
      (csrf as unknown as { token: string | null }).token = 'csrf-guest';
      const { refresh } = startRefreshOfUserA(); // a request without a session still asks the server once
      signIn(USER_B);
      (csrf as unknown as { token: string | null }).token = 'csrf-b';
      watchSideEffects();

      refresh.flush({ message: 'no session' }, { status: 401, statusText: 'Unauthorized' });

      expectUserBUntouched();
    });
  });

  describe('one refresh per session', () => {
    it('two requests of the same session share one refresh', () => {
      http.get(LISTINGS_URL).subscribe({ error: () => undefined });
      http.get(`${environment.apiUrl}/favorites`).subscribe({ error: () => undefined });
      httpMock.expectOne(LISTINGS_URL).flush({}, { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne(`${environment.apiUrl}/favorites`).flush({}, { status: 401, statusText: 'Unauthorized' });

      const refreshes = httpMock.match(REFRESH_URL);
      expect(refreshes.length).toBe(1);
      refreshes[0].flush({ accessToken: jwt('renewed'), expiresIn: 900 });
      httpMock.expectOne(LISTINGS_URL).flush({});
      httpMock.expectOne(`${environment.apiUrl}/favorites`).flush({});
    });

    it('a request of user B does not join the refresh that belongs to user A', () => {
      const { refresh: oldRefresh } = startRefreshOfUserA();
      switchToUserB();

      http.get(`${environment.apiUrl}/favorites`).subscribe({ error: () => undefined });
      httpMock.expectOne(`${environment.apiUrl}/favorites`).flush({}, { status: 401, statusText: 'Unauthorized' });

      const open = httpMock.match(REFRESH_URL);
      expect(open.length).withContext('a refresh of its own for user B').toBe(1);
      expect(open[0]).not.toBe(oldRefresh);

      // Finish both: A's is dropped, B's renews B and replays B's request.
      watchSideEffects();
      oldRefresh.flush({ accessToken: jwt('late-a'), expiresIn: 900 });
      const renewedB = jwt('renewed-b');
      open[0].flush({ accessToken: renewedB, expiresIn: 900 });

      expect(tokens.getAccessToken()).toBe(renewedB);
      httpMock.expectOne(`${environment.apiUrl}/favorites`).flush({});
      expect(sideEffects.ended).not.toHaveBeenCalled();
      expect(router.navigateByUrl).not.toHaveBeenCalled();
    });

    it('when the old refresh ends first it does not forget the newer one: later requests of user B still share it', () => {
      const { refresh: oldRefresh } = startRefreshOfUserA();
      switchToUserB();
      http.get(`${environment.apiUrl}/favorites`).subscribe({ error: () => undefined });
      httpMock.expectOne(`${environment.apiUrl}/favorites`).flush({}, { status: 401, statusText: 'Unauthorized' });
      const newRefresh = httpMock.expectOne(REFRESH_URL, 'the refresh of user B');
      expect(newRefresh).not.toBe(oldRefresh);

      oldRefresh.flush({ message: 'revoked' }, { status: 401, statusText: 'Unauthorized' });

      http.get(`${environment.apiUrl}/messages`).subscribe({ error: () => undefined });
      httpMock.expectOne(`${environment.apiUrl}/messages`).flush({}, { status: 401, statusText: 'Unauthorized' });
      httpMock.expectNone(REFRESH_URL); // joined the one already running, no third refresh

      newRefresh.flush({ accessToken: jwt('renewed-b'), expiresIn: 900 });
      httpMock.expectOne(`${environment.apiUrl}/favorites`).flush({});
      httpMock.expectOne(`${environment.apiUrl}/messages`).flush({});
    });

    it('the "renewing" state of the new refresh is not switched off by the old one finishing', () => {
      const { refresh: oldRefresh } = startRefreshOfUserA();
      switchToUserB();
      http.get(`${environment.apiUrl}/favorites`).subscribe({ error: () => undefined });
      httpMock.expectOne(`${environment.apiUrl}/favorites`).flush({}, { status: 401, statusText: 'Unauthorized' });
      const newRefresh = httpMock.expectOne(REFRESH_URL);
      const status: string[] = [];
      const subscription = auth.authStatus$.subscribe(value => status.push(value));

      oldRefresh.flush({ message: 'revoked' }, { status: 401, statusText: 'Unauthorized' });
      expect(status[status.length - 1]).withContext('still renewing user B').toBe('sessionRefreshing');

      newRefresh.flush({ accessToken: jwt('renewed-b'), expiresIn: 900 });
      httpMock.expectOne(`${environment.apiUrl}/favorites`).flush({});
      expect(status[status.length - 1]).toBe('authenticated');
      subscription.unsubscribe();
    });
  });

  describe('the refresh of the CURRENT session still works', () => {
    it('401 with a session error code ends the session properly and sends the person to login', () => {
      const { refresh } = startRefreshOfUserA();
      watchSideEffects();

      refresh.flush({ errorCode: 'REFRESH_TOKEN_REVOKED' }, { status: 401, statusText: 'Unauthorized' });

      expect(tokens.getAccessToken()).toBeNull();
      expect(sideEffects.csrfClear).toHaveBeenCalled();
      expect(sideEffects.ended).toHaveBeenCalledTimes(1);
      expect(sideEffects.expired).toHaveBeenCalledWith('revoked');
      expect(router.navigateByUrl).toHaveBeenCalledWith('/auth/login');
    });

    it('a dropped connection keeps the session', () => {
      const { refresh } = startRefreshOfUserA();
      watchSideEffects();

      refresh.error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });

      expect(tokens.getAccessToken()).toBe(USER_A);
      expect(sideEffects.tokenClear).not.toHaveBeenCalled();
      expect(sideEffects.ended).not.toHaveBeenCalled();
    });

    it('success keeps the session and replays the request with the new token', () => {
      startRefreshOfUserA().refresh.flush({ accessToken: jwt('renewed-a'), expiresIn: 900 });

      const replay = httpMock.expectOne(LISTINGS_URL);
      expect(replay.request.headers.get('Authorization')).toContain('Bearer ');
      replay.flush({});
      expect(readSessionHint()).toBe('yes');
    });
  });

  describe('what happens to the requests that met the 401', () => {
    it('four requests of one session (three reads and a write) that fail together share ONE refresh, and each is sent again exactly once', () => {
      const outcomes: string[] = [];
      const urls = [`${environment.apiUrl}/a`, `${environment.apiUrl}/b`, `${environment.apiUrl}/c`];
      for (const url of urls) http.get(url).subscribe({ next: () => outcomes.push(`ok ${url}`), error: () => outcomes.push(`failed ${url}`) });
      http.post(`${environment.apiUrl}/messages`, { text: 'hi' }).subscribe({ next: () => outcomes.push('ok POST'), error: () => outcomes.push('failed POST') });
      for (const url of urls) httpMock.expectOne(url).flush({}, { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne(`${environment.apiUrl}/messages`).flush({}, { status: 401, statusText: 'Unauthorized' });

      httpMock.expectOne(REFRESH_URL).flush({ accessToken: jwt('renewed-a'), expiresIn: 900 }); // expectOne fails when there are two

      for (const url of urls) httpMock.expectOne(url).flush({});
      // A 401 is an answer given BEFORE the request was carried out, so sending the write again once cannot do it twice.
      const write = httpMock.expectOne(`${environment.apiUrl}/messages`);
      expect(write.request.body).toEqual({ text: 'hi' });
      write.flush({});
      expect(outcomes.length).toBe(4);
      expect(outcomes.every(o => o.startsWith('ok'))).toBeTrue();
    });

    it('a request that is refused AGAIN after the refresh reports that refusal and starts no second refresh', () => {
      let failure: unknown = null;
      http.get(LISTINGS_URL).subscribe({ next: () => undefined, error: error => (failure = error) });
      httpMock.expectOne(LISTINGS_URL).flush({}, { status: 401, statusText: 'Unauthorized' });
      httpMock.expectOne(REFRESH_URL).flush({ accessToken: jwt('renewed-a'), expiresIn: 900 });

      httpMock.expectOne(LISTINGS_URL).flush({}, { status: 401, statusText: 'Unauthorized' });

      expect((failure as { status?: number } | null)?.status).toBe(401);
      httpMock.expectNone(REFRESH_URL);
    });

    it('the sign-out request itself is never sent again after a refresh (a second sign-out could end the NEW session)', () => {
      http.post(`${environment.apiUrl}/auth/logout`, {}).subscribe({ next: () => undefined, error: () => undefined });
      httpMock.expectOne(`${environment.apiUrl}/auth/logout`).flush({}, { status: 401, statusText: 'Unauthorized' });

      httpMock.expectNone(REFRESH_URL);
      httpMock.expectNone(`${environment.apiUrl}/auth/logout`);
    });
  });
});
