import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';

import { ToastService } from '../../shared/services/toast.service';
import { PushRegistrationService } from '../push/push-registration.service';
import { AuthService } from './auth.service';

/**
 * The one way to sign out, for every entry point (account menu, side menu, anything added later):
 *
 *   request()  -> confirmation dialog (rendered once, in AppComponent)
 *   cancel()   -> dialog closes, the session is untouched
 *   confirm()  -> local session ends at once (AuthService.logout), push token goes with the server request,
 *                 the person lands on the public home page with a message
 *
 * Components never end the session themselves. Nothing here waits for Firebase or for the network: the server's
 * answer only decides which message the person gets (it never undoes the local sign-out).
 */
@Injectable({ providedIn: 'root' })
export class SignOutService {
  private readonly auth = inject(AuthService);
  private readonly push = inject(PushRegistrationService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);

  /** The confirmation dialog is showing. */
  readonly confirmOpen = signal(false);
  private running = false;

  /** Asks for confirmation. One dialog at a time; ignored while a sign-out is already running. */
  request(): void {
    if (this.running || this.confirmOpen()) {
      return;
    }
    this.confirmOpen.set(true);
  }

  cancel(): void {
    if (!this.running) {
      this.confirmOpen.set(false);
    }
  }

  /** The person confirmed. A second press (double tap) does nothing. */
  confirm(): void {
    if (this.running || !this.confirmOpen()) {
      return;
    }
    this.running = true;

    const server$ = this.auth.logout(this.push.registeredToken());
    this.confirmOpen.set(false);
    void this.router.navigateByUrl('/home');
    this.toast.success(this.translate.instant('NAVBAR.LOGOUT_SUCCESS'));
    this.running = false;

    server$.subscribe(confirmedByServer => {
      if (!confirmedByServer) {
        // Honest wording: this device is signed out, the server could not be told.
        this.toast.warning(this.translate.instant('NAVBAR.LOGOUT_SERVER_UNCONFIRMED'));
      }
    });
  }
}
