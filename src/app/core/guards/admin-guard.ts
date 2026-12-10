import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { map, switchMap } from 'rxjs/operators';
import { of } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { ensureSession } from '../auth/ensure-session';

export const AdminGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return ensureSession().pipe(
    switchMap(signedIn => {
      if (!signedIn) {
        return of(router.createUrlTree(['/auth/login'], {
          queryParams: {
            returnUrl: state.url
          }
        }));
      }

      return auth.isAdmin$.pipe(
        map(isAdmin => {
          if (isAdmin) {
            return true;
          }

          return router.createUrlTree(['/not-authorized']);
        })
      );
    })
  );
};
