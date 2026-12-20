import { HttpEvent, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, Observable, switchMap, throwError } from 'rxjs';

import { isCsrfFailure } from '../auth/csrf-failure';
import { CsrfTokenService } from '../services/csrf-token.service';
import { TokenStorageService } from '../services/token-storage.service';
import { isBackendApiRequest } from './refresh-auth.interceptor';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_HEADER = 'X-XSRF-TOKEN';

/**
 * Where the browser sends the refresh cookie, and therefore where the API asks for the anti-forgery token on every unsafe
 * request (CookieCsrfProtectionMiddleware: any request that carries `refresh_token`, anonymous ones included). Only these
 * requests are given a token on demand and a second chance.
 */
function isAuthRequest(url: string): boolean {
  try {
    return new URL(url, 'http://localhost').pathname.toLowerCase().split('/').includes('auth');
  } catch {
    return false;
  }
}

/** Sign-out has its own single retry (AuthApiService.logout); a second one here would make it two. */
function isLogoutRequest(url: string): boolean {
  try {
    return new URL(url, 'http://localhost').pathname.replace(/\/+$/, '').toLowerCase().endsWith('/auth/logout');
  } catch {
    return false;
  }
}

/**
 * RELEASE-BLOCKERS-AR.md B-20: attaches X-XSRF-TOKEN (from CsrfTokenService's in-memory
 * cache) to every unsafe request against our API, so the backend's
 * CookieCsrfProtectionMiddleware sees the header it requires whenever the ambient
 * refresh_token cookie is present — this is what makes POST /auth/logout (which goes
 * through the normal interceptor chain) work correctly.
 *
 * The token used to exist only if something had fetched it earlier, and signing out throws it away. A browser can still
 * hold a refresh cookie afterwards (a sign-out that did not reach the server, or one that asked the server to leave the
 * cookie alone), so the next anonymous request (sign-in, sign-up, forgot password...) went out without a token and was
 * refused 403 CSRF_VALIDATION_FAILED. Two additions, neither of which relaxes the server's check:
 *  - an unsafe request under /auth/ with no token in memory fetches one first (shared with any other request that asks
 *    in the same moment, dropped if the session changes meanwhile); a failed fetch lets the request go out as before;
 *  - if the server still answers 403 CSRF_VALIDATION_FAILED (an expired or stale token), a fresh token is fetched and the
 *    request is sent ONE more time, also when the first attempt already carried a header (Angular's built-in XSRF step
 *    copies the readable XSRF-TOKEN cookie into it and that copy can be stale: the retry replaces it with the fresh value,
 *    and is not sent at all if the session changed meanwhile). That is safe because the middleware refuses before any handler runs, so nothing has
 *    happened yet; a second refusal, and every other error, reaches the caller unchanged.
 *
 * The two call sites that deliberately bypass this whole chain
 * (requestNewAccessToken in refresh-auth.interceptor.ts, restoreSession in app.config.ts)
 * do NOT go through this interceptor and must attach the header themselves — see the
 * comments there.
 */
export const CsrfInterceptor: HttpInterceptorFn = (req, next) => {
  const csrfTokenService = inject(CsrfTokenService);
  const tokenStorage = inject(TokenStorageService);

  const isApiRequest = isBackendApiRequest(req.url);
  const isUnsafeMethod = UNSAFE_METHODS.has(req.method.toUpperCase());

  if (!isApiRequest || !isUnsafeMethod) {
    return next(req);
  }

  const isAuth = isAuthRequest(req.url);
  const isLogout = isLogoutRequest(req.url);
  const carriesHeader = req.headers.has(CSRF_HEADER);

  // Outside /auth/ nobody needs a second chance, and sign-out has its own single retry (AuthApiService.logout), so a
  // request that already carries the header is sent exactly as it is.
  if (carriesHeader && (!isAuth || isLogout)) {
    return next(req);
  }

  const withToken = (request: HttpRequest<unknown>): HttpRequest<unknown> => {
    const token = csrfTokenService.getToken();
    return token ? request.clone({ setHeaders: { [CSRF_HEADER]: token } }) : request;
  };

  /**
   * The request for the single retry. The header it carried the first time is never trusted again: Angular's built-in
   * XSRF step copies the readable XSRF-TOKEN cookie into it before this interceptor runs, and that value is exactly what
   * the server just refused. The fresh token replaces it; with no fresh token the header is removed, not kept.
   */
  const withFreshToken = (request: HttpRequest<unknown>): HttpRequest<unknown> => {
    const token = csrfTokenService.getToken();
    return token
      ? request.clone({ setHeaders: { [CSRF_HEADER]: token } })
      : request.clone({ headers: request.headers.delete(CSRF_HEADER) });
  };

  if (!isAuth) {
    return next(withToken(req));
  }

  const epoch = tokenStorage.currentSessionEpoch();

  let first$: Observable<HttpEvent<unknown>>;
  if (carriesHeader) {
    first$ = next(req);
  } else if (csrfTokenService.getToken()) {
    first$ = next(withToken(req));
  } else {
    first$ = csrfTokenService.fetchToken().pipe(switchMap(() => next(withToken(req))));
  }

  if (isLogout) {
    return first$;
  }

  return first$.pipe(
    catchError(error => {
      if (!isCsrfFailure(error)) {
        throw error;
      }
      return csrfTokenService.fetchToken().pipe(
        switchMap(() =>
          // The session changed while the token was being fetched (sign-out, new sign-in): this request belongs to the
          // old session, so its refusal stands and nothing is sent on its behalf with the newer session's token.
          tokenStorage.isStaleEpoch(epoch) ? throwError(() => error) : next(withFreshToken(req))
        )
      );
    })
  );
};
