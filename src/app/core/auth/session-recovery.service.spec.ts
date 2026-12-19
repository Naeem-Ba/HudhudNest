// SessionRecoveryService.recover(): an attempt that belongs to a session which has ended must change nothing when it
// answers, whichever way it answers. Real AuthService, token storage and CSRF service; only the network is faked.
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { CsrfTokenService } from '../services/csrf-token.service';
import { TokenStorageService } from '../services/token-storage.service';
import { AuthService } from './auth.service';
import { SESSION_HINT_KEY, readSessionHint } from './session-hint';
import { SessionRecoveryService } from './session-recovery.service';

const jwt = (sub: string) =>
  `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 }))}.sig`;

describe('SessionRecoveryService.recover', () => {
  let http: HttpTestingController;
  let tokens: TokenStorageService;
  let auth: AuthService;
  let csrf: CsrfTokenService;
  let recovery: SessionRecoveryService;

  const REFRESH = `${environment.apiUrl}/auth/refresh`;
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  beforeEach(() => {
    localStorage.setItem(SESSION_HINT_KEY, 'yes');
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    tokens = TestBed.inject(TokenStorageService);
    auth = TestBed.inject(AuthService);
    csrf = TestBed.inject(CsrfTokenService);
    recovery = TestBed.inject(SessionRecoveryService);
    (csrf as unknown as { token: string | null }).token = 'csrf';
  });

  afterEach(() => {
    http.verify();
    localStorage.removeItem(SESSION_HINT_KEY);
  });

  /** Starts a recovery and returns its pending refresh request. */
  async function startRecovery() {
    const result = recovery.recover();
    await flush();
    return { result, refresh: http.expectOne(REFRESH) };
  }

  function signInAs(sub: string): string {
    const token = jwt(sub);
    auth.login({ accessToken: token, expiresIn: 1800 });
    for (const profile of http.match(r => r.url.endsWith('/users/me'))) profile.flush({});
    return token;
  }

  it('restores the session when the server confirms it', async () => {
    const { result, refresh } = await startRecovery();

    refresh.flush({ accessToken: jwt('u1'), expiresIn: 1800 });
    expect(await result).toBeTrue();
    http.match(r => r.url.endsWith('/users/me')).forEach(r => r.flush({}));

    expect(tokens.getAccessToken()).not.toBeNull();
    expect(readSessionHint()).toBe('yes');
  });

  it('a clear "no session" answer records "no" for the next visit', async () => {
    const { result, refresh } = await startRecovery();

    refresh.flush({ message: 'no' }, { status: 401, statusText: 'Unauthorized' });

    expect(await result).toBeFalse();
    expect(readSessionHint()).toBe('no');
  });

  it('a dropped connection changes nothing', async () => {
    const { result, refresh } = await startRecovery();

    refresh.error(new ProgressEvent('error'), { status: 0 });

    expect(await result).toBeFalse();
    expect(readSessionHint()).toBe('yes');
  });

  it('a success that arrives after the person signed out does not sign them back in', async () => {
    const { result, refresh } = await startRecovery();

    auth.logoutLocal();
    refresh.flush({ accessToken: jwt('u1'), expiresIn: 1800 });

    expect(await result).toBeFalse();
    expect(tokens.getAccessToken()).toBeNull();
    expect(readSessionHint()).toBe('no');
  });

  for (const [name, status] of [['401', 401], ['400', 400]] as const) {
    it(`a ${name} that arrives after somebody else signed in writes no hint and leaves their session alone`, async () => {
      const { result, refresh } = await startRecovery();

      auth.logoutLocal();
      const tokenOfB = signInAs('user-b');
      const cleared = spyOn(tokens, 'clear').and.callThrough();
      refresh.flush({ errorCode: 'REFRESH_TOKEN_REVOKED' }, { status, statusText: 'x' });

      expect(await result).toBeFalse();
      expect(readSessionHint()).toBe('yes');
      expect(tokens.getAccessToken()).toBe(tokenOfB);
      expect(cleared).not.toHaveBeenCalled();
    });
  }

  it('a success that arrives after somebody else signed in does not replace their session', async () => {
    const { result, refresh } = await startRecovery();

    auth.logoutLocal();
    const tokenOfB = signInAs('user-b');
    refresh.flush({ accessToken: jwt('late-a'), expiresIn: 1800 });

    expect(await result).toBeFalse();
    expect(tokens.getAccessToken()).toBe(tokenOfB);
  });

  it('does nothing when there is nothing to restore (signed out here, hint "no")', async () => {
    localStorage.setItem(SESSION_HINT_KEY, 'no');

    expect(await recovery.recover()).toBeFalse();
    http.expectNone(REFRESH);
  });
});
