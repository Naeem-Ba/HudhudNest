import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, filter, finalize, map, of, take, timeout } from 'rxjs';

/** The longest a sign-in waits for a sign-out request that has not answered yet. */
export const LOGOUT_BARRIER_MAX_WAIT_MS = 8_000;

/**
 * Keeps a sign-in from overtaking the answer of a sign-out that is still on the wire.
 *
 * Why: the answer to POST /auth/logout carries a `Set-Cookie` that deletes the refresh cookie. The sign-out itself
 * never waits for it (the person is signed out here at once), so somebody can sign in again before that answer is
 * back. If the old answer then lands AFTER the new sign-in's own `Set-Cookie`, the browser applies it last and the new
 * session's cookie is gone: it works for the 30 minutes of its access token and then ends by itself. Measured in a
 * real Chromium by `auth-push-audit/remediation/R04-cookie-race-chromium.txt`.
 *
 * What this does: a sign-in request (see SignInBarrierInterceptor) is held until every sign-out request has answered
 * (success or failure, which is immediate when offline) or LOGOUT_BARRIER_MAX_WAIT_MS has passed, whichever is first.
 * Normally nothing is pending and nothing waits.
 *
 * What this cannot do: after the cap the request is released so the person is never stuck, and a sign-out answer that
 * arrives later than that can still delete the newer cookie, IF the API still sends the deletion. Cancelling the HTTP
 * subscription is NOT a protection: the server still processes the request and the browser or WebView may still apply
 * the answer.
 *
 * The server side of the last gap: the sign-out request now carries `clearCookie: false` (AuthApiService.logout), and an
 * API that understands it sends NO Set-Cookie at all, so a late answer has nothing to apply. An API that predates the
 * field ignores it and keeps deleting, so until it is deployed this barrier is the only protection (compatibility
 * matrix in auth-push-audit/session-family-implementation-2026-12-19). The barrier stays: it also keeps the sign-in
 * from racing the server-side revocation.
 */
@Injectable({ providedIn: 'root' })
export class LogoutBarrierService {
  private readonly pending = new BehaviorSubject(0);

  /** Marks a sign-out request as in flight until it completes, errors or is cancelled. */
  track(answer$: Observable<unknown>): void {
    this.pending.next(this.pending.value + 1);
    answer$
      .pipe(finalize(() => this.pending.next(Math.max(0, this.pending.value - 1))))
      .subscribe({ error: () => undefined });
  }

  /** Emits once, at once when no sign-out is in flight. */
  whenClear(maxWaitMs: number = LOGOUT_BARRIER_MAX_WAIT_MS): Observable<void> {
    return this.pending.pipe(
      filter(count => count === 0),
      take(1),
      timeout({ first: maxWaitMs, with: () => of(0) }),
      map(() => undefined)
    );
  }
}
