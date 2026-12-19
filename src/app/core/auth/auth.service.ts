import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, catchError, combineLatest, distinctUntilChanged, map, Observable, of, shareReplay, Subject, tap } from 'rxjs';

import { AuthApiService } from './auth-api.service';
import { LOGIN_METHOD_STORAGE_KEY, LoginMethod } from './login-identifier';
import { clearSessionMarker, writeSessionHint } from './session-hint';
import { CsrfTokenService } from '../services/csrf-token.service';
import { LogoutBarrierService } from './logout-barrier.service';
import { ProfileService } from '../api/profile.service';
import { ServiceProviderService } from '../api/service-provider.service';
import { RecentAreasService } from '../services/recent-areas.service';
import { TokenStorageService } from '../services/token-storage.service';

/**
 * حالات الجلسة الصريحة — إضافية فوق isLoggedIn$/currentUser$ الحاليين، وليست
 * بديلاً عنهما (كل المستهلكين الحاليين — الـ guards، navbar، إلخ — يستمرون
 * بلا أي تغيير). الهدف: تمييز "لا تزال الجلسة تُستعاد/تُجدَّد" و"جلسة انتهت
 * فعلاً" عن boolean واحد لا يفرّق بين "مجهول تأكيدياً" و"جارٍ التحقق"،
 * تماماً كما وُثِّق في قسم "التفريق بين حالات Authentication" من خطة
 * المرحلة الأولى. sessionExpired ليست حالة مستقرة — هي حدث لحظي (Subject)
 * يُطلَق فقط عند انتهاء جلسة كانت موجودة فعلاً على صفحة تتطلّب تسجيل دخول
 * (راجع notifySessionExpired ومستدعيها في refresh-auth.interceptor.ts)،
 * ثم تستقر الحالة على 'anonymous' كالمعتاد.
 */
export type AuthStatus = 'anonymous' | 'authenticated' | 'sessionRefreshing';

export interface AuthenticatedUser {
  id: string;
  Id: string;
  email: string;
  Email: string;
  displayName: string;
  DisplayName: string;
  roles: string[];
  Roles: string[];
  ImageUrl?: string | null;
  imageUrl?: string | null;
  [key: string]: unknown;
}

