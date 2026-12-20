import { Injectable, inject } from '@angular/core';
import { catchError, map, Observable, of, switchMap, tap, timeout } from 'rxjs';

import { BackendApiService } from '../api/backend-api.service';
import { withUiLanguage } from '../i18n/ui-language';
import { CsrfTokenService } from '../services/csrf-token.service';
import { TokenStorageService } from '../services/token-storage.service';
import { isCsrfFailure } from './csrf-failure';
import { AttributionContextService } from '../sharing/attribution-context.service';
import { ReferralCodeService } from '../sharing/referral-code.service';
import {
  AppleLoginRequest,
  AuthTokenResponse,
  ForgotPasswordRequest,
  GoogleLoginRequest,
  LoginRequest,
  RegisterRequest,
  RegisterResponse,
  ResetPasswordRequest,
  normalizeAuthTokenResponse
} from '../models/auth.model';

/**
 * How long a sign-in / sign-up request may take before the form gives up and says so. Without a limit a
 * request that never answers (a phone that lost signal mid-request) left the button spinning forever.
 * Long enough for a cold-started API (free hosting sleeps), short enough that nobody stares at a spinner.
 */
export const AUTH_REQUEST_TIMEOUT_MS = 45_000;

@Injectable({ providedIn: 'root' })
export class AuthApiService {
  private readonly attribution = inject(AttributionContextService);
  private readonly referralCode = inject(ReferralCodeService);
  private readonly csrf = inject(CsrfTokenService);

  constructor(
    private readonly api: BackendApiService,
    private readonly tokenStorage: TokenStorageService
  ) {}

  register(request: RegisterRequest): Observable<RegisterResponse> {
    return this.api
      .post<RegisterResponse>('/auth/register', withUiLanguage(this.withAcquisition(request)))
      .pipe(
        timeout(AUTH_REQUEST_TIMEOUT_MS),
        // The account exists now, so the invitation has been used; it must not leak to the next sign-up on this device.
        tap(() => this.referralCode.consume())
      );
  }

  login(request: LoginRequest): Observable<AuthTokenResponse> {
    // اللغة ترافق الطلب كي يصل رابط التأكيد بلغة الصفحة إن كان البريد غير مؤكَّد.
    return this.api.post<unknown>('/auth/login', withUiLanguage(request)).pipe(
      timeout(AUTH_REQUEST_TIMEOUT_MS),
      map(response => normalizeAuthTokenResponse(response)),
      tap(response => this.tokenStorage.storeTokens(response))
    );
  }

  loginWithGoogle(request: GoogleLoginRequest): Observable<AuthTokenResponse> {
    return this.api.post<unknown>('/auth/social/google', { ...request, ...this.referralCode.signUpFields() }).pipe(
      map(response => normalizeAuthTokenResponse(response)),
      tap(response => this.tokenStorage.storeTokens(response)),
      tap(() => this.referralCode.consume())
    );
  }

  loginWithApple(request: AppleLoginRequest): Observable<AuthTokenResponse> {
    return this.api.post<unknown>('/auth/social/apple', { ...request, ...this.referralCode.signUpFields() }).pipe(
      map(response => normalizeAuthTokenResponse(response)),
      tap(response => this.tokenStorage.storeTokens(response)),
      tap(() => this.referralCode.consume())
    );
  }

  /**
   * RELEASE-BLOCKERS-AR.md B-13: no body value to send any more — the refresh_token cookie
   * (see BackendApiService's withCredentials: true) carries the token invisibly to this code.
   */
  refreshToken(): Observable<AuthTokenResponse> {
    return this.api.post<unknown>('/auth/refresh', {}).pipe(
      map(response => normalizeAuthTokenResponse(response)),
      tap(response => this.tokenStorage.storeTokens(response))
    );
  }

  forgotPassword(request: ForgotPasswordRequest): Observable<unknown> {
    return this.api.post('/auth/forgot-password', withUiLanguage(request));
  }

  /**
   * B-15 (RELEASE-BLOCKERS-AR.md): resends the email-confirmation link. Anonymous,
   * rate-limited, and answers with the exact same message whether the address is unknown,
   * already confirmed, or a link was just sent — callers must show `message` verbatim and
   * never branch UI copy on the outcome, or the anti-enumeration guarantee the backend
   * built breaks on this side instead. The page language goes along, so the mail comes in it.
   */
  resendConfirmationEmail(email: string): Observable<{ message: string }> {
    return this.api.post<{ message: string }>(
      '/auth/email/resend-confirmation',
      withUiLanguage({ email: email.trim().toLowerCase() })
    );
  }

  resetPassword(request: ResetPasswordRequest): Observable<unknown> {
    return this.api.post('/auth/reset-password', request);
  }

  /**
   * RELEASE-BLOCKERS-AR.md B-13: always calls the backend, because the point of a real logout is invalidating whatever
   * the refresh_token cookie holds server-side. The backend clears the cookie itself once this call reaches it.
   *
   * Never errors: emits true when the server answered, false when it did not (offline, timeout, 5xx, rejected), so the
   * caller can tell the person what really happened. It does NOT touch local state: ending the local session is
   * AuthService's job and must never wait for this call (and a late answer must not clear a newer sign-in).
   *
   * The device's push token travels with the sign-out so the server ends the session and unbinds the device in one
   * step, even when the access token has expired.
   *
   * A 403 CSRF_VALIDATION_FAILED means the anti-forgery token held in memory is stale (the API restarted, or the app
   * stayed open for days), which only matters when the access token has expired too (a valid Bearer is exempt).
   * Exactly one more attempt is made, with a freshly issued token; every other error, and a second CSRF failure, ends
   * as "not confirmed". CSRF protection itself is untouched.
   */
  logout(pushToken?: string | null): Observable<boolean> {
    // clearCookie:false asks the API not to answer with the Set-Cookie that deletes the refresh cookie. The answer to a
    // sign-out can arrive after the browser already holds the cookie of a NEWER sign-in, and a deletion applied then
    // would silently end that session. An API that does not know the field ignores it and keeps deleting (the previous
    // behaviour: the race stays possible until that API is deployed; nothing breaks). The dead cookie that stays behind
    // is harmless: the anti-forgery token is fetched on demand before the next anonymous /auth/ request (CsrfInterceptor).
    const body = pushToken ? { pushToken, clearCookie: false } : { clearCookie: false };
    return this.api.post<void>('/auth/logout', body).pipe(
      catchError(error => {
        if (!isCsrfFailure(error)) {
          throw error;
        }
        return this.csrf.fetchToken().pipe(
          switchMap(() => {
            const token = this.csrf.getToken();
            return this.api.post<void>('/auth/logout', body, token ? { headers: { 'X-XSRF-TOKEN': token } } : undefined);
          })
        );
      }),
      map(() => true),
      catchError(() => of(false))
    );
  }

  /** @deprecated Use logout() so the backend refresh token is invalidated. */
  logoutLocal(): void {
    this.tokenStorage.clear();
  }

  /**
   * Growth engine P4: the first UTM touch kept by AttributionContextService (30-day window) goes with
   * the sign-up, so the API can count where new accounts come from. Nothing is added for a direct visit.
   */
  private withAcquisition(request: RegisterRequest): RegisterRequest {
    request = { ...request, ...this.referralCode.signUpFields() };
    const first = this.attribution.getFirstTouchContext();
    if (!first?.source) {
      return request;
    }
    return {
      ...request,
      acquisitionSource: first.source,
      acquisitionMedium: first.medium || undefined,
      acquisitionCampaign: first.campaign || undefined
    };
  }
}
