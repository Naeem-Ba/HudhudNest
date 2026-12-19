import { HttpContext } from '@angular/common/http';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';

import { BackendApiService } from '../api/backend-api.service';
import { AuthService } from '../auth/auth.service';
import { SESSION_HINT_KEY } from '../auth/session-hint';
import { TokenStorageService } from '../services/token-storage.service';
import { SKIP_ERROR_TOAST } from '../interceptors/api-error.interceptor';
import { PushNativeGateway } from './push-native.gateway';
import { PushRegistrationService } from './push-registration.service';

describe('PushRegistrationService', () => {
  let api: jasmine.SpyObj<BackendApiService>;
  let native: jasmine.SpyObj<PushNativeGateway>;
  let loggedIn: BehaviorSubject<boolean>;
  let sessionEnded: Subject<void>;
  let tapped: ((data: Record<string, string>) => void) | undefined;
  let refreshed: ((token: string) => void) | undefined;
  let router: jasmine.SpyObj<Router>;

  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  beforeEach(() => {
    localStorage.removeItem(SESSION_HINT_KEY);
    api = jasmine.createSpyObj<BackendApiService>('BackendApiService', ['post']);
    api.post.and.returnValue(of(void 0));
    native = jasmine.createSpyObj<PushNativeGateway>('PushNativeGateway', [
      'isNativePlatform', 'platform', 'checkPermission', 'requestPermission', 'ensureAndroidChannel', 'getToken',
      'deleteToken', 'onTokenRefresh', 'onNotificationTapped'
    ]);
    native.checkPermission.and.resolveTo('granted');
    native.ensureAndroidChannel.and.resolveTo();
    native.isNativePlatform.and.returnValue(true);
    native.platform.and.returnValue('android');
    native.requestPermission.and.resolveTo(true);
    native.getToken.and.resolveTo('fcm-token-1');
    native.deleteToken.and.resolveTo();
    native.onTokenRefresh.and.callFake(async cb => { refreshed = cb; });
    native.onNotificationTapped.and.callFake(async cb => { tapped = cb; });
    router = jasmine.createSpyObj<Router>('Router', ['navigateByUrl', 'navigate']);
    router.navigate.and.resolveTo(true);
    loggedIn = new BehaviorSubject<boolean>(false);
    sessionEnded = new Subject<void>();

    TestBed.configureTestingModule({
      providers: [
        { provide: BackendApiService, useValue: api },
        { provide: PushNativeGateway, useValue: native },
        { provide: AuthService, useValue: { isLoggedIn$: loggedIn.asObservable(), sessionEnded$: sessionEnded.asObservable() } },
        { provide: Router, useValue: router },
        { provide: TranslateService, useValue: { instant: (key: string) => key } }
      ]
    });
  });

  it('does nothing on the web', async () => {
    native.isNativePlatform.and.returnValue(false);
    const service = TestBed.inject(PushRegistrationService);

    service.start();
    loggedIn.next(true);
    await flush();

    expect(native.checkPermission).not.toHaveBeenCalled();
    expect(native.requestPermission).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('registers the FCM token with its platform once the user is signed in', async () => {
    TestBed.inject(PushRegistrationService).start();

    loggedIn.next(true);
    await flush();

    expect(api.post).toHaveBeenCalledWith(
      '/devices/push-token',
      { token: 'fcm-token-1', platform: 'android' },
      jasmine.objectContaining({ context: jasmine.any(HttpContext) })
    );
    // Push is a convenience: a failing registration never toasts "server error" on app open.
    const options = api.post.calls.mostRecent().args[2] as { context: HttpContext };
    expect(options.context.get(SKIP_ERROR_TOAST)).toBeTrue();
  });

  it('creates the Android channel before it asks Firebase for the token', async () => {
    const order: string[] = [];
    native.ensureAndroidChannel.and.callFake(async () => { order.push('channel'); });
    native.getToken.and.callFake(async () => { order.push('token'); return 'fcm-token-1'; });
    TestBed.inject(PushRegistrationService).start();

    loggedIn.next(true);
    await flush();

    expect(order).toEqual(['channel', 'token']);
  });

  it('still registers when creating the channel fails', async () => {
    native.ensureAndroidChannel.and.rejectWith(new Error('no channel'));
    TestBed.inject(PushRegistrationService).start();

    loggedIn.next(true);
    await flush();

    expect(api.post).toHaveBeenCalledWith('/devices/push-token', { token: 'fcm-token-1', platform: 'android' }, jasmine.anything());
  });

  it('never shows the system dialog at sign-in: not yet asked means the person is offered a button instead', async () => {
    native.checkPermission.and.resolveTo('prompt');
    const service = TestBed.inject(PushRegistrationService);
    service.start();

    loggedIn.next(true);
    await flush();

    expect(native.requestPermission).not.toHaveBeenCalled();
    expect(native.getToken).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(service.permission()).toBe('prompt');
  });

  it('enable() shows the system dialog and registers the device when the person agrees', async () => {
    native.checkPermission.and.resolveTo('prompt');
    const service = TestBed.inject(PushRegistrationService);
    service.start();
    loggedIn.next(true);
    await flush();

    const granted = await service.enable();

    expect(granted).toBeTrue();
    expect(native.requestPermission).toHaveBeenCalledTimes(1);
    expect(service.permission()).toBe('granted');
    expect(api.post).toHaveBeenCalledWith('/devices/push-token', { token: 'fcm-token-1', platform: 'android' }, jasmine.anything());
  });

  it('enable() registers nothing and remembers the refusal when the person says no', async () => {
    native.checkPermission.and.resolveTo('prompt');
    native.requestPermission.and.resolveTo(false);
    const service = TestBed.inject(PushRegistrationService);
    service.start();
    loggedIn.next(true);
    await flush();

    const granted = await service.enable();

    expect(granted).toBeFalse();
    expect(service.permission()).toBe('denied');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('enable() does nothing on the web', async () => {
    native.isNativePlatform.and.returnValue(false);
    const service = TestBed.inject(PushRegistrationService);

    expect(await service.enable()).toBeFalse();
    expect(native.requestPermission).not.toHaveBeenCalled();
    expect(service.permission()).toBe('unknown');
  });

  it('registers nothing when notifications are refused in the system settings', async () => {
    native.checkPermission.and.resolveTo('denied');
    TestBed.inject(PushRegistrationService).start();

    loggedIn.next(true);
    await flush();

    expect(native.getToken).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('re-sends a rotated token', async () => {
    TestBed.inject(PushRegistrationService).start();
    loggedIn.next(true);
    await flush();

    refreshed?.('fcm-token-2');
    await flush();

    expect(api.post).toHaveBeenCalledWith(
      '/devices/push-token',
      { token: 'fcm-token-2', platform: 'android' },
      jasmine.objectContaining({ context: jasmine.any(HttpContext) })
    );
  });

  it('opens the notifications page when a push without a target is tapped', async () => {
    TestBed.inject(PushRegistrationService).start();
    loggedIn.next(true);
    await flush();

    tapped?.({});

    expect(router.navigate).toHaveBeenCalledWith(['/notifications']);
  });

  it('opens the screen the push is about when the server sent a target', async () => {
    TestBed.inject(PushRegistrationService).start();
    loggedIn.next(true);
    await flush();
    const propertyId = '3f2b8c1e-9d4a-4c55-8f0a-1b2c3d4e5f60';

    tapped?.({ type: 'NewMessage', targetKind: 'messages', propertyId, relatedEntityId: '11111111-2222-4333-8444-555555555555' });

    expect(router.navigate).toHaveBeenCalledWith(['/messages', propertyId]);
  });

  it('never builds a route from an id that is not a GUID', async () => {
    TestBed.inject(PushRegistrationService).start();
    loggedIn.next(true);
    await flush();

    tapped?.({ type: 'NewMessage', targetKind: 'messages', propertyId: '../admin/users' });

    expect(router.navigate).toHaveBeenCalledWith(['/messages']);
  });

  it('hands the registered token to the sign-out request, read synchronously', async () => {
    const service = TestBed.inject(PushRegistrationService);
    service.start();
    loggedIn.next(true);
    await flush();

    expect(service.registeredToken()).toBe('fcm-token-1');
    // The unbind rides on POST /auth/logout: no separate call.
    expect(api.post).not.toHaveBeenCalledWith('/devices/push-token/revoke', jasmine.anything(), jasmine.anything());
  });

  it('has no token to give when nothing was registered, and never asks Firebase while signing out', () => {
    const service = TestBed.inject(PushRegistrationService);

    expect(service.registeredToken()).toBeNull();
    expect(native.getToken).not.toHaveBeenCalled();
    expect(native.requestPermission).not.toHaveBeenCalled();
    expect(native.checkPermission).not.toHaveBeenCalled();
  });

  it('deletes the device\'s FCM token whenever a session ends, even with no connection', async () => {
    const service = TestBed.inject(PushRegistrationService);
    service.start();
    loggedIn.next(true);
    await flush();
    api.post.calls.reset();

    sessionEnded.next();
    await flush();

    expect(native.deleteToken).toHaveBeenCalledTimes(1);
    expect(api.post).not.toHaveBeenCalled();
    // The next sign-in must register a fresh token instead of resending the deleted one.
    expect(service.registeredToken()).toBeNull();
  });

  it('does not bind a device to a session that ended while its token was being fetched', async () => {
    let release: (token: string) => void = () => undefined;
    native.getToken.and.returnValue(new Promise<string>(resolve => { release = resolve; }));
    const service = TestBed.inject(PushRegistrationService);
    service.start();
    loggedIn.next(true);
    await flush();

    sessionEnded.next();
    loggedIn.next(false);
    release('late-token');
    await flush();

    expect(api.post).not.toHaveBeenCalledWith('/devices/push-token', jasmine.anything(), jasmine.anything());
    expect(service.registeredToken()).toBeNull();
  });

  it('survives a plugin failure when the session ends', async () => {
    native.deleteToken.and.rejectWith(new Error('plugin unavailable'));
    TestBed.inject(PushRegistrationService).start();

    sessionEnded.next();
    await flush();

    expect(native.deleteToken).toHaveBeenCalled();
  });

  // ───────────── Local clean-up at launch (R-03) ─────────────

  describe('launch while signed out on purpose (session hint "no")', () => {
    beforeEach(() => localStorage.setItem(SESSION_HINT_KEY, 'no'));
    afterEach(() => localStorage.removeItem(SESSION_HINT_KEY));

    it('drops the device\'s FCM token locally and does nothing else: no prompt, no new token, no request, no listeners', async () => {
      TestBed.inject(PushRegistrationService).start();
      await flush();

      expect(native.deleteToken).toHaveBeenCalledTimes(1);
      expect(native.requestPermission).not.toHaveBeenCalled();
      expect(native.checkPermission).not.toHaveBeenCalled();
      expect(native.getToken).not.toHaveBeenCalled();
      expect(native.ensureAndroidChannel).not.toHaveBeenCalled();
      expect(native.onTokenRefresh).not.toHaveBeenCalled();
      expect(api.post).not.toHaveBeenCalled();
    });

    it('needs no registered token to do it (the in-memory token is empty in the first seconds of a launch)', async () => {
      const service = TestBed.inject(PushRegistrationService);

      service.start();
      await flush();

      expect(service.registeredToken()).toBeNull();
      expect(native.deleteToken).toHaveBeenCalledTimes(1);
    });

    it('a failing deletion is swallowed and the next launch tries again (idempotent)', async () => {
      native.deleteToken.and.rejectWith(new Error('offline'));
      TestBed.inject(PushRegistrationService).start();
      await flush();
      expect(native.deleteToken).toHaveBeenCalledTimes(1);

      native.deleteToken.and.resolveTo();
      TestBed.runInInjectionContext(() => new PushRegistrationService()).start();
      await flush();

      expect(native.deleteToken).toHaveBeenCalledTimes(2);
      expect(api.post).not.toHaveBeenCalled();
    });

    it('repeated launches repeat the same harmless deletion', async () => {
      for (let launch = 0; launch < 3; launch++) {
        TestBed.runInInjectionContext(() => new PushRegistrationService()).start();
      }
      await flush();

      expect(native.deleteToken).toHaveBeenCalledTimes(3);
      expect(native.getToken).not.toHaveBeenCalled();
      expect(api.post).not.toHaveBeenCalled();
    });

    it('does nothing on the web', async () => {
      native.isNativePlatform.and.returnValue(false);

      TestBed.inject(PushRegistrationService).start();
      await flush();

      expect(native.deleteToken).not.toHaveBeenCalled();
    });

    it('somebody signing in before the clean-up gets its turn keeps their token: the clean-up stands down', async () => {
      TestBed.inject(PushRegistrationService).start();
      TestBed.inject(TokenStorageService).storeTokens({ accessToken: 'b', expiresIn: 1800 });
      loggedIn.next(true);
      await flush();

      expect(native.deleteToken).not.toHaveBeenCalled();
      expect(api.post).toHaveBeenCalledWith('/devices/push-token', { token: 'fcm-token-1', platform: 'android' }, jasmine.anything());
    });

    it('a sign-in during a slow deletion waits for it, then registers a token minted after the deletion', async () => {
      let finishDeletion: () => void = () => undefined;
      native.deleteToken.and.returnValue(new Promise<void>(resolve => { finishDeletion = resolve; }));
      TestBed.inject(PushRegistrationService).start();
      await flush();

      TestBed.inject(TokenStorageService).storeTokens({ accessToken: 'b', expiresIn: 1800 });
      loggedIn.next(true);
      await flush();
      expect(native.getToken).not.toHaveBeenCalled();

      finishDeletion();
      await flush();

      expect(native.getToken).toHaveBeenCalledTimes(1);
      expect(api.post).toHaveBeenCalledTimes(1);
    });

    it('a deletion that never answers cannot hold the next registration back for ever', fakeAsync(() => {
      native.deleteToken.and.returnValue(new Promise<void>(() => undefined));
      TestBed.inject(PushRegistrationService).start();
      tick();

      TestBed.inject(TokenStorageService).storeTokens({ accessToken: 'b', expiresIn: 1800 });
      loggedIn.next(true);
      tick(4_999);
      expect(native.getToken).not.toHaveBeenCalled();
      tick(1);
      tick();

      expect(native.getToken).toHaveBeenCalledTimes(1);
    }));
  });

  for (const hint of [null, 'yes'] as const) {
    it(`no clean-up at launch when the hint is ${hint === null ? 'missing' : '"yes"'} (nothing proves the sign-out)`, async () => {
      if (hint) localStorage.setItem(SESSION_HINT_KEY, hint);
      TestBed.inject(PushRegistrationService).start();
      await flush();

      expect(native.deleteToken).not.toHaveBeenCalled();
      localStorage.removeItem(SESSION_HINT_KEY);
    });
  }

  it('no clean-up at launch when the app starts signed in', async () => {
    localStorage.setItem(SESSION_HINT_KEY, 'no');
    loggedIn.next(true);
    TestBed.inject(PushRegistrationService).start();
    await flush();
    localStorage.removeItem(SESSION_HINT_KEY);

    expect(native.deleteToken).not.toHaveBeenCalled();
  });

  // ───────────── Token handed to the server only for the live session (R-05) ─────────────

  describe('FCM token rotation and registration across sign-out and account switches', () => {
    const tokens = () => TestBed.inject(TokenStorageService);
    const signOut = () => { tokens().clear(); sessionEnded.next(); loggedIn.next(false); };
    const signIn = () => { tokens().storeTokens({ accessToken: 'x', expiresIn: 1800 }); loggedIn.next(true); };

    it('a rotated token is bound while a session is active', async () => {
      TestBed.inject(PushRegistrationService).start();
      signIn();
      await flush();
      api.post.calls.reset();

      refreshed?.('fcm-token-2');
      await flush();

      expect(api.post).toHaveBeenCalledOnceWith('/devices/push-token', { token: 'fcm-token-2', platform: 'android' }, jasmine.anything());
    });

    it('a rotated token after sign-out is NOT sent', async () => {
      TestBed.inject(PushRegistrationService).start();
      signIn();
      await flush();
      signOut();
      await flush();
      api.post.calls.reset();

      refreshed?.('fcm-token-after-sign-out');
      await flush();

      expect(api.post).not.toHaveBeenCalled();
    });

    it('a rotated token during an account switch binds to the account that is signed in then', async () => {
      const service = TestBed.inject(PushRegistrationService);
      service.start();
      signIn();
      await flush();
      signOut();
      signIn();
      await flush();
      api.post.calls.reset();

      refreshed?.('fcm-token-for-b');
      await flush();

      expect(api.post).toHaveBeenCalledOnceWith('/devices/push-token', { token: 'fcm-token-for-b', platform: 'android' }, jasmine.anything());
      expect(service.registeredToken()).toBe('fcm-token-for-b');
    });

    it('the answer of a registration of the previous account, arriving after a switch, is not taken as the new account\'s', async () => {
      const first = new Subject<void>();
      api.post.and.returnValues(first, of(void 0));
      native.getToken.and.resolveTo('shared-device-token');
      const service = TestBed.inject(PushRegistrationService);
      service.start();
      signIn();
      await flush(); // account A's registration is on the wire

      signOut();
      native.getToken.and.resolveTo('token-for-b');
      signIn();
      await flush();
      expect(service.registeredToken()).toBe('token-for-b');

      first.next(); first.complete(); // A's answer, late
      await flush();

      expect(service.registeredToken()).toBe('token-for-b');
    });

    it('a token fetched for the previous account while somebody else signed in is not sent for them', async () => {
      let late: (token: string) => void = () => undefined;
      native.getToken.and.returnValues(new Promise<string>(resolve => { late = resolve; }), Promise.resolve('token-for-b'));
      TestBed.inject(PushRegistrationService).start();
      signIn();
      await flush(); // A waits for Firebase

      signOut();
      signIn();
      await flush(); // B registers
      late('token-for-a');
      await flush();

      const sent = api.post.calls.allArgs().map(args => (args[1] as { token: string }).token);
      expect(sent).toEqual(['token-for-b']);
    });

    it('a failing registration request is swallowed and leaves nothing registered', async () => {
      api.post.and.returnValue(throwError(() => new Error('500')));
      const service = TestBed.inject(PushRegistrationService);
      service.start();

      signIn();
      await flush();

      expect(service.registeredToken()).toBeNull();
    });

    it('a registration answer that arrives after sign-out registers nothing', async () => {
      const pending = new Subject<void>();
      api.post.and.returnValue(pending);
      const service = TestBed.inject(PushRegistrationService);
      service.start();
      signIn();
      await flush();

      signOut();
      pending.next(); pending.complete();
      await flush();

      expect(service.registeredToken()).toBeNull();
    });
  });
});