// Full-URI claim names as emitted by HudhudNestApi (System.Security.Claims.ClaimTypes).
const CLAIM_NAME_IDENTIFIER = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier';
const CLAIM_EMAIL = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress';
/** Refresh this long before the token really expires. */
const TOKEN_EXPIRY_MARGIN_MS = 30_000;
const CLAIM_NAME = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly authApi = inject(AuthApiService);
  private readonly csrfTokenService = inject(CsrfTokenService);
  private readonly logoutBarrier = inject(LogoutBarrierService);
  private readonly profileService = inject(ProfileService);
  private readonly serviceProviderService = inject(ServiceProviderService);
  private readonly recentAreas = inject(RecentAreasService);

  private readonly loggedIn = new BehaviorSubject<boolean>(false);
  /**
   * Changes only (signed in / signed out). loggedIn is pushed again on every token refresh and after the profile
   * loads, and each repeat re-ran every subscriber: on one signed-in page load GET /notifications/unread-count went
   * out 4 times (UI performance audit 2026-11-17).
   */
  readonly isLoggedIn$ = this.loggedIn.asObservable().pipe(distinctUntilChanged());

  private readonly currentUserSubject = new BehaviorSubject<AuthenticatedUser | null>(null);
  /** The access token whose GET /users/me was last requested (see validateSession). */
  private profileToken: string | null = null;
  readonly currentUser$ = this.currentUserSubject.asObservable();

  readonly isAdmin$ = this.currentUser$.pipe(
    map(user => user?.roles?.includes('Admin') ?? false)
  );

  /** انظر تعليق AuthStatus أعلاه. true فقط أثناء عملية /auth/refresh فعلية. */
  private readonly refreshingSession = new BehaviorSubject<boolean>(false);

  /**
   * حدث لحظي (وليس حالة مستقرة) — راجع تعليق AuthStatus. 'revoked' يعني تم
   * كشف إعادة استخدام refresh token (كل الجلسات أُلغيت لأسباب أمنية)؛
   * 'expired' يغطي كل حالة انتهاء أخرى (بما فيها تعارض تجديد متزامن نادر).
   * AppComponent هو المشترك الوحيد حالياً — يعرض رسالة toast مترجَمة مطابقة.
   */
  private readonly sessionExpiredEvent = new Subject<'expired' | 'revoked' | 'superseded'>();
  readonly sessionExpired$ = this.sessionExpiredEvent.asObservable();

  /**
   * Fires when a session really ended on this device: a sign-out, or the server answering that the refresh token is
   * dead (expired, revoked, superseded). Never for a token that merely expired in memory. The push service listens
   * so a device no longer keeps receiving the notifications of the account that left it.
   */
  private readonly sessionEndedEvent = new Subject<void>();
  readonly sessionEnded$ = this.sessionEndedEvent.asObservable();

  readonly authStatus$: Observable<AuthStatus> = combineLatest([
    this.isLoggedIn$,
    this.refreshingSession.asObservable()
  ]).pipe(
    map(([loggedIn, refreshing]) => {
      if (refreshing) {
        return 'sessionRefreshing';
      }
      return loggedIn ? 'authenticated' : 'anonymous';
    })
  );

  constructor() {
    this.validateSession();
  }

  get currentUserSnapshot(): AuthenticatedUser | null {
    return this.currentUserSubject.value;
  }

  getCurrentUserId(): string | null {
    const user = this.currentUserSnapshot;
    return user?.id || user?.Id || null;
  }

  /**
   * Rebuilds the in-memory user state from the current access token.
   * Important: when the access token is missing/expired, we do not clear the
   * refresh token here. The app initializer/interceptor may still use it to
   * recover the session safely.
   */
  validateSession(): void {
    const token = this.tokenStorage.getAccessToken();

    if (!token || token === 'undefined' || token === 'null') {
      this.setAnonymousState();
      return;
    }

    const payload = this.decodeJwt(token);

    if (!payload) {
      this.tokenStorage.setAccessToken(null);
      this.setAnonymousState();
      return;
    }

    if (this.isAccessTokenExpired(payload)) {
      this.tokenStorage.setAccessToken(null);
      this.setAnonymousState();
      return;
    }

    const roles = this.extractRoles(payload);
    // HudhudNestApi's TokenService writes ClaimTypes.* as their full URI names
    // (…/claims/nameidentifier, …/emailaddress, …/name) — exactly like the role
    // claim extractRoles() already accepts. Reading only the short names left the
    // id empty for every signed-in user, so ownership checks in the UI (isOwner,
    // the owner's messages view, "my message" bubbles, own-profile) never matched.
    const id = String(
      payload['sub'] ?? payload['nameid'] ?? payload[CLAIM_NAME_IDENTIFIER] ??
      payload['userId'] ?? payload['UserId'] ?? ''
    );
    const email = String(payload['email'] ?? payload[CLAIM_EMAIL] ?? '');
    // ⚠️ "name"/"unique_name" بالتوكن هو Identity UserName (عادةً نفس البريد)،
    // وليس حقل "الاسم المعروض" (DisplayName) القابل للتعديل من صفحة البروفايل.
    // هذه قيمة مؤقتة فورية فقط، تُستبدَل بالقيمة الحقيقية بمجرد وصول
    // hydrateProfile() أدناه — راجع تعليقها لتفاصيل الخلل الذي يُصلحه.
    const displayName = String(
      payload['name'] ?? payload['unique_name'] ?? payload[CLAIM_NAME] ?? email
    );

    // AuthGuard/AdminGuard call this on every guarded navigation. Rebuilding the user
    // from the token alone dropped the profile photo and display name that
    // hydrateProfile() had already merged in, so the navbar avatar fell back to the
    // letter until the next GET /users/me landed — a visible flicker on every
    // navigation. Same user ⇒ keep those two fields until the refetch replaces them.
    const previous = this.currentUserSubject.value;
    const sameUser = !!previous && !!id && previous.id === id;

    this.currentUserSubject.next({
      id,
      Id: id,
      email,
      Email: email,
      displayName: sameUser ? previous.displayName : displayName,
      DisplayName: sameUser ? previous.DisplayName : displayName,
      roles,
      Roles: roles,
      ...(sameUser ? { ImageUrl: previous.ImageUrl ?? null, imageUrl: previous.imageUrl ?? null } : {})
    });
    this.loggedIn.next(true);

    // Guards re-validate the same token on every guarded navigation; the profile fetched for that token is still
    // current (edits reach currentUser$ through updateCurrentUser). A new token (sign-in, refresh) fetches it again.
    // UI performance audit 2026-11-17: this was a second GET /users/me on every signed-in page load.
    if (token !== this.profileToken) {
      this.profileToken = token;
      this.hydrateProfile();
    }
  }

  /** True when the in-memory access token exists and is still usable (see TOKEN_EXPIRY_MARGIN_MS). */
  hasFreshAccessToken(): boolean {
    const token = this.tokenStorage.getAccessToken();
    if (!token || token === 'undefined' || token === 'null') {
      return false;
    }
    const payload = this.decodeJwt(token);
    return !!payload && !this.isAccessTokenExpired(payload);
  }

  /**
   * Expiry on this device's clock. The lifetime the server reported at issue time wins over the `exp` claim:
   * the claim is in the server's time, so a phone with a clock hours ahead saw every token as already expired.
   * A small margin makes the refresh happen just before the token dies instead of with the first 401.
   */
  private isAccessTokenExpired(payload: Record<string, unknown>): boolean {
    const recorded = this.tokenStorage.getAccessExpiresAtMs();
    if (recorded !== null) {
      return Date.now() >= recorded - TOKEN_EXPIRY_MARGIN_MS;
    }
    const expiresAtSeconds = this.readNumericClaim(payload, 'exp');
    return expiresAtSeconds !== null && Date.now() >= expiresAtSeconds * 1000 - TOKEN_EXPIRY_MARGIN_MS;
  }

  /**
   * How this browser's current session was signed in — decides whether the account
   * menu shows the e-mail address or the phone number (an account can have both).
   * The token carries no such claim and the access token itself lives in memory only,
   * so the login screens record it here and it survives a reload. Only 'email'/'phone'
   * is stored — never the identifier itself.
   */
  rememberLoginMethod(method: LoginMethod): void {
    try {
      localStorage.setItem(LOGIN_METHOD_STORAGE_KEY, method);
    } catch {
      // Storage unavailable (private mode, blocked site data): the menu falls back to
      // inferring the method from the account — see resolveLoginIdentifier().
    }
  }

  get loginMethod(): LoginMethod | null {
    try {
      const stored = localStorage.getItem(LOGIN_METHOD_STORAGE_KEY);
      return stored === 'email' || stored === 'phone' ? stored : null;
    } catch {
      return null;
    }
  }

  /**
   * ✅ إصلاح: DisplayName وصورة البروفايل (ImageUrl) هما حقلا عمل يُعدَّلان من
   * صفحة البروفايل، لكن validateSession() أعلاه تبنيهما فقط من claims التوكن —
   * الذي لا يحمل رابط صورة إطلاقاً، ويحمل لـ"الاسم" قيمة Identity UserName لا
   * DisplayName الفعلي. النتيجة: حفظ الصورة/الاسم المعروض من صفحة البروفايل
   * كان يظهر فورًا (لأن ProfileComponent.syncAuthStateFromProfile تستدعي
   * updateCurrentUser() مباشرة)، لكنه يرتدّ للقيم القديمة فور أي إعادة تحميل
   * للصفحة أو تجديد جلسة، لأن validateSession() تُعاد من الصفر من التوكن فقط
   * في كل مرة. نجلب هنا القيم الصحيحة من GET /users/me (نفس نداء
   * ProfileComponent.fetchProfile) وندمجها في الحالة المشتركة كي يستفيد كل
   * مستهلكي currentUser$ (شريط التنقل مثلاً) لا صفحة البروفايل وحدها.
   * فشل الجلب متسامَح معه بالكامل — إثراء اختياري لا يجب أن يعطّل تسجيل الدخول.
   */
  private hydrateProfile(): void {
    this.profileService
      .getMe()
      .pipe(catchError(() => of(null)))
      .subscribe(profile => {
        if (!profile) {
          // Not fetched: the next validation tries again.
          this.profileToken = null;
          return;
        }

        this.updateCurrentUser({
          DisplayName: profile.DisplayName,
          displayName: profile.DisplayName,
          ImageUrl: profile.ImageUrl ?? null,
          imageUrl: profile.ImageUrl ?? null
        });
      });
  }

  /**
   * Stores the access token from a login/refresh response, then rebuilds auth state.
   * RELEASE-BLOCKERS-AR.md B-13: no refresh token to read here any more — it never appears
   * in the response body, only in the HttpOnly cookie.
   */
  login(response: unknown): void {
    const res = (response ?? {}) as Record<string, unknown>;
    const accessToken = res['accessToken'] ?? res['AccessToken'] ?? res['token'] ?? res['Token'];

    if (typeof accessToken === 'string' && accessToken.trim()) {
      const expiresIn = Number(res['expiresIn'] ?? res['ExpiresIn'] ?? res['expires_in'] ?? 0);
      this.tokenStorage.storeTokens({ accessToken, expiresIn: Number.isFinite(expiresIn) ? expiresIn : 0 });
    }

    this.validateSession();
  }

  restoreSession(): void {
    this.validateSession();
  }

  /**
   * Signs the person out: the local session ends NOW, whatever the network or Firebase do.
   *
   * 1. The server request is started first and not awaited: starting it takes the credentials of this moment (Bearer
   *    token, anti-forgery token) before they are cleared, and the answer can arrive whenever it likes.
   * 2. The local state is cleared straight away (tokens, session hint, caches), which also tells PushRegistrationService
   *    to drop the device's FCM token (sessionEnded$). Refresh answers that were already in flight are discarded by
   *    TokenStorageService's session epoch, so nothing can sign the person back in.
   *
   * Returns the server's answer: true = the session was ended on the server too, false = it could not be confirmed
   * (the server session then lives until it expires). The local sign-out is complete either way.
   */
  logout(pushToken?: string | null): Observable<boolean> {
    const server$ = this.authApi.logout(pushToken).pipe(shareReplay({ bufferSize: 1, refCount: false }));
    server$.subscribe();
    // A sign-in must not overtake this request's answer (its Set-Cookie would delete the new session's cookie).
    this.logoutBarrier.track(server$);
    this.clearSession();
    clearSessionMarker();
    return server$;
  }

  /** Local-only cleanup for cases where the backend account/session is already gone. */
  logoutLocal(): void {
    this.clearSession();
  }

  updateCurrentUser(user: Partial<AuthenticatedUser> | null): void {
    if (!user) {
      this.setAnonymousState();
      return;
    }

    const current = this.currentUserSubject.value;
    const id = String(user.id ?? user.Id ?? current?.id ?? '');
    const email = String(user.email ?? user.Email ?? current?.email ?? '');
    const displayName = String(
      user.displayName ?? user.DisplayName ?? current?.displayName ?? email
    );
    const extractedRoles = this.extractRoles(user);
    const roles = extractedRoles.length > 0 ? extractedRoles : (current?.roles ?? []);

    this.currentUserSubject.next({
      ...(current ?? {}),
      ...user,
      id,
      Id: id,
      email,
      Email: email,
      displayName,
      DisplayName: displayName,
      roles,
      Roles: roles
    });
    this.loggedIn.next(true);
  }

  getAccessToken(): string | null {
    return this.tokenStorage.getAccessToken();
  }

  /**
   * يُستدعى من app.config.ts (restoreSession عند إقلاع التطبيق) ومن
   * refresh-auth.interceptor.ts (قبل محاولة /auth/refresh) كي يعكس authStatus$
   * الحالة الفعلية 'sessionRefreshing' بدل أن يظهر المستخدم 'anonymous' مؤقتاً
   * أثناء عملية شبكة لا تزال جارية فعلاً.
   */
  beginSessionRefresh(): void {
    this.refreshingSession.next(true);
  }

  /** يُستدعى دائماً بعد انتهاء محاولة التجديد (نجاحاً أو فشلاً) — راجع beginSessionRefresh. */
  endSessionRefresh(): void {
    this.refreshingSession.next(false);
  }

  /**
   * يُطلَق فقط عند انتهاء جلسة كانت قائمة فعلاً على صفحة تتطلّب تسجيل دخول —
   * وليس لكل 401 عابر. راجع currentRouteRequiresAuth في refresh-auth.interceptor.ts،
   * وهو المستدعي الوحيد لهذه الدالة.
   */
  notifySessionExpired(reason: 'expired' | 'revoked' | 'superseded' = 'expired'): void {
    this.refreshingSession.next(false);
    this.sessionExpiredEvent.next(reason);
  }

  /** Called where the app learns, from the server, that the session is over (see sessionEnded$). */
  notifySessionEnded(): void {
    this.sessionEndedEvent.next();
  }

  private clearSession(): void {
    this.tokenStorage.clear();
    this.sessionEndedEvent.next();
    // RELEASE-BLOCKERS-AR.md B-20: prevent a stale CSRF token from a previous session
    // being reused after logout.
    this.csrfTokenService.clear();
    // Account deletion (Phase 5) and plain logout both end up here: without this, the
    // just-ended session's name/email/avatar stays in ProfileService's shared profile$
    // BehaviorSubject in memory and could still render to a component that reads it before
    // the next full page reload.
    this.profileService.clearCache();
    // نفس السبب بالضبط — لا نريد لحالة "مزوّد خدمة" من الجلسة المنتهية أن تُصوَّر لحساب
    // مختلف قد يسجّل دخوله بعدها في نفس تبويب المتصفح قبل إعادة تحميل كاملة للصفحة.
    this.serviceProviderService.clearCache();
    // The areas this person searched last live on the device for ranking only; they end with the session.
    this.recentAreas.clear();
    try {
      localStorage.removeItem(LOGIN_METHOD_STORAGE_KEY);
    } catch {
      // Nothing to clean up if storage is unavailable.
    }
    writeSessionHint('no');
    this.setAnonymousState();
  }

  private setAnonymousState(): void {
    this.profileToken = null;
    this.currentUserSubject.next(null);
    this.loggedIn.next(false);
  }

  private decodeJwt(token: string): Record<string, unknown> | null {
    try {
      const payload = token.split('.')[1];

      if (!payload) {
        return null;
      }

      const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
      const json = decodeURIComponent(
        atob(base64)
          .split('')
          .map(char => `%${(`00${char.charCodeAt(0).toString(16)}`).slice(-2)}`)
          .join('')
      );

      return JSON.parse(json) as Record<string, unknown>;
    } catch {
      return null;
    }
  }

  /**
   * Reads a numeric JWT claim safely.
   * JWT payload is decoded as unknown values, so arithmetic is only allowed after validation.
   */
  private readNumericClaim(source: Record<string, unknown>, claimName: string): number | null {
    const rawValue = source[claimName];
    const numericValue = typeof rawValue === 'number' ? rawValue : Number(rawValue);

    return Number.isFinite(numericValue) ? numericValue : null;
  }
  private extractRoles(source: Record<string, unknown>): string[] {
    const roleClaim =
      source['role'] ??
      source['roles'] ??
      source['Role'] ??
      source['Roles'] ??
      source['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'];

    if (!roleClaim) {
      return [];
    }

    return Array.isArray(roleClaim) ? roleClaim.map(String) : [String(roleClaim)];
  }
}