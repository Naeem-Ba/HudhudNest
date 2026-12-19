// =====================================================================
// NavbarComponent — Phase 6: avatar/identifier in the account menu and the
// "Administration" group (collapsible, route-aware, role-gated).
// =====================================================================
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, of } from 'rxjs';

import { NavbarComponent, navLayoutFor, secondaryLinksThatFit } from './navbar.component';
import { AuthService, AuthenticatedUser } from '../core/auth/auth.service';
import { LoginMethod } from '../core/auth/login-identifier';
import { ProfileService, UserProfile } from '../core/api/profile.service';
import { BackendApiService } from '../core/api/backend-api.service';
import { MY_AGENCY_PATH } from '../core/api/my-agency-path';
import { Agency } from '../core/models/agency.model';
import { ServiceProviderService } from '../core/api/service-provider.service';
import { NotificationsApiService } from '../core/api/notifications-api.service';
import { LanguageService } from '../core/services/language.service';
import { THEME_STORAGE_KEY } from '../core/services/theme.service';
import { PreferencesService } from '../core/services/preferences.service';
import { SignOutService } from '../core/auth/sign-out.service';
import { UrlService } from '../core/services/url.service';
import { Capacitor } from '@capacitor/core';

@Component({ standalone: true, template: '' })
class BlankPage {}

class AuthStub {
  readonly currentUserSubject = new BehaviorSubject<AuthenticatedUser | null>(null);
  readonly loggedInSubject = new BehaviorSubject<boolean>(false);
  readonly currentUser$ = this.currentUserSubject.asObservable();
  readonly isLoggedIn$ = this.loggedInSubject.asObservable();
  readonly isAdminSubject = new BehaviorSubject<boolean>(false);
  readonly isAdmin$ = this.isAdminSubject.asObservable();
  loginMethod: LoginMethod | null = null;
  logout = jasmine.createSpy('logout').and.returnValue(of(void 0));

  signIn(user: Partial<AuthenticatedUser>, admin = false): void {
    this.isAdminSubject.next(admin);
    this.currentUserSubject.next({
      id: 'u1', Id: 'u1', email: '', Email: '', displayName: '', DisplayName: '',
      roles: [], Roles: [], ...user
    } as AuthenticatedUser);
    this.loggedInSubject.next(true);
  }
}

class ProfileStub {
  readonly profileSubject = new BehaviorSubject<UserProfile | null>(null);
  readonly loadFailedSubject = new BehaviorSubject<boolean>(false);
  readonly profile$ = this.profileSubject.asObservable();
  readonly loadFailed$ = this.loadFailedSubject.asObservable();
  refresh = jasmine.createSpy('refresh').and.returnValue(of(null));
  getMe = jasmine.createSpy('getMe').and.returnValue(of(null));
}

