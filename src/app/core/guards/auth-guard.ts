import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { map } from 'rxjs';

import { ensureSession } from '../auth/ensure-session';

/**
 * Lets a signed-in person through. An expired in-memory access token is renewed from the refresh cookie first
 * (see ensureSession); only a session the server says is over, or a visitor with none, goes to the login page.
 */
export const AuthGuard: CanActivateFn = (_route, state) => {
  const router = inject(Router);

  return ensureSession().pipe(
    map((signedIn): boolean | UrlTree =>
      signedIn
        ? true
        // The original link is kept so the person returns to it after signing in.
        : router.createUrlTree(['/auth/login'], { queryParams: { returnUrl: state.url } })
    )
  );
};
