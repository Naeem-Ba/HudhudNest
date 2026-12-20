import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AuthService } from './auth.service';
import { ensureSession } from './ensure-session';
import { SESSION_HINT_KEY, readSessionHint } from './session-hint';
import { TokenStorageService } from '../services/token-storage.service';

/**
 * ensureSession is what AuthGuard/AdminGuard/ProviderGuard call. These tests run it against the REAL AuthService,
 * token storage, CSRF service and refresh logic (only the network is faked), because the old guard spec replaced
 * AuthService with a spy and so never exercised the expiry behaviour that signed people out.
 */
function makeJwt(payload: Record<string, unknown>): string {
  return `${btoa('{"alg":"HS256"}')}.${btoa(JSON.stringify(payload))}.sig`;
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

const fakeRouter = {
  url: '/home',
  navigateByUrl: () => Promise.resolve(true),
  routerState: { snapshot: { root: { routeConfig: null, firstChild: null } } }
} as unknown as Router;

describe('ensureSession', () => {
  let http: HttpTestingController;
  let tokens: TokenStorageService;
  let auth: AuthService;

  beforeEach(() => {
    localStorage.removeItem(SESSION_HINT_KEY);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: fakeRouter }
      ]
    });
    http = TestBed.inject(HttpTestingController);
    tokens = TestBed.inject(TokenStorageService);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => localStorage.removeItem(SESSION_HINT_KEY));

  const run = () => TestBed.runInInjectionContext(() => ensureSession());

  /** Answers the CSRF fetch, then returns the pending refresh request. */
  function pendingRefresh() {
    for (const csrf of http.match(r => r.url.includes('csrf-token'))) {
      csrf.flush({ csrfToken: 'csrf-1' });
    }
    return http.expectOne(r => r.url.endsWith('/auth/refresh'));
  }

  const storeExpiredToken = () =>
    tokens.setAccessToken(makeJwt({ sub: 'u1', email: 'a@b.c', exp: nowSeconds() - 60 }));

  it('a usable token passes without any request', async () => {
    tokens.storeTokens({ accessToken: makeJwt({ sub: 'u1', exp: nowSeconds() + 1800 }), expiresIn: 1800 });

    expect(await firstValueFrom(run())).toBeTrue();
    http.expectNone(r => r.url.endsWith('/auth/refresh'));
  });

  it('an expired token is renewed from the refresh cookie instead of sending the person to log in', async () => {
    localStorage.setItem(SESSION_HINT_KEY, 'yes');
    storeExpiredToken();

    const result = firstValueFrom(run());
    pendingRefresh().flush({ accessToken: makeJwt({ sub: 'u1', email: 'a@b.c', exp: nowSeconds() + 1800 }), expiresIn: 1800 });

    expect(await result).toBeTrue();
    expect(auth.getCurrentUserId()).toBe('u1');
    expect(auth.hasFreshAccessToken()).toBeTrue();
  });

  it('the server saying the session is dead ends it: guard answers no and the hint becomes "no"', async () => {
    localStorage.setItem(SESSION_HINT_KEY, 'yes');
    storeExpiredToken();

    const result = firstValueFrom(run());
    pendingRefresh().flush({ errorCode: 'REFRESH_TOKEN_EXPIRED' }, { status: 401, statusText: 'Unauthorized' });

    expect(await result).toBeFalse();
    expect(tokens.getAccessToken()).toBeNull();
    expect(readSessionHint()).toBe('no');
  });

  it('a dropped connection does not sign anyone out: the expired token stays and the page opens', async () => {
    localStorage.setItem(SESSION_HINT_KEY, 'yes');
    storeExpiredToken();

    const result = firstValueFrom(run());
    pendingRefresh().error(new ProgressEvent('error'), { status: 0 });

    expect(await result).toBeTrue();
    expect(tokens.getAccessToken()).not.toBeNull();
    expect(readSessionHint()).toBe('yes');
  });

  for (const status of [503, 429]) {
    it(`a ${status} answer is not a verdict on the session`, async () => {
      localStorage.setItem(SESSION_HINT_KEY, 'yes');
      storeExpiredToken();

      const result = firstValueFrom(run());
      pendingRefresh().flush({}, { status, statusText: 'x' });

      expect(await result).toBeTrue();
      expect(readSessionHint()).toBe('yes');
    });
  }

  it('cold start with no token and no connection: the guard declines but records nothing, so recovery can restore later', async () => {
    localStorage.setItem(SESSION_HINT_KEY, 'yes');

    const result = firstValueFrom(run());
    pendingRefresh().error(new ProgressEvent('error'), { status: 0 });

    expect(await result).toBeFalse();
    expect(readSessionHint()).toBe('yes');
  });

  describe('a check that belongs to a session which has ended', () => {
    const signInAs = (sub: string) => {
      auth.login({ accessToken: makeJwt({ sub, email: `${sub}@b.c`, exp: nowSeconds() + 1800 }), expiresIn: 1800 });
      for (const profile of http.match(r => r.url.endsWith('/users/me'))) profile.flush({});
    };

    for (const [name, answer] of [
      ['401 with a session code', (r: ReturnType<typeof pendingRefresh>) => r.flush({ errorCode: 'REFRESH_TOKEN_REVOKED' }, { status: 401, statusText: 'x' })],
      ['401 of a guest cookie', (r: ReturnType<typeof pendingRefresh>) => r.flush({}, { status: 401, statusText: 'x' })],
      ['a dropped connection', (r: ReturnType<typeof pendingRefresh>) => r.error(new ProgressEvent('error'), { status: 0 })]
    ] as const) {
      it(`${name} arriving after somebody else signed in writes no hint and answers for the NEW session`, async () => {
        localStorage.setItem(SESSION_HINT_KEY, 'yes');
        storeExpiredToken();
        const result = firstValueFrom(run());
        const refresh = pendingRefresh();

        auth.logoutLocal();
        signInAs('user-b');
        const tokenOfB = tokens.getAccessToken();
        answer(refresh);

        expect(await result).withContext('the guard answers for the signed-in person').toBeTrue();
        expect(readSessionHint()).toBe('yes');
        expect(tokens.getAccessToken()).toBe(tokenOfB);
        expect(auth.getCurrentUserId()).toBe('user-b');
      });
    }

    it('a refresh answer arriving after sign-out (nobody signed in) leaves the person signed out and the hint "no"', async () => {
      localStorage.setItem(SESSION_HINT_KEY, 'yes');
      storeExpiredToken();
      const result = firstValueFrom(run());
      const refresh = pendingRefresh();

      auth.logoutLocal();
      refresh.flush({ accessToken: makeJwt({ sub: 'u1', exp: nowSeconds() + 1800 }), expiresIn: 1800 });

      expect(await result).toBeFalse();
      expect(tokens.getAccessToken()).toBeNull();
      expect(readSessionHint()).toBe('no');
    });
  });

  it('a visitor with no token and no earlier session is not sent to the server', async () => {
    expect(await firstValueFrom(run())).toBeFalse();
    http.expectNone(r => r.url.endsWith('/auth/refresh'));

    localStorage.setItem(SESSION_HINT_KEY, 'no');
    expect(await firstValueFrom(run())).toBeFalse();
    http.expectNone(r => r.url.endsWith('/auth/refresh'));
  });

  it('two guards at once share ONE refresh request', async () => {
    localStorage.setItem(SESSION_HINT_KEY, 'yes');
    storeExpiredToken();

    const first = firstValueFrom(run());
    const second = firstValueFrom(run());
    pendingRefresh().flush({ accessToken: makeJwt({ sub: 'u1', exp: nowSeconds() + 1800 }), expiresIn: 1800 });

    expect(await first).toBeTrue();
    expect(await second).toBeTrue();
    http.expectNone(r => r.url.endsWith('/auth/refresh'));
  });

  it('a phone clock hours ahead of the server does not make a fresh token look expired', async () => {
    // The server stamps exp on ITS clock (here one hour behind the device); the lifetime it reports is what counts.
    tokens.storeTokens({ accessToken: makeJwt({ sub: 'u1', exp: nowSeconds() - 3600 + 1800 }), expiresIn: 1800 });

    expect(auth.hasFreshAccessToken()).toBeTrue();
    expect(await firstValueFrom(run())).toBeTrue();
    http.expectNone(r => r.url.endsWith('/auth/refresh'));
  });

  it('without a reported lifetime the token\'s own exp claim decides', () => {
    tokens.setAccessToken(makeJwt({ sub: 'u1', exp: nowSeconds() + 1800 }));
    expect(auth.hasFreshAccessToken()).toBeTrue();

    storeExpiredToken();
    expect(auth.hasFreshAccessToken()).toBeFalse();
  });

  it('a token about to expire (inside the 30 s margin) is renewed before it fails', () => {
    tokens.storeTokens({ accessToken: makeJwt({ sub: 'u1', exp: nowSeconds() + 10 }), expiresIn: 10 });

    expect(auth.hasFreshAccessToken()).toBeFalse();
  });

  it('a definitive refresh failure with a session error code announces that the session ended', async () => {
    localStorage.setItem(SESSION_HINT_KEY, 'yes');
    storeExpiredToken();
    let ended = 0;
    auth.sessionEnded$.subscribe(() => ended++);

    const result = firstValueFrom(run());
    pendingRefresh().flush({ errorCode: 'REFRESH_TOKEN_SUPERSEDED' }, { status: 401, statusText: 'Unauthorized' });
    await result;

    expect(ended).toBe(1);
  });

  it('a network failure does not announce a session end', async () => {
    localStorage.setItem(SESSION_HINT_KEY, 'yes');
    storeExpiredToken();
    let ended = 0;
    auth.sessionEnded$.subscribe(() => ended++);

    const result = firstValueFrom(run());
    pendingRefresh().error(new ProgressEvent('error'), { status: 0 });
    await result;

    expect(ended).toBe(0);
  });
});
