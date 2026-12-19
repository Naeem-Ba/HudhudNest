import { HttpContext } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { Router } from '@angular/router';

import { BackendApiService } from '../api/backend-api.service';
import { SKIP_ERROR_TOAST } from '../interceptors/api-error.interceptor';
import { AuthService } from '../auth/auth.service';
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

@Injectable({ providedIn: 'root' })
export class PushRegistrationService {
  private readonly api = inject(BackendApiService);
  private readonly auth = inject(AuthService);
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

  start(): void {
    if (this.started || !this.native.isNativePlatform()) {
      return;
    }
    this.started = true;

    this.auth.sessionEnded$.subscribe(() => {
      this.sessionActive = false;
      void this.releaseLocalDevice();
    });

    this.auth.isLoggedIn$.subscribe(loggedIn => {
      this.sessionActive = loggedIn;
      if (loggedIn) {
        void this.syncWithPermission();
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
      const granted = await this.native.requestPermission();
      this.permission.set(granted ? 'granted' : 'denied');
      if (granted) {
        await this.register();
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
  private async releaseLocalDevice(): Promise<void> {
    this.currentToken = null;
    try {
      await this.native.deleteToken();
    } catch {
      // Plugin unavailable: nothing was registered from here.
    }
  }

  /** Registers silently when the permission is already granted; otherwise only records where it stands. */
  private async syncWithPermission(): Promise<void> {
    try {
      const state = await this.native.checkPermission();
      this.permission.set(state);
      if (state === 'granted') {
        await this.register();
      }
    } catch {
      // Push unavailable on this device: the in-app channel still works.
    }
  }

  private async register(): Promise<void> {
    const platform = this.native.platform();
    if (!platform) {
      return;
    }

    try {
      await this.native.ensureAndroidChannel(this.translate.instant('NOTIFICATIONS.PUSH_CHANNEL_NAME')).catch(() => undefined);
      await this.attachListeners(platform);

      const token = await this.native.getToken();
      // Signed out while the token was being fetched: binding it now would tie the device to a closed session.
      if (token && this.sessionActive) {
        await this.send(token, platform);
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
      void this.send(token, platform).catch(() => undefined);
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

  private async send(token: string, platform: 'android' | 'ios'): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.api.post<void>('/devices/push-token', { token, platform }, { context: SILENT }).subscribe({
        next: () => {
          this.currentToken = this.sessionActive ? token : null;
          resolve();
        },
        error: reject
      });
    });
  }
}
