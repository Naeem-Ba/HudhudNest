import { HttpContext } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { Router } from '@angular/router';

import { BackendApiService } from '../api/backend-api.service';
import { SKIP_ERROR_TOAST } from '../interceptors/api-error.interceptor';
import { AuthService } from '../auth/auth.service';
import { readSessionHint } from '../auth/session-hint';
import { TokenStorageService } from '../services/token-storage.service';
import { PushNativeGateway, PushPermissionState } from './push-native.gateway';
import { routeForNotification } from '../models/notification-route';

/**
 * Keeps this app install's push address registered against the signed-in account:
 *  - signed in on a native build where notifications are already allowed: get the FCM token and
 *    POST /devices/push-token (re-sent whenever the OS rotates the token). The system permission
 *    dialog is NOT shown at sign-in, when the person has no reason yet to say yes: it is shown when they
 *    press "turn on notifications" (see PushOptInComponent on the notifications page), which calls enable();
 *  - signing out: the push token is sent with POST /auth/logout (registeredToken), so the server unbinds this device in the
 *    same call that ends the session; the FCM token is then deleted locally. The same local deletion happens whenever the
 *    server ends the session (AuthService.sessionEnded$), and the API stops sending to accounts without a live session.
 * On the web nothing happens: web users get the in-app (SignalR) notifications.
 * Push is a convenience: every failure here is silent and never blocks sign-in or sign-out.
 */
/** Push is a convenience and every failure is swallowed here: none of it may toast. */
const SILENT = new HttpContext().set(SKIP_ERROR_TOAST, true);

/** The longest a local FCM token deletion may hold a new registration back. */
const RELEASE_TIMEOUT_MS = 5_000;

