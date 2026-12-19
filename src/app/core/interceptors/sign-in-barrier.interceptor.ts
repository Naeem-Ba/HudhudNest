import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { switchMap } from 'rxjs';

import { LogoutBarrierService } from '../auth/logout-barrier.service';
import { isBackendApiRequest } from './refresh-auth.interceptor';

/** The requests whose answer sets a new refresh cookie (AuthController / PhonePasswordAuthController). */
const SIGN_IN_PATH = /\/auth\/(login|social\/(google|apple)|phone\/login|phone\/registration\/verify)$/;

function isSignInRequest(url: string): boolean {
  try {
    return SIGN_IN_PATH.test(new URL(url, 'http://localhost').pathname.replace(/\/+$/, '').toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Holds a sign-in until a sign-out that is still on the wire has answered (see LogoutBarrierService for why and for
 * what this does not guarantee). Placed first in the chain so the CSRF and Bearer interceptors read their state after
 * the wait. Costs nothing when no sign-out is pending: the request goes out in the same tick.
 */
export const SignInBarrierInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method !== 'POST' || !isBackendApiRequest(req.url) || !isSignInRequest(req.url)) {
    return next(req);
  }

  return inject(LogoutBarrierService).whenClear().pipe(switchMap(() => next(req)));
};
