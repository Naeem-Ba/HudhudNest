import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { catchError, map, of, switchMap } from 'rxjs';
import { ensureSession } from '../auth/ensure-session';
import { ServiceProviderService } from '../api/service-provider.service';

/**
 * يحمي مسارات /provider/* — يتطلب حساباً مسجَّل دخوله *و* لديه ملف ServiceProvider فعلي
 * (GET /ServiceProviders/me يُعيد 204 لغير المزوّدين، وليس دور Identity كـ AdminGuard).
 * "ليس مزوّد خدمة" ليس خطأ صلاحيات (لا نوجّه إلى /not-authorized) — هو ببساطة حساب لم
 * ينضم بعد، فنعيده إلى صفحة "طلباتي" حيث تظهر بطاقة "هل تقدّم خدمة عقارية؟" (become-provider
 * banner) ليتقدّم بطلب الانضمام من هناك.
 */
export const ProviderGuard: CanActivateFn = (_route, state) => {
  const providerApi = inject(ServiceProviderService);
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

      return providerApi.getMine().pipe(
        map((provider): true | UrlTree => (provider ? true : router.createUrlTree(['/my-services']))),
        catchError(() => of(router.createUrlTree(['/my-services'])))
      );
    })
  );
};
