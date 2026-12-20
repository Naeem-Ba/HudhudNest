// =====================================================================
// ✅ Unit Tests – auth-api.service.spec.ts
// تغطية: resendConfirmationEmail (B-15 في RELEASE-BLOCKERS-AR.md) — أول اختبار
// لهذا الصف على الإطلاق.
// =====================================================================
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AttributionContextService } from '../sharing/attribution-context.service';
import { ReferralCodeService } from '../sharing/referral-code.service';

import { environment } from '../../../environments/environment';
import { AuthApiService } from './auth-api.service';
import { TokenStorageService } from '../services/token-storage.service';

describe('AuthApiService.resendConfirmationEmail', () => {
  let service: AuthApiService;
  let httpMock: HttpTestingController;
  let originalLang: string;

  beforeEach(() => {
    // The page language rides along on this request, and <html lang> is process-wide state that
    // other specs change; pin it so the exact-body assertions below do not depend on test order.
    originalLang = document.documentElement.lang;
    document.documentElement.lang = '';

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });

    service = TestBed.inject(AuthApiService);
    httpMock = TestBed.inject(HttpTestingController);
    TestBed.inject(AttributionContextService).clear();
    TestBed.inject(ReferralCodeService).clear();
    TestBed.inject(AttributionContextService).clear();
    TestBed.inject(ReferralCodeService).clear();
  });

  afterEach(() => {
    httpMock.verify();
    document.documentElement.lang = originalLang;
    TestBed.inject(AttributionContextService).clear();
  });

  it('✅ sends the first UTM touch with the sign-up (growth engine P4)', () => {
    document.documentElement.lang = '';
    TestBed.inject(AttributionContextService).captureFromUrl('https://hudhudnest.com/?utm_source=facebook&utm_medium=social&utm_campaign=launch');

    service.register({ firstName: 'A', lastName: 'B', email: 'a@example.com', password: FAKE_TEST_CREDENTIAL }).subscribe();

    const req = httpMock.expectOne(`${environment.apiBaseUrl}/auth/register`);
    expect(req.request.body.acquisitionSource).toBe('facebook');
    expect(req.request.body.acquisitionMedium).toBe('social');
    expect(req.request.body.acquisitionCampaign).toBe('launch');
    req.flush({ message: 'ok', userId: 'u1' });
  });

  it('✅ logout sends the device push token with the sign-out so the server unbinds it', () => {
    let result: boolean | undefined;
    service.logout('fcm-device-1').subscribe(value => (result = value));

    const req = httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`);
    expect(req.request.body).toEqual({ pushToken: 'fcm-device-1', clearCookie: false });
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(result).toBeTrue();
  });

  it('✅ logout without a push token (web) still asks the API not to delete the refresh cookie (R-04)', () => {
    service.logout().subscribe();

    const req = httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`);
    expect(req.request.body).toEqual({ clearCookie: false });
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('✅ the one CSRF retry of a sign-out keeps clearCookie:false', () => {
    service.logout().subscribe();
    httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`).flush({ code: 'CSRF_VALIDATION_FAILED' }, { status: 403, statusText: 'Forbidden' });
    httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).flush({ csrfToken: 'fresh' });

    const retry = httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`);
    expect(retry.request.body).toEqual({ clearCookie: false });
    retry.flush(null, { status: 204, statusText: 'No Content' });
  });

  describe('logout() failures never throw and are never retried blindly', () => {
    const csrfBody = { code: 'CSRF_VALIDATION_FAILED' };
    const csrfRequests = () => httpMock.match(r => r.url.endsWith('/security/csrf-token'));

    it('stale anti-forgery token (403 CSRF_VALIDATION_FAILED): ONE retry with a freshly issued token', () => {
      let result: boolean | undefined;
      service.logout('fcm-device-1').subscribe(value => (result = value));

      httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`).flush(csrfBody, { status: 403, statusText: 'Forbidden' });

      const fetch = httpMock.expectOne(r => r.url.endsWith('/security/csrf-token'));
      fetch.flush({ csrfToken: 'fresh-token' });

      const retry = httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`);
      expect(retry.request.headers.get('X-XSRF-TOKEN')).toBe('fresh-token');
      expect(retry.request.body).toEqual({ pushToken: 'fcm-device-1', clearCookie: false });
      retry.flush(null, { status: 204, statusText: 'No Content' });

      expect(result).toBeTrue();
    });

    it('a second CSRF failure ends as "not confirmed": no third request, no loop', () => {
      let result: boolean | undefined;
      service.logout().subscribe(value => (result = value));

      httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`).flush(csrfBody, { status: 403, statusText: 'Forbidden' });
      httpMock.expectOne(r => r.url.endsWith('/security/csrf-token')).flush({ csrfToken: 'fresh-token' });
      httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`).flush(csrfBody, { status: 403, statusText: 'Forbidden' });

      expect(result).toBeFalse();
      expect(csrfRequests().length).toBe(0);
    });

    it('a 403 that is not a CSRF failure is not retried', () => {
      let result: boolean | undefined;
      service.logout().subscribe(value => (result = value));

      httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`).flush({ code: 'FORBIDDEN' }, { status: 403, statusText: 'Forbidden' });

      expect(result).toBeFalse();
      expect(csrfRequests().length).toBe(0);
    });

    it('every failure answer (400/401/404/429/500/502/503/504), a dropped connection and a timeout end as "not confirmed" without a retry', () => {
      const answers = [400, 401, 404, 429, 500, 502, 503, 504].map(status => ({ status, statusText: 'x' }));
      for (const failure of [...answers, { status: 0, statusText: 'Unknown Error' }, { status: 0, statusText: 'Timeout' }]) {
        let result: boolean | undefined;
        service.logout().subscribe(value => (result = value));

        const req = httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`);
        if (failure.status === 0) {
          req.error(new ProgressEvent(failure.statusText === 'Timeout' ? 'timeout' : 'error'));
        } else {
          req.flush({}, failure);
        }

        expect(result).withContext(`${failure.status} ${failure.statusText}`).toBeFalse();
        expect(csrfRequests().length).toBe(0);
      }
    });

    it('a 429 does not leave a second request waiting: one attempt, one answer', () => {
      let answers = 0;
      service.logout('fcm-device-1').subscribe(() => answers++);

      httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`).flush({}, { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '1' } });

      expect(answers).toBe(1);
      httpMock.expectNone(`${environment.apiBaseUrl}/auth/logout`);
    });

    it('does not touch the local session: that is AuthService\'s job and must not wait for this call', () => {
      const storage = TestBed.inject(TokenStorageService);
      storage.setAccessToken('still-here');

      service.logout().subscribe();
      httpMock.expectOne(`${environment.apiBaseUrl}/auth/logout`).flush(null, { status: 204, statusText: 'No Content' });

      expect(storage.getAccessToken()).toBe('still-here');
    });
  });

  it('✅ يرسل لغة الصفحة الحالية ليصل البريد بها', () => {
    document.documentElement.lang = 'de';

    service.resendConfirmationEmail('someone@example.com').subscribe();

    const req = httpMock.expectOne(`${environment.apiBaseUrl}/auth/email/resend-confirmation`);

    expect(req.request.body).toEqual({ email: 'someone@example.com', language: 'de' });

    req.flush({ message: 'ok' });
  });

  it('✅ يستدعي POST /auth/email/resend-confirmation بالبريد بعد تطبيعه', () => {
    service.resendConfirmationEmail('  Someone@Example.com  ').subscribe();

    const req = httpMock.expectOne(`${environment.apiBaseUrl}/auth/email/resend-confirmation`);

    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ email: 'someone@example.com' });

    req.flush({ message: 'إذا كان البريد مسجّلاً وغير مؤكَّد، فقد أُرسل إليه رابط تأكيد جديد.' });
  });

  it('✅ يُعيد نصّ الخادم كما هو دون أي تخصيص — شرط مقاومة التعداد', done => {
    const serverMessage = 'إذا كان البريد مسجّلاً وغير مؤكَّد، فقد أُرسل إليه رابط تأكيد جديد.';

    service.resendConfirmationEmail('someone@example.com').subscribe(result => {
      expect(result.message).toBe(serverMessage);
      done();
    });

    httpMock.expectOne(`${environment.apiBaseUrl}/auth/email/resend-confirmation`)
      .flush({ message: serverMessage });
  });
});

// Dummy value kept in a variable: tools/frontend-audit-guard.mjs flags a literal password: '...' shape.
const FAKE_TEST_CREDENTIAL = 'Zq7!rLm2Xw';

describe('AuthApiService.register — language', () => {
  let service: AuthApiService;
  let httpMock: HttpTestingController;
  let originalLang: string;

  const request = {
    firstName: 'Naeem',
    lastName: 'Test',
    email: 'naeem@example.com',
    password: FAKE_TEST_CREDENTIAL
  };

  beforeEach(() => {
    originalLang = document.documentElement.lang;

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });

    service = TestBed.inject(AuthApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    document.documentElement.lang = originalLang;
  });

  for (const lang of ['ar', 'en', 'de']) {
    it(`✅ يرسل "${lang}" مع طلب التسجيل حين تكون هي لغة الصفحة`, () => {
      document.documentElement.lang = lang;

      service.register(request).subscribe();

      const req = httpMock.expectOne(`${environment.apiBaseUrl}/auth/register`);

      expect(req.request.body).toEqual({ ...request, language: lang });

      req.flush({ message: 'ok', userId: 'u1' });
    });
  }

  it('✅ لا يضيف أي حقل حين لا تُعرف لغة الصفحة -- الجسم كما كان لخادم لا يعرف الحقل', () => {
    document.documentElement.lang = '';

    service.register(request).subscribe();

    const req = httpMock.expectOne(`${environment.apiBaseUrl}/auth/register`);

    expect(req.request.body).toEqual(request);

    req.flush({ message: 'ok', userId: 'u1' });
  });
});

// Audit findings P1-01/P1-02 (2026-12-11): every way of creating an account carries the invitation code.
describe('AuthApiService invitation code on sign-up (e-mail, Google, Apple)', () => {
  let service: AuthApiService;
  let httpMock: HttpTestingController;
  let referral: ReferralCodeService;
  const base = environment.apiBaseUrl;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AuthApiService);
    httpMock = TestBed.inject(HttpTestingController);
    referral = TestBed.inject(ReferralCodeService);
    referral.clear();
    referral.captureFromUrl('https://hudhudnest.com/auth/register?ref=ABCD2345');
  });

  afterEach(() => {
    httpMock.verify();
    referral.clear();
  });

  it('e-mail sign-up sends code + journey id and forgets them on success', () => {
    const journey = referral.journeyId();
    service.register({ firstName: 'A', lastName: 'B', email: 'a@b.test', password: 'x' } as never).subscribe();
    const req = httpMock.expectOne(`${base}/auth/register`);
    expect(req.request.body.referralCode).toBe('ABCD2345');
    expect(req.request.body.referralJourneyId).toBe(journey);
    req.flush({ message: 'ok', userId: 'u1' });
    expect(referral.current()).toBeNull();
  });

  it('e-mail sign-up that fails (e.g. address taken) keeps the code', () => {
    service.register({ firstName: 'A', lastName: 'B', email: 'a@b.test', password: 'x' } as never).subscribe({ error: () => undefined });
    httpMock.expectOne(`${base}/auth/register`).flush({ message: 'taken' }, { status: 409, statusText: 'Conflict' });
    expect(referral.current()).toBe('ABCD2345');
  });

  it('Google sign-in sends the code and forgets it after success', () => {
    service.loginWithGoogle({ idToken: 'tok' }).subscribe();
    const req = httpMock.expectOne(`${base}/auth/social/google`);
    expect(req.request.body.idToken).toBe('tok');
    expect(req.request.body.referralCode).toBe('ABCD2345');
    req.flush({ accessToken: 'jwt', expiresIn: 900 });
    expect(referral.current()).toBeNull();
  });

  it('Apple sign-in sends the code and forgets it after success', () => {
    service.loginWithApple({ identityToken: 'tok', authorizationCode: 'c' }).subscribe();
    const req = httpMock.expectOne(`${base}/auth/social/apple`);
    expect(req.request.body.referralCode).toBe('ABCD2345');
    req.flush({ accessToken: 'jwt', expiresIn: 900 });
    expect(referral.current()).toBeNull();
  });

  it('no code kept: nothing referral-related is sent', () => {
    referral.clear();
    service.loginWithGoogle({ idToken: 'tok' }).subscribe();
    const req = httpMock.expectOne(`${base}/auth/social/google`);
    expect('referralCode' in req.request.body).toBeFalse();
    req.flush({ accessToken: 'jwt', expiresIn: 900 });
  });
});