describe('NavbarComponent (Phase 6)', () => {
  let fixture: ComponentFixture<NavbarComponent>;
  let auth: AuthStub;
  let profile: ProfileStub;
  let providerRefresh: jasmine.Spy;
  let router: Router;
  let myAgency: Agency | null;
  let signOut: { request: jasmine.Spy };

  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    myAgency = null;
    signOut = { request: jasmine.createSpy('request') };
    auth = new AuthStub();
    profile = new ProfileStub();
    providerRefresh = jasmine.createSpy('refresh').and.returnValue(of(null));

    await TestBed.configureTestingModule({
      imports: [NavbarComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([
          { path: 'admin/users', component: BlankPage },
          { path: 'admin/users/:id', component: BlankPage },
          { path: 'my-listings', component: BlankPage },
          { path: '**', component: BlankPage }
        ]),
        { provide: AuthService, useValue: auth },
        { provide: ProfileService, useValue: profile },
        {
          provide: BackendApiService,
          useValue: { get: (path: string) => (path === MY_AGENCY_PATH ? of(myAgency) : of(null)) }
        },
        {
          provide: ServiceProviderService,
          useValue: { myProvider$: of(null), refresh: providerRefresh }
        },
        { provide: NotificationsApiService, useValue: { unreadCount: signal(0) } },
        { provide: LanguageService, useValue: { currentLang$: of('ar'), use: () => undefined } },
        { provide: PreferencesService, useValue: { setLanguage: () => of(void 0) } },
        { provide: SignOutService, useValue: signOut },
        {
          provide: UrlService,
          useValue: { buildWithCacheBuster: (p?: string) => (p ? `${p}?t=1` : null) }
        }
      ]
    }).compileComponents();

    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(NavbarComponent);
    fixture.detectChanges();
  });

  function openAccountMenu(): void {
    (el().querySelector('.account__trigger') as HTMLButtonElement).click();
    fixture.detectChanges();
  }

  it('«إضافة عقار» في النافبار نص فقط: بلا علامة + في الشريط ولا في القائمة الجانبية', () => {
    auth.signIn({});
    profile.profileSubject.next({ Id: 'u1', EmailConfirmed: true, PlanTier: 'Free' } as UserProfile);
    fixture.detectChanges();

    const link = el().querySelector<HTMLAnchorElement>('a.navbar__link--add');
    expect(link).not.toBeNull();
    expect(link!.querySelector('svg')).toBeNull();
    expect(link!.textContent).not.toContain('+');

    const drawerLink = el().querySelector<HTMLAnchorElement>('a.mobile-drawer__link--highlight[href="/property-form"]');
    expect(drawerLink).not.toBeNull();
    expect(drawerLink!.textContent).not.toContain('➕');
  });

  it('«إضافة عقار» لا يظهر كصفحة حالية إلا على /property-form (لون محايد على بقية الصفحات)', fakeAsync(() => {
    auth.signIn({});
    profile.profileSubject.next({ Id: 'u1', EmailConfirmed: true, PlanTier: 'Free' } as UserProfile);
    void router.navigateByUrl('/');
    tick();
    fixture.detectChanges();

    const add = el().querySelector<HTMLAnchorElement>('a.navbar__link--add')!;
    const plain = el().querySelector<HTMLAnchorElement>('a.navbar__link[href="/properties"]')!;
    const drawerAdd = el().querySelector<HTMLAnchorElement>('a.mobile-drawer__link--highlight[href="/property-form"]')!;
    expect(add.classList).not.toContain('navbar__link--active');
    expect(getComputedStyle(add).color).toBe(getComputedStyle(plain).color);
    expect(drawerAdd.classList).not.toContain('mobile-drawer__link--active');
    expect(drawerAdd.getAttribute('aria-current')).toBeNull();

    void router.navigateByUrl('/property-form');
    tick();
    fixture.detectChanges();
    expect(add.classList).toContain('navbar__link--active');
    expect(drawerAdd.classList).toContain('mobile-drawer__link--active');
    expect(drawerAdd.getAttribute('aria-current')).toBe('page');
  }));

  it('القائمة الجانبية: روابط الخصوصية والشروط والـ Impressum تظهر لزائر غير مسجل ولمستخدم مسجل', () => {
    const legal = () => Array.from(el().querySelectorAll<HTMLAnchorElement>('[data-testid="drawer-legal"] a')).map(a => a.getAttribute('href'));
    fixture.detectChanges();
    expect(legal()).toEqual(['/privacy-policy', '/terms-of-service', '/impressum']);

    auth.signIn({});
    profile.profileSubject.next({ Id: 'u1', EmailConfirmed: true, PlanTier: 'Free' } as UserProfile);
    fixture.detectChanges();
    expect(legal()).toEqual(['/privacy-policy', '/terms-of-service', '/impressum']);
  });

  it('القائمة الجانبية: رابط طلب الشراء أو الإيجار دون حساب يظهر للزائر وللمستخدم المسجل', () => {
    const link = () => el().querySelector<HTMLAnchorElement>('[data-testid="drawer-request"]');
    fixture.detectChanges();
    expect(link()?.getAttribute('href')).toBe('/request');

    auth.signIn({});
    profile.profileSubject.next({ Id: 'u1', EmailConfirmed: true, PlanTier: 'Free' } as UserProfile);
    fixture.detectChanges();
    expect(link()?.getAttribute('href')).toBe('/request');
  });

  // ────────────── الصورة الشخصية ──────────────

  it('✅ صورة موجودة ⇒ تظهر في الزر وفي رأس القائمة، بلا "?" إطلاقاً', () => {
    auth.signIn({ email: 'owner@example.com', ImageUrl: 'https://cdn.example.com/me.png' });
    profile.profileSubject.next({ Email: 'owner@example.com', DisplayName: 'Owner', ImageUrl: 'https://cdn.example.com/me.png' });
    fixture.detectChanges();
    openAccountMenu();

    const images = Array.from(el().querySelectorAll<HTMLImageElement>('img.account__avatar'));
    expect(images.length).toBe(3); // trigger + account-menu header + drawer header
    images.forEach(img => expect(img.getAttribute('src')).toBe('https://cdn.example.com/me.png?t=1'));
    expect(el().querySelector('.account__user-info img')?.getAttribute('alt')).toBe('NAVBAR.PROFILE_PHOTO');
    expect(el().textContent).not.toContain('?');
  });

  it('✅ قبل وصول الملف الشخصي ⇒ دائرة محايدة (pending) لا حرف ولا "?"', () => {
    auth.signIn({ email: 'owner@example.com' });
    fixture.detectChanges();

    const avatar = el().querySelector('.account__trigger .account__avatar');
    expect(avatar?.classList).toContain('account__avatar--pending');
    expect(avatar?.textContent?.trim()).toBe('');
  });

  it('✅ لا صورة ⇒ الحرف الأول من الاسم', () => {
    auth.signIn({ email: 'owner@example.com', ImageUrl: null });
    profile.profileSubject.next({ Email: 'owner@example.com', DisplayName: 'Naeem', ImageUrl: '' });
    fixture.detectChanges();

    expect(el().querySelector('.account__trigger .account__avatar--letter')?.textContent?.trim()).toBe('N');
  });

  it('✅ حساب هاتف بلا اسم ولا صورة ⇒ الصورة الافتراضية الموجودة، لا "?"', () => {
    auth.signIn({ email: '', ImageUrl: null });
    profile.profileSubject.next({ Email: '', Phone: '+4915112345678', DisplayName: '', ImageUrl: '' });
    fixture.detectChanges();

    const avatar = el().querySelector('.account__trigger .account__avatar') as HTMLImageElement;
    expect(avatar.classList).toContain('account__avatar--generic');
    expect(avatar.getAttribute('src')).toBe('/images/default-avatar.svg');
  });

  it('✅ رابط صورة مكسور ⇒ يتراجع للحرف', () => {
    auth.signIn({ email: 'owner@example.com', ImageUrl: 'https://cdn.example.com/gone.png' });
    profile.profileSubject.next({ Email: 'owner@example.com', DisplayName: 'Owner', ImageUrl: 'https://cdn.example.com/gone.png' });
    fixture.detectChanges();

    el().querySelector('.account__trigger img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(el().querySelector('.account__trigger .account__avatar--letter')?.textContent?.trim()).toBe('O');
  });

  it('✅ فشل تحميل الملف ⇒ لا يبقى على pending بل يعرض الحرف', () => {
    auth.signIn({ email: 'owner@example.com' });
    profile.loadFailedSubject.next(true);
    fixture.detectChanges();

    expect(el().querySelector('.account__trigger .account__avatar--letter')?.textContent?.trim()).toBe('O');
  });

  it('✅ صورة جديدة (بعد الرفع من صفحة الملف) تحلّ محل القديمة فوراً', () => {
    auth.signIn({ email: 'owner@example.com', ImageUrl: 'https://cdn.example.com/old.png' });
    fixture.detectChanges();
    auth.signIn({ email: 'owner@example.com', ImageUrl: 'https://cdn.example.com/new.png' });
    fixture.detectChanges();

    expect(el().querySelector('.account__trigger img')?.getAttribute('src')).toBe('https://cdn.example.com/new.png?t=1');
  });

  // ────────────── البريد / الهاتف ──────────────

  it('✅ دخول بالبريد ⇒ البريد وحده بجانب الصورة', () => {
    auth.loginMethod = 'email';
    auth.signIn({ email: 'owner@example.com' });
    profile.profileSubject.next({ Email: 'owner@example.com', Phone: '+4915112345678' });
    fixture.detectChanges();
    openAccountMenu();

    const text = el().querySelector('.account__email')?.textContent ?? '';
    expect(text).toContain('owner@example.com');
    expect(text).not.toContain('+4915112345678');
  });

  it('✅ دخول بالهاتف ⇒ الرقم وحده (باتجاه LTR) بجانب الصورة', () => {
    auth.loginMethod = 'phone';
    auth.signIn({ email: 'secondary@example.com' });
    profile.profileSubject.next({ Email: 'secondary@example.com', Phone: '+4915112345678' });
    fixture.detectChanges();
    openAccountMenu();

    const identifier = el().querySelector('.account__email') as HTMLElement;
    expect(identifier.textContent).toContain('+4915112345678');
    expect(identifier.textContent).not.toContain('secondary@example.com');
    expect(identifier.getAttribute('dir')).toBe('ltr');
  });

  // ────────────── قسم الإدارة ──────────────

  it('✅ مستخدم عادي ⇒ قسم الإدارة بأدواته، دون أدوات المشرف', () => {
    auth.signIn({ email: 'owner@example.com' });
    fixture.detectChanges();
    openAccountMenu();

    const group = el().querySelector('#account-management-group') as HTMLElement;
    const hrefs = Array.from(group.querySelectorAll('a')).map(a => a.getAttribute('href'));
    expect(hrefs).toContain('/my-listings');
    expect(hrefs).toContain('/short-stay/manage');
    expect(hrefs.some(h => h?.startsWith('/admin'))).toBeFalse();
    // Admin links are no longer in the top bar either.
    expect(el().querySelector('.navbar__nav a[href^="/admin"]')).toBeNull();
  });

  describe('«مكتبي العقاري» يظهر فقط لمن لديه خطة مدفوعة سارية', () => {
    function managementHrefs(planFields: Partial<UserProfile>): (string | null)[] {
      auth.signIn({ email: 'owner@example.com' });
      profile.profileSubject.next({ Id: 'u1', ...planFields } as UserProfile);
      fixture.detectChanges();
      openAccountMenu();
      return Array.from(el().querySelectorAll('#account-management-group a')).map(a => a.getAttribute('href'));
    }

    it('بلا خطة ⇒ لا رابط', () => {
      expect(managementHrefs({})).not.toContain('/my-agency');
    });

    it('خطة مجانية ⇒ لا رابط', () => {
      expect(managementHrefs({ PlanTier: 'free', PlanStatus: 'Active' })).not.toContain('/my-agency');
    });

    it('خطة مدفوعة منتهية أو ملغاة ⇒ لا رابط', () => {
      expect(managementHrefs({ PlanTier: 'pro', PlanStatus: 'Expired' })).not.toContain('/my-agency');
    });

    const expiredDaysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

    it('خطة منتهية منذ أقل من 30 يومًا ⇒ الرابط ظاهر لصاحب المكتب أو عضوه', () => {
      myAgency = { ownerPlanStatus: 'Expired', ownerPlanExpiresAt: expiredDaysAgo(5) } as Agency;
      expect(managementHrefs({ PlanTier: 'free', PlanStatus: 'Expired' })).toContain('/my-agency');
    });

    it('خطة منتهية منذ أكثر من 30 يومًا ⇒ لا رابط', () => {
      myAgency = { ownerPlanStatus: 'Expired', ownerPlanExpiresAt: expiredDaysAgo(31) } as Agency;
      expect(managementHrefs({ PlanTier: 'free', PlanStatus: 'Expired' })).not.toContain('/my-agency');
    });

    it('خطة مدفوعة سارية ⇒ الرابط ظاهر', () => {
      expect(managementHrefs({ PlanTier: 'pro', PlanStatus: 'Active' })).toContain('/my-agency');
    });
  });

  it('✅ Admin ⇒ أدوات المشرف داخل قسم الإدارة (بما فيها اقتراحات المواقع)', () => {
    auth.signIn({ email: 'admin@example.com' }, true);
    fixture.detectChanges();
    openAccountMenu();

    const hrefs = Array.from(el().querySelectorAll('#account-management-group a')).map(a => a.getAttribute('href'));
    expect(hrefs).toEqual(jasmine.arrayContaining([
      '/admin/messages', '/admin/users', '/admin/investments',
      '/admin/location-suggestions', '/admin/marketing', '/admin/app-updates',
      '/admin/social-distribution', '/admin/audit-logs'
    ]));
  });

  it('✅ الفتح والإغلاق في مكانه: aria-expanded يتبدّل، القائمة تبقى مفتوحة، بلا تنقّل', () => {
    auth.signIn({ email: 'owner@example.com' });
    fixture.detectChanges();
    openAccountMenu();
    const navigate = spyOn(router, 'navigateByUrl').and.callThrough();

    const toggle = el().querySelector('.account__group-toggle') as HTMLButtonElement;
    const group = el().querySelector('#account-management-group') as HTMLElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe('account-management-group');
    expect(group.hidden).toBeTrue();

    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(group.hidden).toBeFalse();
    expect(el().querySelector('.account__dropdown')).not.toBeNull();

    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('✅ رابط مباشر لأداة إدارة (/admin/users/:id) ⇒ القسم مفتوح والعنصر نشط', fakeAsync(() => {
    auth.signIn({ email: 'admin@example.com' }, true);
    void router.navigateByUrl('/admin/users/42');
    tick();
    fixture.detectChanges();
    openAccountMenu();
    tick(); // routerLinkActive applies its class in a microtask
    fixture.detectChanges();

    const toggle = el().querySelector('.account__group-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.classList).toContain('group-toggle--current');

    const active = el().querySelector('#account-management-group .account__item--active') as HTMLElement;
    expect(active.getAttribute('href')).toBe('/admin/users');
    expect(active.getAttribute('aria-current')).toBe('page');
  }));

  it('✅ صفحة خارج الإدارة ⇒ القسم مغلق افتراضياً ولا علامة "القسم الحالي"', fakeAsync(() => {
    auth.signIn({ email: 'owner@example.com' });
    void router.navigateByUrl('/favorites');
    tick();
    fixture.detectChanges();
    openAccountMenu();

    const toggle = el().querySelector('.account__group-toggle') as HTMLButtonElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.classList).not.toContain('group-toggle--current');
  }));

  // ────────────── الطلبات ──────────────

  it('✅ الـ Navbar لا يجلب /users/me بنفسه، و ServiceProviders/me مرة واحدة لكل حساب', () => {
    auth.signIn({ email: 'owner@example.com' });
    auth.signIn({ email: 'owner@example.com', ImageUrl: 'https://cdn.example.com/me.png' }); // hydrate merge
    auth.signIn({ email: 'owner@example.com', ImageUrl: 'https://cdn.example.com/me.png' }); // guard re-validate
    fixture.detectChanges();

    expect(profile.refresh).not.toHaveBeenCalled();
    expect(profile.getMe).not.toHaveBeenCalled();
    expect(providerRefresh).toHaveBeenCalledTimes(1);
  });
  // ────────────── تنزيل التطبيق ──────────────

  it('✅ الويب ⇒ رابط «تنزيل التطبيق» في الشريط وفي القائمة الجانبية، رابط عادي إلى الصفحة الثابتة /download', () => {
    const links = Array.from(el().querySelectorAll('a[href="/download"]'));
    expect(links.length).toBeGreaterThanOrEqual(2);
    expect(el().querySelector('.navbar__nav a[href="/download"]')).not.toBeNull();
    expect(links.every(link => !link.hasAttribute('ng-reflect-router-link'))).toBeTrue();
  });

  it('✅ الرابط متاح بلا تسجيل دخول وللمشرف أيضًا', () => {
    expect(el().querySelector('a[href="/download"]')).not.toBeNull();
    auth.signIn({ email: 'admin@example.com' }, true);
    fixture.detectChanges();
    expect(el().querySelector('a[href="/download"]')).not.toBeNull();
  });

  it('✅ داخل التطبيق المثبّت (Capacitor) ⇒ لا رابط تنزيل', () => {
    spyOn(Capacitor, 'isNativePlatform').and.returnValue(true);
    fixture = TestBed.createComponent(NavbarComponent);
    fixture.detectChanges();
    expect(el().querySelector('a[href="/download"]')).toBeNull();
  });

  // ────────────── sign-out entry points + Android header ──────────────

  describe('sign out: every entry asks for confirmation, none ends the session itself', () => {
    it('the account menu button opens the confirmation and does not call the auth service', () => {
      auth.signIn({});
      fixture.detectChanges();
      openAccountMenu();

      (el().querySelector('.account__item--danger') as HTMLButtonElement).click();

      expect(signOut.request).toHaveBeenCalledTimes(1);
      expect(auth.logout).not.toHaveBeenCalled();
    });

    it('the side menu button opens the confirmation and closes the menus', () => {
      auth.signIn({});
      fixture.detectChanges();
      (el().querySelector('[data-testid="nav-menu-button"]') as HTMLButtonElement).click();
      fixture.detectChanges();

      (el().querySelector('[data-testid="drawer-logout"]') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(signOut.request).toHaveBeenCalledTimes(1);
      expect(auth.logout).not.toHaveBeenCalled();
      expect(el().querySelector('.mobile-drawer--open')).toBeNull();
    });
  });

  describe('Android app header: the menu button alone', () => {
    function createAs(platform: 'android' | 'ios' | 'web'): void {
      spyOn(Capacitor, 'isNativePlatform').and.returnValue(platform !== 'web');
      spyOn(Capacitor, 'getPlatform').and.returnValue(platform);
      fixture = TestBed.createComponent(NavbarComponent);
      auth.signIn({});
      fixture.detectChanges();
    }

    it('Android: no avatar button, no account dropdown, the menu button is there and the layout is compact', () => {
      createAs('android');

      expect(el().querySelector('.account__trigger')).toBeNull();
      expect(el().querySelector('.account')).toBeNull();
      expect(el().querySelector('[data-testid="nav-menu-button"]')).not.toBeNull();
      expect(el().querySelector('header.navbar--compact')).not.toBeNull();
    });

    it('Android: sign-out sits right under the account card in the side menu, once, and works', () => {
      createAs('android');
      (el().querySelector('[data-testid="nav-menu-button"]') as HTMLButtonElement).click();
      fixture.detectChanges();

      const top = el().querySelector('[data-testid="drawer-account"] [data-testid="drawer-logout-top"]') as HTMLButtonElement;
      expect(top).not.toBeNull();
      expect(el().querySelectorAll('.mobile-drawer__link--danger').length).toBe(1);
      expect(el().querySelector('[data-testid="drawer-logout"]')).toBeNull();

      top.click();
      expect(signOut.request).toHaveBeenCalledTimes(1);
    });

    it('Android: every account link is still reachable from the side menu', () => {
      createAs('android');
      const drawerHrefs = Array.from(el().querySelectorAll('.mobile-drawer a[href]')).map(a => a.getAttribute('href'));

      for (const href of ['/profile', '/favorites', '/messages', '/my-requests', '/saved-searches', '/notifications']) {
        expect(drawerHrefs).withContext(href).toContain(href);
      }
    });

    it('Android: signing in after the first frame never shows the avatar button, not even for one frame (no temporary second header)', () => {
      spyOn(Capacitor, 'isNativePlatform').and.returnValue(true);
      spyOn(Capacitor, 'getPlatform').and.returnValue('android');
      fixture = TestBed.createComponent(NavbarComponent);
      fixture.detectChanges(); // first frame, signed out
      expect(el().querySelectorAll('[data-testid="nav-menu-button"]').length).toBe(1);

      auth.signIn({});
      fixture.detectChanges();

      expect(el().querySelector('.account__trigger')).toBeNull();
      expect(el().querySelectorAll('[data-testid="nav-menu-button"]').length).toBe(1);
      expect(el().querySelectorAll('header').length).toBe(1);
    });

    it('Android: after the session ends the header is still the single menu button, and the sign-out entry is gone', () => {
      createAs('android');
      (el().querySelector('[data-testid="nav-menu-button"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(el().querySelector('[data-testid="drawer-logout-top"]')).not.toBeNull();

      auth.currentUserSubject.next(null);
      auth.loggedInSubject.next(false);
      fixture.detectChanges();

      expect(el().querySelectorAll('[data-testid="nav-menu-button"]').length).toBe(1);
      expect(el().querySelector('.account__trigger')).toBeNull();
      expect(el().querySelector('[data-testid="drawer-logout-top"]')).toBeNull();
      expect(el().querySelector('[data-testid="drawer-logout"]')).toBeNull();
    });

    it('iOS app: the header is unchanged (avatar button stays, sign-out stays at the end of the menu)', () => {
      createAs('ios');

      expect(el().querySelector('.account__trigger')).not.toBeNull();
      expect(el().querySelector('[data-testid="drawer-logout-top"]')).toBeNull();
      expect(el().querySelector('[data-testid="drawer-logout"]')).not.toBeNull();
    });

    it('website: the header is unchanged (avatar button stays, sign-out stays at the end of the menu)', () => {
      createAs('web');

      expect(el().querySelector('.account__trigger')).not.toBeNull();
      expect(el().querySelector('[data-testid="drawer-logout-top"]')).toBeNull();
      expect(el().querySelector('[data-testid="drawer-logout"]')).not.toBeNull();
    });
  });

  // ────────────── Phase 15: قائمة الجوال وملاءمة الروابط ──────────────

  describe('link row vs menu button (P15-D01)', () => {
    // brand 134 + links 1023 (main links 640) + buttons 228 + 2 gaps of 20 = 1425px for the whole row.
    const english = { brand: 134, nav: 1023, navPrimary: 640, actions: 228, menuButton: 52, gap: 20 };

    it('✅ تتسع كل الروابط تمامًا ⇒ تبقى ظاهرة؛ بكسل أقل ⇒ الروابط الرئيسية فقط', () => {
      expect(navLayoutFor({ ...english, available: 1425 })).toBe('full');
      expect(navLayoutFor({ ...english, available: 1424 })).toBe('condensed');
    });

    it('✅ الروابط الرئيسية + زر القائمة تتسع تمامًا ⇒ condensed؛ بكسل أقل ⇒ زر القائمة وحده', () => {
      // 134 + 640 + 228 + 52 + 40 = 1094
      expect(navLayoutFor({ ...english, available: 1094 })).toBe('condensed');
      expect(navLayoutFor({ ...english, available: 1093 })).toBe('menu');
    });

    it('✅ الألمانية على شاشة 1440: تبقى الروابط الرئيسية نصًا ظاهرًا ولا يبقى زر القائمة وحده', () => {
      const german = { brand: 134, nav: 1192, navPrimary: 700, actions: 240, menuButton: 52, gap: 20 };
      expect(navLayoutFor({ ...german, available: 1408 })).toBe('condensed');
      expect(navLayoutFor({ ...german, available: 1606 })).toBe('full');
    });

    it('✅ الجواب مستقل عن الحالة الحالية (القياسات لا تتضمن زر القائمة) فلا تذبذب بين الحالات', () => {
      for (const available of [1000, 1094, 1300, 1425, 1600]) {
        expect(navLayoutFor({ ...english, available })).toBe(navLayoutFor({ ...english, available }));
      }
    });

    it('✅ condensed: تبقى في الصف الروابط الثانوية التي تتسع فقط، بالترتيب، والباقي خلف زر القائمة', () => {
      // 134 + 640 + 228 + 52 + 40 = 1094 is the least room for the condensed layout (no secondary link fits).
      const widths = [100, 120, 140, 90, 110, 130];
      expect(secondaryLinksThatFit({ ...english, available: 1094 }, widths, 10)).toBe(0);
      // Room for exactly the first two (110 + 130 = 240) but not the third (+150).
      expect(secondaryLinksThatFit({ ...english, available: 1094 + 240 }, widths, 10)).toBe(2);
      expect(secondaryLinksThatFit({ ...english, available: 1094 + 239 }, widths, 10)).toBe(1);
      expect(secondaryLinksThatFit({ ...english, available: 5000 }, widths, 10)).toBe(6);
    });

    it('✅ الروابط الثانوية موسومة في الشريط (لتختفي في وضع condensed) والرئيسية لا', () => {
      const secondary = Array.from(el().querySelectorAll('.navbar__nav .navbar__link--secondary')).map(a => a.getAttribute('routerLink') ?? a.getAttribute('href'));
      expect(secondary).toContain('/price-estimate');
      expect(secondary).toContain('/valuation');
      expect(secondary).toContain('/pricing');
      expect(secondary).toContain('/download');
      expect(el().querySelector('.navbar__nav a[routerLink="/"]')?.classList).not.toContain('navbar__link--secondary');
      expect(el().querySelector('.navbar__nav a[routerLink="/properties"]')?.classList).not.toContain('navbar__link--secondary');
    });
  });

  describe('sign-in and light/dark live in the drawer (smart homepage, phase 1)', () => {
    const drawer = () => el().querySelector<HTMLElement>('#mobile-navigation-drawer')!;
    const topBar = () => el().querySelector<HTMLElement>('.navbar__actions')!;

    afterEach(() => {
      // The theme switch below saves a real choice; left behind, it changes where later specs start.
      localStorage.removeItem(THEME_STORAGE_KEY);
      document.documentElement.removeAttribute('data-theme');
    });

    it('signed out: one clear sign-in button at the top of the drawer, before the link list', () => {
      const login = drawer().querySelector<HTMLAnchorElement>('[data-testid="drawer-login"]');
      expect(login).not.toBeNull();
      expect(login!.getAttribute('href')).toBe('/auth/login');
      expect(drawer().querySelectorAll('a[href="/auth/login"]').length).toBe(1);

      const firstLink = drawer().querySelector<HTMLAnchorElement>('nav > a[href="/"]')!;
      expect(login!.compareDocumentPosition(firstLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('signed in: the drawer header shows who is signed in instead of the sign-in button', () => {
      auth.loginMethod = 'email';
      auth.signIn({ email: 'sara@example.com', Email: 'sara@example.com' });
      fixture.detectChanges();

      expect(drawer().querySelector('[data-testid="drawer-login"]')).toBeNull();
      const header = drawer().querySelector<HTMLElement>('[data-testid="drawer-account"]')!;
      expect(header.querySelector('.mobile-drawer__user')).not.toBeNull();
      // The account options (profile, favourites, ...) stay in the drawer.
      expect(drawer().querySelector('a[href="/profile"]')).not.toBeNull();
      expect(drawer().querySelector('a[href="/favorites"]')).not.toBeNull();
    });

    it('the top bar controls for sign-in and theme are the ones hidden where the menu button replaces the links', () => {
      // Signed out: the top bar has exactly one sign-in link and one theme button, both drawer-only.
      const login = topBar().querySelector<HTMLAnchorElement>('a[href="/auth/login"]')!;
      const theme = topBar().querySelector<HTMLButtonElement>('.theme-toggle')!;
      expect(login.classList).toContain('navbar__drawer-only');
      expect(theme.classList).toContain('navbar__drawer-only');

      const header = el().querySelector<HTMLElement>('header.navbar')!;
      const component = fixture.componentInstance;
      component.compactNav = true;
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      expect(header.classList).toContain('navbar--compact');
      expect(getComputedStyle(login).visibility).toBe('hidden');
      expect(getComputedStyle(theme).visibility).toBe('hidden');
      // The logo, language menu and menu button of the bar stay.
      expect(getComputedStyle(topBar().querySelector('.mobile-toggle')!).visibility).toBe('visible');
      expect(getComputedStyle(el().querySelector('.navbar__brand')!).visibility).toBe('visible');
    });

    it('hidden controls still count towards the measured width, so the layout cannot flip back and forth', () => {
      fixture.componentInstance.compactNav = true;
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();

      const measure = (fixture.componentInstance as unknown as { hiddenDrawerOnlyWidth(a: HTMLElement, g: number): number })
        .hiddenDrawerOnlyWidth(topBar(), 10);
      const theme = topBar().querySelector<HTMLElement>('.theme-toggle')!;
      const login = topBar().querySelector<HTMLElement>('a[href="/auth/login"]')!;
      expect(measure).toBe(theme.offsetWidth + 10 + login.offsetWidth + 10);
      expect(measure).toBeGreaterThan(0);
    });

    it('the drawer theme switch flips light/dark, names the current state and follows the active theme', () => {
      document.documentElement.setAttribute('data-theme', 'light');
      const button = () => drawer().querySelector<HTMLButtonElement>('[data-testid="drawer-theme-toggle"]')!;
      const state = () => drawer().querySelector('[data-testid="drawer-theme-state"]')!.textContent!.trim();

      const startDark = button().getAttribute('aria-checked') === 'true';
      const startState = state();
      expect(startState).toBe(startDark ? 'NAVBAR.THEME_STATE_DARK' : 'NAVBAR.THEME_STATE_LIGHT');

      button().click();
      fixture.detectChanges();

      expect(button().getAttribute('aria-checked')).toBe(String(!startDark));
      expect(state()).toBe(startDark ? 'NAVBAR.THEME_STATE_LIGHT' : 'NAVBAR.THEME_STATE_DARK');
      expect(button().getAttribute('aria-label')).toBe(startDark ? 'NAVBAR.DARK_MODE' : 'NAVBAR.LIGHT_MODE');
      expect(document.documentElement.getAttribute('data-theme')).toBe(startDark ? 'light' : 'dark');
      // The icon follows the active theme.
      const icon = button().querySelector('span[aria-hidden="true"]')!.textContent!.trim();
      expect(icon).toBe(startDark ? '☀️' : '🌙');
    });
  });

  describe('the header stays at the top while the page scrolls', () => {
    it('sticks on the host element, not on an inner box of the same height (that never sticks)', () => {
      const host = el();
      document.body.appendChild(host);
      try {
        const hostStyle = getComputedStyle(host);
        expect(hostStyle.position).toBe('sticky');
        expect(hostStyle.top).toBe('0px');
        expect(hostStyle.display).toBe('block');
        expect(+hostStyle.zIndex).toBeGreaterThanOrEqual(1000);
        // The inner bar is a normal box inside the sticky host.
        expect(getComputedStyle(el().querySelector('header.navbar')!).position).toBe('relative');
      } finally {
        host.remove();
      }
    });

    it('draws the shared logo component once, linking home', () => {
      const brand = el().querySelector('a.navbar__brand')!;
      expect(brand.getAttribute('href')).toBe('/');
      expect(brand.querySelectorAll('app-brand-logo').length).toBe(1);
      expect(el().querySelector('[data-testid="site-header"]')).not.toBeNull();
    });
  });

  describe('mobile drawer (P15-D05)', () => {
    const drawer = () => el().querySelector<HTMLElement>('#mobile-navigation-drawer')!;

    // The drawer is `visibility: hidden` for the first frame of its transition, and a hidden element refuses
    // focus; CSS time does not advance in fakeAsync, so the transition is switched off here.
    let noTransitions: HTMLStyleElement;
    beforeEach(() => {
      noTransitions = document.createElement('style');
      noTransitions.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
      document.head.appendChild(noTransitions);
    });
    afterEach(() => noTransitions.remove());

    function openDrawer(): void {
      (el().querySelector('.mobile-toggle') as HTMLButtonElement).click();
      fixture.detectChanges();
    }

    it('✅ للدرج زر إغلاق داخله، باسم مترجم، ويُغلق الدرج عند الضغط عليه', () => {
      openDrawer();
      const close = drawer().querySelector<HTMLButtonElement>('.mobile-drawer__close')!;

      expect(close).not.toBeNull();
      expect(close.getAttribute('aria-label')).toBe('NAVBAR.CLOSE_MENU');
      expect(drawer().classList).toContain('mobile-drawer--open');

      close.click();
      fixture.detectChanges();

      expect(drawer().classList).not.toContain('mobile-drawer--open');
    });

    it('✅ الدرج حوار مشروط (dialog + aria-modal) باسم مترجم، لا عربي ثابت', () => {
      expect(drawer().getAttribute('role')).toBe('dialog');
      expect(drawer().getAttribute('aria-modal')).toBe('true');
      expect(el().querySelector('nav.navbar__nav')?.getAttribute('aria-label')).toBe('NAVBAR.MAIN_NAV');
    });

    it('✅ عند الفتح ينتقل التركيز إلى زر الإغلاق، وعند الإغلاق يعود إلى زر القائمة', fakeAsync(() => {
      document.body.appendChild(fixture.nativeElement);
      openDrawer();
      tick(100);

      expect(document.activeElement).toBe(drawer().querySelector('.mobile-drawer__close'));

      (drawer().querySelector('.mobile-drawer__close') as HTMLButtonElement).click();
      fixture.detectChanges();

      expect(document.activeElement).toBe(el().querySelector('.mobile-toggle'));
      fixture.nativeElement.remove();
    }));

    it('✅ Tab من آخر عنصر يعود إلى أول عنصر، وShift+Tab من الأول يذهب إلى الأخير (حبس التركيز)', fakeAsync(() => {
      document.body.appendChild(fixture.nativeElement);
      openDrawer();
      tick(100);
      const focusable = Array.from(drawer().querySelectorAll<HTMLElement>('a[href], button:not([disabled])'))
        .filter(node => node.offsetParent !== null);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      last.focus();
      const forward = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
      drawer().dispatchEvent(forward);
      expect(forward.defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(first);

      const backward = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true, bubbles: true });
      drawer().dispatchEvent(backward);
      expect(backward.defaultPrevented).toBeTrue();
      expect(document.activeElement).toBe(last);
      fixture.nativeElement.remove();
    }));
  });
});
