// SessionRecoveryService.recover(): an attempt that belongs to a session which has ended must change nothing when it
// answers, whichever way it answers. Real AuthService, token storage and CSRF service; only the network is faked.
import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { App } from '@capacitor/app';
import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';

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

  for (const status of [403, 408, 429, 500, 502, 503, 504]) {
    it(`a ${status} is the server or the connection, not "no session": the hint stays "yes", nothing is cleared, the next trigger tries again and succeeds`, async () => {
      const cleared = spyOn(tokens, 'clear').and.callThrough();
      const first = await startRecovery();

      first.refresh.flush({ message: 'x' }, { status, statusText: 'x' });

      expect(await first.result).toBeFalse();
      expect(readSessionHint()).toBe('yes');
      expect(cleared).not.toHaveBeenCalled();
      expect(auth.currentUserSnapshot).toBeNull();

      const second = await startRecovery();
      second.refresh.flush({ accessToken: jwt('u1'), expiresIn: 1800 });
      expect(await second.result).toBeTrue();
      http.match(r => r.url.endsWith('/users/me')).forEach(r => r.flush({}));
      expect(tokens.getAccessToken()).not.toBeNull();
    });
  }

  it('a refresh that never answers is cancelled after 15 s (not left on the wire), writes no "no", and the next trigger starts a fresh one', fakeAsync(() => {
    let outcome: boolean | undefined;
    recovery.recover().then(value => (outcome = value));
    tick(0);
    const stuck = http.expectOne(REFRESH); // left unanswered
    expect(stuck.cancelled).withContext('still on the wire before the deadline').toBeFalse();

    tick(14_999);
    expect(outcome).withContext('not given up before the deadline').toBeUndefined();
    tick(1);
    flushMicrotasks();

    expect(outcome).toBeFalse();
    expect(stuck.cancelled).withContext('the request was cancelled, not abandoned').toBeTrue();
    expect(readSessionHint()).toBe('yes');
    expect(auth.currentUserSnapshot).toBeNull();

    // The service is not stuck "in flight": the next trigger asks again, and that answer is the one that counts.
    let second: boolean | undefined;
    recovery.recover().then(value => (second = value));
    tick(0);
    http.expectOne(REFRESH).flush({ accessToken: jwt('u1'), expiresIn: 1800 });
    flushMicrotasks();
    http.match(r => r.url.endsWith('/users/me')).forEach(r => r.flush({}));
    expect(second).toBeTrue();
    expect(tokens.getAccessToken()).not.toBeNull();
  }));

  it('a person who signs in on their own while a recovery is on the wire keeps their session when the old attempt is cancelled', fakeAsync(() => {
    recovery.recover();
    tick(0);
    http.expectOne(REFRESH);
    auth.logoutLocal();
    const tokenOfB = signInAs('user-b');

    tick(15_000);
    flushMicrotasks();

    expect(tokens.getAccessToken()).toBe(tokenOfB);
    expect(readSessionHint()).toBe('yes');
  }));

  it('two triggers at once make one request (online + visible + resume often arrive together)', async () => {
    const first = recovery.recover();
    const second = recovery.recover();
    await flush();

    const refresh = http.expectOne(REFRESH); // expectOne fails when there are two
    refresh.flush({ accessToken: jwt('u1'), expiresIn: 1800 });

    expect(await first).toBeTrue();
    expect(await second).toBeFalse();
    http.match(r => r.url.endsWith('/users/me')).forEach(r => r.flush({}));
  });

  it('does nothing while a person is signed in (a return from the background must not touch a live session)', async () => {
    signInAs('user-a');

    expect(await recovery.recover()).toBeFalse();
    http.expectNone(REFRESH);
  });

  it('a sign-out followed by a return from the background restores nothing (hint "no")', async () => {
    signInAs('user-a');
    auth.logoutLocal();

    expect(await recovery.recover()).toBeFalse();
    http.expectNone(REFRESH);
    expect(tokens.getAccessToken()).toBeNull();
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

// The triggers that call recover(): the connection coming back, the tab becoming visible, the native app resuming.
// The document is a stand-in so nothing is attached to the real page (listeners would outlive the test).
describe('SessionRecoveryService.start (what brings a lost session back)', () => {
  let http: HttpTestingController;
  let recovery: SessionRecoveryService;
  let win: EventTarget;
  let doc: EventTarget & { defaultView: EventTarget; visibilityState: string };

  const REFRESH = `${environment.apiUrl}/auth/refresh`;
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  beforeEach(() => {
    localStorage.setItem(SESSION_HINT_KEY, 'yes');
    win = new EventTarget();
    doc = Object.assign(new EventTarget(), { defaultView: win, visibilityState: 'visible' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: doc }]
    });
    http = TestBed.inject(HttpTestingController);
    (TestBed.inject(CsrfTokenService) as unknown as { token: string | null }).token = 'csrf';
    recovery = TestBed.inject(SessionRecoveryService);
  });

  afterEach(async () => {
    http.match(() => true).forEach(r => r.flush({ message: 'no' }, { status: 401, statusText: 'x' }));
    localStorage.removeItem(SESSION_HINT_KEY);
    // start() registers a resume listener on the shared Capacitor plugin and keeps no handle (a root service lives as
    // long as the app). A test must not leave it behind for the next one.
    await App.removeAllListeners();
  });

  it('the connection coming back asks the server once', async () => {
    recovery.start();

    win.dispatchEvent(new Event('online'));
    await flush();

    http.expectOne(REFRESH);
  });

  it('the page becoming visible asks the server; becoming hidden does not', async () => {
    recovery.start();

    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    await flush();
    http.expectNone(REFRESH);

    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    await flush();
    http.expectOne(REFRESH);
  });

  // Capacitor's App plugin cannot be replaced from a test (it is a proxy). Its web implementation raises the same
  // 'resume' event the native shell raises, from the REAL document's visibilitychange, which the stand-in document
  // above never receives: a request here can only come from the resume listener.
  it('the app returning to the foreground (the plugin\'s resume event) asks the server', async () => {
    // The plugin raises 'resume' only when the real document is not hidden; a headless browser run can start hidden.
    spyOnProperty(document, 'hidden', 'get').and.returnValue(false);
    recovery.start();
    // The web implementation of the plugin is loaded lazily: give it time to register the listener.
    await new Promise(resolve => setTimeout(resolve, 50));

    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise(resolve => setTimeout(resolve, 20));

    http.expectOne(REFRESH);
  });

  it('start() twice wires each trigger once', () => {
    const onWindow = spyOn(win, 'addEventListener').and.callThrough();
    const onDocument = spyOn(doc, 'addEventListener').and.callThrough();

    recovery.start();
    recovery.start();

    expect(onWindow.calls.allArgs().filter(([type]) => type === 'online').length).toBe(1);
    expect(onDocument.calls.allArgs().filter(([type]) => type === 'visibilitychange').length).toBe(1);
  });

  it('no trigger asks the server once the person has signed out (hint "no")', async () => {
    localStorage.setItem(SESSION_HINT_KEY, 'no');
    recovery.start();

    win.dispatchEvent(new Event('online'));
    doc.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();

    http.expectNone(REFRESH);
  });
});
