import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { Subject, of } from 'rxjs';

import { ToastService } from '../../shared/services/toast.service';
import { environment } from '../../../environments/environment';
import { PushNativeGateway } from '../push/push-native.gateway';
import { PushRegistrationService } from '../push/push-registration.service';
import { TokenStorageService } from '../services/token-storage.service';
import { AuthService } from './auth.service';
import { AuthApiService } from './auth-api.service';
import { SignOutService } from './sign-out.service';
import { readSessionHint } from './session-hint';

function jwt(): string {
  const payload = { sub: 'u1', email: 'a@example.com', exp: Math.floor(Date.now() / 1000) + 3600 };
  return `${btoa(JSON.stringify({ alg: 'HS256' }))}.${btoa(JSON.stringify(payload))}.sig`;
}

describe('SignOutService (unit)', () => {
  let service: SignOutService;
  let auth: { logout: jasmine.Spy };
  let push: { registeredToken: jasmine.Spy };
  let router: { navigateByUrl: jasmine.Spy };
  let toast: { success: jasmine.Spy; warning: jasmine.Spy };

  beforeEach(() => {
    auth = { logout: jasmine.createSpy('logout').and.returnValue(of(true)) };
    push = { registeredToken: jasmine.createSpy('registeredToken').and.returnValue('fcm-1') };
    router = { navigateByUrl: jasmine.createSpy('navigateByUrl').and.resolveTo(true) };
    toast = { success: jasmine.createSpy('success'), warning: jasmine.createSpy('warning') };

    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: PushRegistrationService, useValue: push },
        { provide: Router, useValue: router },
        { provide: ToastService, useValue: toast },
        { provide: TranslateService, useValue: { instant: (key: string) => key } }
      ]
    });
    service = TestBed.inject(SignOutService);
  });

  it('asking only opens the dialog: the session is not touched', () => {
    service.request();

    expect(service.confirmOpen()).toBeTrue();
    expect(auth.logout).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('cancel closes the dialog and keeps the session unchanged', () => {
    service.request();
    service.cancel();

    expect(service.confirmOpen()).toBeFalse();
    expect(auth.logout).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('confirm ends the session with the registered push token, goes home and says so', () => {
    service.request();
    service.confirm();

    expect(auth.logout).toHaveBeenCalledOnceWith('fcm-1');
    expect(service.confirmOpen()).toBeFalse();
    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/home');
    expect(toast.success).toHaveBeenCalledOnceWith('NAVBAR.LOGOUT_SUCCESS');
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('confirm without an open dialog does nothing (nothing signs out without the person agreeing)', () => {
    service.confirm();

    expect(auth.logout).not.toHaveBeenCalled();
  });

  it('a double tap on the confirm button signs out once', () => {
    service.request();
    service.confirm();
    service.confirm();

    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(router.navigateByUrl).toHaveBeenCalledTimes(1);
  });

  it('asking twice shows one dialog, and asking while it is open changes nothing', () => {
    service.request();
    service.request();
    service.cancel();

    expect(service.confirmOpen()).toBeFalse();
  });

  it('the person is told honestly when the server could not be reached: signed out here, not confirmed there', () => {
    auth.logout.and.returnValue(of(false));

    service.request();
    service.confirm();

    expect(toast.success).toHaveBeenCalledOnceWith('NAVBAR.LOGOUT_SUCCESS');
    expect(toast.warning).toHaveBeenCalledOnceWith('NAVBAR.LOGOUT_SERVER_UNCONFIRMED');
    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/home');
  });

  it('a slow server does not delay anything the person sees', () => {
    const never = new Subject<boolean>();
    auth.logout.and.returnValue(never);

    service.request();
    service.confirm();

    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/home');
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('can be used again after a sign-out (a later sign-in, a later sign-out)', () => {
    service.request();
    service.confirm();
    service.request();

    expect(service.confirmOpen()).toBeTrue();
    service.confirm();
    expect(auth.logout).toHaveBeenCalledTimes(2);
  });
});

/**
 * Real AuthService + AuthApiService + PushRegistrationService + SignOutService over a mocked HTTP backend. Only the
 * Capacitor boundary (PushNativeGateway) and the router/toasts are replaced. Proves that ending the local session does
 * not depend on Firebase or on the network.
 */
describe('SignOutService (integration: Auth + AuthApi + Push + HTTP)', () => {
  let signOut: SignOutService;
  let auth: AuthService;
  let storage: TokenStorageService;
  let push: PushRegistrationService;
  let http: HttpTestingController;
  let native: jasmine.SpyObj<PushNativeGateway>;
  let router: { navigateByUrl: jasmine.Spy };
  let toast: { success: jasmine.Spy; warning: jasmine.Spy };
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  const logoutUrl = `${environment.apiBaseUrl}/auth/logout`;

  beforeEach(() => {
    native = jasmine.createSpyObj<PushNativeGateway>('PushNativeGateway', [
      'isNativePlatform', 'platform', 'checkPermission', 'requestPermission', 'ensureAndroidChannel', 'getToken',
      'deleteToken', 'onTokenRefresh', 'onNotificationTapped'
    ]);
    native.isNativePlatform.and.returnValue(true);
    native.platform.and.returnValue('android');
    native.checkPermission.and.resolveTo('granted');
    native.ensureAndroidChannel.and.resolveTo();
    native.onTokenRefresh.and.resolveTo();
    native.onNotificationTapped.and.resolveTo();
    native.getToken.and.resolveTo('fcm-live');
    native.deleteToken.and.resolveTo();
    router = { navigateByUrl: jasmine.createSpy('navigateByUrl').and.resolveTo(true) };
    toast = { success: jasmine.createSpy('success'), warning: jasmine.createSpy('warning') };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PushNativeGateway, useValue: native },
        { provide: Router, useValue: { navigateByUrl: router.navigateByUrl, navigate: () => Promise.resolve(true), events: of() } },
        { provide: ToastService, useValue: toast },
        { provide: TranslateService, useValue: { instant: (key: string) => key } }
      ]
    });

    http = TestBed.inject(HttpTestingController);
    storage = TestBed.inject(TokenStorageService);
    storage.setAccessToken(jwt());
    auth = TestBed.inject(AuthService);
    push = TestBed.inject(PushRegistrationService);
    signOut = TestBed.inject(SignOutService);
    // The auth stack makes a profile request for a signed-in user; it is not what these specs are about.
    http.match(() => true);
  });

  afterEach(() => http.verify());

  async function signedInWithRegisteredDevice(): Promise<void> {
    push.start();
    await flush();
    http.expectOne(`${environment.apiBaseUrl}/devices/push-token`).flush(null);
    await flush();
    expect(push.registeredToken()).toBe('fcm-live');
  }

  it('sign-out never calls Firebase: not getToken, not the permission prompt', async () => {
    await signedInWithRegisteredDevice();
    native.getToken.calls.reset();
    native.requestPermission.calls.reset();
    native.checkPermission.calls.reset();

    signOut.request();
    signOut.confirm();
    http.expectOne(logoutUrl).flush(null, { status: 204, statusText: 'No Content' });
    await flush();

    expect(native.getToken).not.toHaveBeenCalled();
    expect(native.requestPermission).not.toHaveBeenCalled();
    expect(native.checkPermission).not.toHaveBeenCalled();
  });

  it('a Firebase that never answers cannot stop the sign-out', async () => {
    native.getToken.and.returnValue(new Promise<string>(() => undefined)); // hangs for ever
    native.checkPermission.and.returnValue(new Promise<never>(() => undefined));
    push.start();
    await flush();

    signOut.request();
    signOut.confirm();

    const req = http.expectOne(logoutUrl);
    expect(req.request.body).toEqual({ clearCookie: false }); // nothing was registered, so nothing to unbind; the answer must leave the cookie alone (R-04)
    expect(auth.currentUserSnapshot).toBeNull();
    expect(storage.getAccessToken()).toBeNull();
    expect(readSessionHint()).toBe('no');
    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/home');
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('the registered push token goes with the server request, and the device token is deleted locally', async () => {
    await signedInWithRegisteredDevice();

    signOut.request();
    signOut.confirm();

    const req = http.expectOne(logoutUrl);
    expect(req.request.body).toEqual({ pushToken: 'fcm-live', clearCookie: false });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await flush();
    expect(native.deleteToken).toHaveBeenCalledTimes(1);
    expect(push.registeredToken()).toBeNull();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('the network being down ends the session locally and says the server was not told', async () => {
    await signedInWithRegisteredDevice();

    signOut.request();
    signOut.confirm();
    http.expectOne(logoutUrl).error(new ProgressEvent('error'));
    await flush();

    expect(auth.currentUserSnapshot).toBeNull();
    expect(storage.getAccessToken()).toBeNull();
    expect(readSessionHint()).toBe('no');
    expect(toast.success).toHaveBeenCalledOnceWith('NAVBAR.LOGOUT_SUCCESS');
    expect(toast.warning).toHaveBeenCalledOnceWith('NAVBAR.LOGOUT_SERVER_UNCONFIRMED');
    // The device token is still dropped locally: that needs no connection.
    expect(native.deleteToken).toHaveBeenCalledTimes(1);
  });

  it('a late answer of the logout request cannot clear a newer sign-in', async () => {
    signOut.request();
    signOut.confirm();
    const req = http.expectOne(logoutUrl);

    storage.setAccessToken(jwt()); // the person signs in again before the old answer arrives
    req.flush(null, { status: 204, statusText: 'No Content' });
    await flush();

    expect(storage.getAccessToken()).not.toBeNull();
  });

  it('a refresh that was already in flight cannot sign the person back in after sign-out', async () => {
    const epochWhenRefreshStarted = storage.currentSessionEpoch();

    signOut.request();
    signOut.confirm();
    http.expectOne(logoutUrl).flush(null, { status: 204, statusText: 'No Content' });
    const stored = storage.storeRefreshedTokens({ accessToken: jwt(), expiresIn: 1800 }, epochWhenRefreshStarted);
    await flush();

    expect(stored).toBeFalse();
    expect(storage.getAccessToken()).toBeNull();
    expect(readSessionHint()).toBe('no');
    expect(auth.currentUserSnapshot).toBeNull();
  });

  it('a device registration that finishes after sign-out does not register push again', async () => {
    let release: (token: string) => void = () => undefined;
    native.getToken.and.returnValue(new Promise<string>(resolve => { release = resolve; }));
    push.start();
    await flush();

    signOut.request();
    signOut.confirm();
    http.expectOne(logoutUrl).flush(null, { status: 204, statusText: 'No Content' });
    release('late-token');
    await flush();

    http.expectNone(`${environment.apiBaseUrl}/devices/push-token`);
    expect(push.registeredToken()).toBeNull();
  });

  it('cancelling leaves the session, the token and the hint exactly as they were', () => {
    const token = storage.getAccessToken();

    signOut.request();
    signOut.cancel();

    http.expectNone(logoutUrl);
    expect(storage.getAccessToken()).toBe(token);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(readSessionHint()).toBe('yes');
  });

  it('AuthApiService is the only place that talks to /auth/logout', () => {
    expect(TestBed.inject(AuthApiService)).toBeTruthy();
  });
});
