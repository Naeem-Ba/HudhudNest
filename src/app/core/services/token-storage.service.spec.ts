// =====================================================================
// ✅ Unit Tests – token-storage.service.spec.ts
// تغطية: تخزين accessToken وقراءته ومسحه.
// RELEASE-BLOCKERS-AR.md B-13: لم يعد لهذه الخدمة أي علم برمز التجديد على
// الإطلاق — يعيش الآن فقط في كعكة HttpOnly لا تراها JavaScript، لا في
// sessionStorage كما كان سابقاً. هذا الملف يتحقق أن التخزين المحلي يبقى
// خالياً من أي أثر له.
// =====================================================================
import { TestBed } from '@angular/core/testing';
import { TokenStorageService } from './token-storage.service';

describe('TokenStorageService', () => {
  let service: TokenStorageService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(TokenStorageService);

    // تنظيف أي بيانات قديمة
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  // ────────────── الأمان ──────────────

  it('✅ يجب تخزين accessToken في الذاكرة فقط – لا localStorage', () => {
    service.storeTokens({ accessToken: 'test-token-123' });

    expect(service.getAccessToken()).toBe('test-token-123');
    // ✅ الأهم: التوكن لا يجب أن يكون في localStorage
    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('✅ يجب تخزين accessToken في الذاكرة فقط – لا sessionStorage', () => {
    service.storeTokens({ accessToken: 'test-token-123' });

    expect(service.getAccessToken()).toBe('test-token-123');
    expect(sessionStorage.getItem('accessToken')).toBeNull();
    expect(sessionStorage.getItem('token')).toBeNull();
  });

  it('✅ B-13: استدعاء storeTokens لا يكتب أي شيء متعلق برمز التجديد في أي تخزين', () => {
    // حتى لو مرّر مستدعٍ قديم حقل refreshToken ضمن الاستجابة، فالخدمة لم تعد
    // تعرف عنه إطلاقاً — لا يوجد أي مكان محلي يمكن أن يُكتب فيه.
    service.storeTokens({ accessToken: 'access', ...( { refreshToken: 'refresh-xyz' } as object) });

    expect(sessionStorage.getItem('wohnungsapp_refresh')).toBeNull();
    expect(localStorage.getItem('wohnungsapp_refresh')).toBeNull();
    expect(sessionStorage.getItem('refreshToken')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
  });

  // ────────────── القراءة ──────────────

  it('✅ getAccessToken يُرجع null إذا لم يُخزَّن توكن', () => {
    expect(service.getAccessToken()).toBeNull();
  });

  it('✅ يُرجع null إذا مُرّر storeTokens بدون accessToken', () => {
    service.storeTokens({} as any);
    expect(service.getAccessToken()).toBeNull();
  });

  // ────────────── المسح ──────────────

  it('✅ clear() يمسح accessToken من الذاكرة', () => {
    service.storeTokens({ accessToken: 'token' });
    service.clear();

    expect(service.getAccessToken()).toBeNull();
  });

  it('✅ clear() يمسح أي بيانات قديمة من localStorage/sessionStorage (بقايا ما قبل B-13)', () => {
    localStorage.setItem('accessToken', 'old-token');
    localStorage.setItem('token', 'old-token');
    localStorage.setItem('refreshToken', 'old-refresh');
    sessionStorage.setItem('wohnungsapp_refresh', 'old-refresh');
    localStorage.setItem('wohnungsapp_remember', 'true');

    service.clear();

    expect(localStorage.getItem('accessToken')).toBeNull();
    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('refreshToken')).toBeNull();
    expect(sessionStorage.getItem('wohnungsapp_refresh')).toBeNull();
    expect(localStorage.getItem('wohnungsapp_remember')).toBeNull();
  });

  describe('session epoch (a late refresh answer must not undo a sign-out)', () => {
    it('stores a refresh answer while the session it was asked for is still current', () => {
      const epoch = service.currentSessionEpoch();

      expect(service.storeRefreshedTokens({ accessToken: 'fresh', expiresIn: 900 }, epoch)).toBeTrue();
      expect(service.getAccessToken()).toBe('fresh');
    });

    it('drops a refresh answer once the session has ended, and writes no hint', () => {
      const epoch = service.currentSessionEpoch();
      localStorage.setItem('hudhudnest-session-hint', 'no');

      service.clear();

      expect(service.isStaleEpoch(epoch)).toBeTrue();
      expect(service.storeRefreshedTokens({ accessToken: 'late', expiresIn: 900 }, epoch)).toBeFalse();
      expect(service.getAccessToken()).toBeNull();
      expect(localStorage.getItem('hudhudnest-session-hint')).toBe('no');
    });

    it('an answer asked for after the sign-out is accepted (a new session)', () => {
      service.clear();
      const epoch = service.currentSessionEpoch();

      expect(service.storeRefreshedTokens({ accessToken: 'new-session', expiresIn: 900 }, epoch)).toBeTrue();
    });

    it('a sign-in is a new session: work that started before it (even as a guest) is stale', () => {
      const before = service.currentSessionEpoch();

      service.storeTokens({ accessToken: 'signed-in', expiresIn: 1800 });

      expect(service.isStaleEpoch(before)).toBeTrue();
      expect(service.storeRefreshedTokens({ accessToken: 'guest-answer' }, before)).toBeFalse();
      expect(service.getAccessToken()).toBe('signed-in');
    });

    it('renewing the token of the same session does not move the epoch (joined refreshes stay valid)', () => {
      service.storeTokens({ accessToken: 'signed-in', expiresIn: 1800 });
      const epoch = service.currentSessionEpoch();

      service.storeRefreshedTokens({ accessToken: 'renewed', expiresIn: 1800 }, epoch);
      service.setAccessToken('upgraded-by-mfa');

      expect(service.isStaleEpoch(epoch)).toBeFalse();
    });

    it('a response without an access token is not a sign-in and moves nothing', () => {
      const epoch = service.currentSessionEpoch();

      service.storeTokens({});

      expect(service.isStaleEpoch(epoch)).toBeFalse();
      expect(service.getAccessToken()).toBeNull();
    });
  });
});
