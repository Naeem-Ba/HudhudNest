import { HttpBackend } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, map, Observable, of } from 'rxjs';

import { isDefinitiveSessionEnd, requestNewAccessToken } from '../interceptors/refresh-auth.interceptor';
import { CsrfTokenService } from '../services/csrf-token.service';
import { TokenStorageService } from '../services/token-storage.service';
import { AuthService } from './auth.service';
import { readSessionHint, writeSessionHint } from './session-hint';

/**
 * For route guards (call inside an injection context): is there a session this person may use?
 *
 * The access token lives in memory for 30 minutes. The guards used to look at it alone, so someone who came back to
 * a tab after half an hour and opened a protected page was sent to the login screen although the refresh cookie was
 * good for 30 days. Now an expired or missing access token first asks the server for a new one, through the same
 * single shared refresh the HTTP interceptor uses (never a second one in parallel).
 *
 *  - usable token: yes, no request;
 *  - server says the refresh token is dead (401/400): no, and the session is cleared;
 *  - connection problem, timeout, 5xx, 429: the session is NOT ended. With an expired token still in memory the page
 *    opens and its own requests retry the refresh; with no token at all (cold start offline) the guard cannot let
 *    an unknown person in, so it answers no without recording anything, and SessionRecoveryService restores the
 *    session when the connection returns;
 *  - no token and nothing to restore (never signed in, or signed out): no, without asking the server.
 */
export function ensureSession(): Observable<boolean> {
  const auth = inject(AuthService);
  const tokenStorage = inject(TokenStorageService);
  const httpBackend = inject(HttpBackend);
  const router = inject(Router);
  const csrf = inject(CsrfTokenService);

  if (auth.hasFreshAccessToken()) {
    auth.validateSession();
    return of(true);
  }

  const hadToken = tokenStorage.getAccessToken() !== null;
  if (!hadToken && readSessionHint() !== 'yes') {
    auth.validateSession();
    return of(false);
  }

  return requestNewAccessToken(httpBackend, tokenStorage, router, csrf, auth).pipe(
    map(() => {
      auth.validateSession();
      return auth.getAccessToken() !== null;
    }),
    catchError(error => {
      if (isDefinitiveSessionEnd(error)) {
        writeSessionHint('no');
        auth.validateSession();
        return of(false);
      }
      return of(hadToken);
    })
  );
}