@Injectable({ providedIn: 'root' })
export class PushRegistrationService {
  private readonly api = inject(BackendApiService);
  private readonly auth = inject(AuthService);
  private readonly tokens = inject(TokenStorageService);
  private readonly native = inject(PushNativeGateway);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);

  /** 'unknown' until the first check; stays 'unknown' on the web, where there is nothing to turn on. */
  readonly permission = signal<PushPermissionState | 'unknown'>('unknown');

  private started = false;
  private listenersAttached = false;
  private currentToken: string | null = null;
  /** False from the moment a session ends until someone signs in again: a registration still running must not bind then. */
  private sessionActive = false;
  /** The local FCM token deletion that is running or last ran; a registration waits for it before asking for a token. */
  private releasing: Promise<void> = Promise.resolve();

  start(): void {
    if (this.started || !this.native.isNativePlatform()) {
      return;
    }
    this.started = true;

    this.auth.sessionEnded$.subscribe(() => {
      this.sessionActive = false;
      void this.releaseLocalDevice();
    });

    let firstState = true;
    this.auth.isLoggedIn$.subscribe(loggedIn => {
      const atLaunch = firstState;
      firstState = false;
      this.sessionActive = loggedIn;
      if (loggedIn) {
        void this.syncWithPermission(this.tokens.currentSessionEpoch());
      } else if (atLaunch && readSessionHint() === 'no') {
        // The app starts signed out and knows it was signed out on purpose (or the server said there is no session):
        // whatever FCM token this install still holds belongs to nobody. Dropping it locally is the only thing done:
        // no permission prompt, no new token, no request. It does NOT unbind the device on the server (that needs the
        // sign-out request or a session; see the delivery report), and it never claims to.
        void this.releaseLocalDevice(this.tokens.currentSessionEpoch());
      }
    });
  }

  /**
   * Called by the "turn on notifications" button: shows the system dialog (once; the OS remembers the answer)
   * and registers the device when the person agrees. Resolves to whether notifications are now on.
   */
  async enable(): Promise<boolean> {
    if (!this.native.isNativePlatform() || !this.native.platform()) {
      return false;
    }
    try {
      const epoch = this.tokens.currentSessionEpoch();
      const granted = await this.native.requestPermission();
      this.permission.set(granted ? 'granted' : 'denied');
      if (granted) {
        await this.register(epoch);
      }
      return granted;
    } catch {
      return false;
    }
  }

  /**
   * The push token this run has registered with the server, or null. Read synchronously and handed to POST /auth/logout
   * so the server unbinds this device in the same call that ends the session. Signing out never asks Firebase for a
   * token and never waits for it: when nothing is registered there is nothing to unbind from here, and the FCM token
   * is deleted locally anyway (releaseLocalDevice), the API skipping accounts without a live session meanwhile.
   */
  registeredToken(): string | null {
    return this.currentToken;
  }

  /**
   * Makes this install stop being addressable: the FCM token is deleted at the provider (a new one is minted the
   * next time an account registers). Runs whenever a session ends, signed out by the person or ended by the server,
   * and whether or not the server could be reached: the server-side unbind needs a connection, this does not.
   * Notifications already handed to FCM before this point can still arrive; nothing can recall those.
   */
  private releaseLocalDevice(onlyForEpoch?: number): Promise<void> {
    this.currentToken = null;
    // One deletion after the other, and a registration waits for the last one: a token asked for in the middle of a
    // deletion could be the very token being deleted.
    const run = this.releasing.then(async () => {
      if (onlyForEpoch !== undefined && this.tokens.isStaleEpoch(onlyForEpoch)) {
        // The launch clean-up found somebody signed in by the time its turn came: that person's token is not its to drop.
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // A deletion that never answers must not hold every later registration back for ever.
        await Promise.race([
          this.native.deleteToken(),
          new Promise<void>(resolve => { timer = setTimeout(resolve, RELEASE_TIMEOUT_MS); })
        ]);
      } catch {
        // Plugin unavailable, or no connection: the token stays; the next launch while signed out tries again.
      } finally {
        clearTimeout(timer);
      }
    });
    this.releasing = run;
    return run;
  }

  /** Registers silently when the permission is already granted; otherwise only records where it stands. */
  private async syncWithPermission(epoch: number): Promise<void> {
    try {
      const state = await this.native.checkPermission();
      this.permission.set(state);
      if (state === 'granted') {
        await this.register(epoch);
      }
    } catch {
      // Push unavailable on this device: the in-app channel still works.
    }
  }

  /** True while the session this work was started for is still the live one. */
  private isCurrent(epoch: number): boolean {
    return this.sessionActive && !this.tokens.isStaleEpoch(epoch);
  }

  private async register(epoch: number): Promise<void> {
    const platform = this.native.platform();
    if (!platform) {
      return;
    }

    try {
      await this.releasing;
      if (!this.isCurrent(epoch)) {
        return;
      }
      await this.native.ensureAndroidChannel(this.translate.instant('NOTIFICATIONS.PUSH_CHANNEL_NAME')).catch(() => undefined);
      await this.attachListeners(platform);

      const token = await this.native.getToken();
      // Signed out (or somebody else signed in) while the token was being fetched: binding it now would tie the
      // device to a session that is not the one this registration was started for.
      if (token && this.isCurrent(epoch)) {
        await this.send(token, platform, epoch);
      }
    } catch {
      // Push unavailable (no Google Play services, blocked, offline): the in-app channel still works.
    }
  }

  private async attachListeners(platform: 'android' | 'ios'): Promise<void> {
    if (this.listenersAttached) {
      return;
    }
    this.listenersAttached = true;

    await this.native.onTokenRefresh(token => {
      // The OS rotates the token whenever it likes, signed in or not. Only a live session may bind it, and it binds to
      // the session that is live when the event arrives, never to one that has ended.
      if (!this.sessionActive) {
        return;
      }
      void this.send(token, platform, this.tokens.currentSessionEpoch()).catch(() => undefined);
    });
    await this.native.onNotificationTapped(data => {
      // Open the screen the push is about; anything unknown falls back to the notification list.
      const route = data['targetKind']
        ? routeForNotification({
            type: data['type'],
            target: { kind: data['targetKind'], id: data['relatedEntityId'] ?? null, propertyId: data['propertyId'] ?? null },
            propertyId: data['propertyId'] ?? null,
            relatedEntityId: data['relatedEntityId'] ?? null
          })
        : null;
      void this.router.navigate(route ?? ['/notifications']);
    });
  }

  private async send(token: string, platform: 'android' | 'ios', epoch: number): Promise<void> {
    if (!this.isCurrent(epoch)) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      this.api.post<void>('/devices/push-token', { token, platform }, { context: SILENT }).subscribe({
        next: () => {
          // An answer that arrives after its session ended says nothing about the session that is live now: it neither
          // sets nor clears what this install has registered.
          if (this.isCurrent(epoch)) {
            this.currentToken = token;
          }
          resolve();
        },
        error: reject
      });
    });
  }
}
