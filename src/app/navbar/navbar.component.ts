import {
  ChangeDetectionStrategy,
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnInit,
  ViewChild,
  inject
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { NavigationEnd, NavigationStart, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, catchError, combineLatest, debounceTime, distinctUntilChanged, filter, fromEvent, map, of, switchMap } from 'rxjs';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AuthService, AuthenticatedUser } from '../core/auth/auth.service';
import { LoginIdentifier, resolveLoginIdentifier } from '../core/auth/login-identifier';
import { LanguageService } from '../core/services/language.service';
import { PreferencesService } from '../core/services/preferences.service';
import { ToastService } from '../shared/services/toast.service';
import { UrlService } from '../core/services/url.service';
import { BrandLogoComponent } from '../shared/ui/brand-logo.component';
import { OverlayBackHandlerService } from '../core/services/overlay-back-handler.service';
import { ScrollLockService } from '../core/services/scroll-lock.service';
import { ThemeService } from '../core/services/theme.service';
import { isNativeAndroid, isNativeApp } from '../core/native/is-native-app';
import { SignOutService } from '../core/auth/sign-out.service';
import { NotificationsApiService } from '../core/api/notifications-api.service';
import { ProfileService, UserProfile, hasActivePaidPlan, isEligibleForListing } from '../core/api/profile.service';
import { ServiceProviderService } from '../core/api/service-provider.service';
import { BackendApiService } from '../core/api/backend-api.service';
import { MY_AGENCY_PATH } from '../core/api/my-agency-path';
import { Agency } from '../core/models/agency.model';
import { agencyGrace } from '../core/api/agency-grace';

type AppLang = 'ar' | 'en' | 'de' | 'tr';

/**
 * pending — signed in, profile not loaded yet: a neutral circle instead of a letter
 *           that the real photo would replace a moment later (no "?" flash).
 * image   — the account's profile photo.
 * initial — no photo (or it failed to load): first letter of the name / e-mail.
 * generic — no photo and nothing to take a letter from (phone-only account without a
 *           name): the existing default-avatar illustration, never a "?".
 */
type AvatarState = 'pending' | 'image' | 'initial' | 'generic';

/**
 * Routes that belong to the "Administration" group of the account menu / drawer — used to
 * open the group automatically (and mark it) whenever the current URL is one of its tools,
 * including deep links and back/forward. Prefix match, so /admin/users/:id or
 * /properties/edit/:id (edited from "My listings") count too.
 */
const MANAGEMENT_ROUTE_PREFIXES = [
  '/my-listings',
  '/my-agency',
  '/properties/edit',
  '/short-stay/manage',
  '/provider',
  '/analytics',
  '/admin'
];

/** Widths (px) the navbar needs to decide how much of the link row it can show. */
export interface NavMeasure {
  /** Room inside the navbar. */
  available: number;
  brand: number;
  /** Natural width of the whole link row. */
  nav: number;
  /** Natural width of the main links only (the ones kept when the row is shortened). */
  navPrimary: number;
  /** Width of the button group WITHOUT the menu button. */
  actions: number;
  /** Width the menu button adds to the button group (its own width plus the gap in front of it). */
  menuButton: number;
  /** Gap between brand, links and buttons. */
  gap: number;
}

/**
 * full      - every link is shown;
 * condensed - only the main links are shown, the rest are reached through the menu button;
 * menu      - no link fits: the menu button alone.
 */
export type NavLayout = 'full' | 'condensed' | 'menu';

/**
 * Independent of the layout currently shown (the measures exclude the menu button), so the answer cannot flip
 * back and forth. A layout is used only when brand + links + buttons (+ menu button) + the two gaps fit.
 */
export function navLayoutFor(m: NavMeasure): NavLayout {
  const fixed = m.brand + m.actions + 2 * m.gap;
  if (fixed + m.nav <= m.available) {
    return 'full';
  }
  if (fixed + m.menuButton + m.navPrimary <= m.available) {
    return 'condensed';
  }
  return 'menu';
}

/**
 * In the condensed layout: how many of the secondary links (in their order) still fit next to the main ones. The rest
 * stay behind the menu button. Same inputs as navLayoutFor, plus the natural widths of the secondary links and the gap
 * between links; it never returns more than there are links.
 */
export function secondaryLinksThatFit(m: NavMeasure, secondaryWidths: number[], navGap: number): number {
  let room = m.available - (m.brand + m.actions + 2 * m.gap + m.menuButton) - m.navPrimary;
  let count = 0;
  for (const width of secondaryWidths) {
    room -= navGap + width;
    if (room < 0) {
      break;
    }
    count++;
  }
  return count;
}

@Component({
  selector: 'app-navbar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    RouterLink,
    RouterLinkActive,
    TranslateModule,
    BrandLogoComponent
  ],
  templateUrl: './navbar.component.html',
  styleUrls: ['./navbar.component.scss']
})
export class NavbarComponent implements OnInit, AfterViewInit {
  /** يطابق $bp-tablet في _breakpoints.scss — نقطة الكسر التي يختفي عندها
   *  .mobile-toggle ويظهر .navbar__nav الثابت (navbar.component.scss). */
  private static readonly DESKTOP_BREAKPOINT_PX = 980;

  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly lang = inject(LanguageService);
  private readonly preferences = inject(PreferencesService);
  private readonly signOut = inject(SignOutService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly cd = inject(ChangeDetectorRef);
  private readonly urlService = inject(UrlService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly overlayBackHandler = inject(OverlayBackHandlerService);
  private readonly scrollLock = inject(ScrollLockService);
  readonly themeService = inject(ThemeService);
  // ✅ إضافة: جرس الإشعارات — العداد جاهز أصلاً بالخدمة (unreadCount signal
  // محدَّث لحظيًا عبر SignalR)، كان ينقصه فقط رابط بالواجهة يعرضه.
  readonly notificationsApi = inject(NotificationsApiService);
  private readonly profileService = inject(ProfileService);
  private readonly serviceProviderService = inject(ServiceProviderService);
  // GET /agencies/me directly instead of injecting AgenciesApiService: that service (about 3 kB with
  // its dependencies) would otherwise sit in the initial bundle for this one call (platform audit
  // 2026-11-18, HN-18). Same path constant as AgenciesApiService.getMine().
  private readonly backendApi = inject(BackendApiService);

  @ViewChild('accountRef')
  private accountRef?: ElementRef<HTMLElement>;

  @ViewChild('langRef')
  private langRef?: ElementRef<HTMLElement>;

  @ViewChild('mobileDrawerRef')
  private mobileDrawerRef?: ElementRef<HTMLElement>;

  @ViewChild('mobileToggleRef')
  private mobileToggleRef?: ElementRef<HTMLElement>;

  @ViewChild('innerRef')
  private innerRef?: ElementRef<HTMLElement>;

  @ViewChild('brandRef')
  private brandRef?: ElementRef<HTMLElement>;

  @ViewChild('navRef')
  private navRef?: ElementRef<HTMLElement>;

  @ViewChild('actionsRef')
  private actionsRef?: ElementRef<HTMLElement>;

  @ViewChild('drawerCloseRef')
  private drawerCloseRef?: ElementRef<HTMLElement>;

  /**
   * "Download the app" points at the static /download page (not an Angular route, see public/_redirects), so it is a
   * plain link that loads the page, and it is hidden inside the installed app where it would be pointless.
   */
  readonly showDownloadLink = !isNativeApp();

  /**
   * Inside the Android app the header carries the menu button alone: the avatar button and its dropdown are not drawn
   * and the compact layout is permanent, so every account action is in the side menu. The website and iOS are unchanged.
   */
  readonly androidApp = isNativeAndroid();

  readonly isLoggedIn$: Observable<boolean> = this.auth.isLoggedIn$;
  readonly isAdmin$: Observable<boolean> = this.auth.isAdmin$;

  /**
   * "Add property" stays hidden for a brand-new account until it has confirmed a way to
   * be reached AND picked a plan — mirrors CreatePropertyCommandHandler's gates exactly
   * (isEligibleForListing), so the link never promises something the backend will then
   * 403 on. Reappears the moment both are satisfied — see listing-eligibility.guard.ts
   * for the route-level version of the same check.
   */
  readonly canAddProperty$: Observable<boolean> = combineLatest([
    this.isLoggedIn$,
    this.profileService.profile$
  ]).pipe(map(([loggedIn, profile]) => loggedIn && isEligibleForListing(profile)));

  /**
   * "مكتبي العقاري" is shown only to an account whose paid plan is in force (product decision
   * 2026-11-07). Offices need a paid plan anyway, so a free account would only land on a page that
   * tells it to upgrade; the plan page stays reachable from the pricing link.
   */
  readonly showMyAgency$: Observable<boolean> = combineLatest([
    this.isLoggedIn$,
    this.profileService.profile$
  ]).pipe(
    distinctUntilChanged(
      ([l1, p1], [l2, p2]) => l1 === l2 && p1?.Id === p2?.Id && p1?.PlanTier === p2?.PlanTier && p1?.PlanStatus === p2?.PlanStatus
    ),
    switchMap(([loggedIn, profile]) => {
      if (!loggedIn || !profile) return of(false);
      if (hasActivePaidPlan(profile)) return of(true);
      // Plan ended: the link stays for 30 more days for the owner and the members of the office
      // (the owner's plan decides), so they can renew. Checked only for accounts without a paid plan.
      return this.backendApi.get<Agency | null>(MY_AGENCY_PATH).pipe(
        map(agency => agencyGrace(agency).active),
        catchError(() => of(false))
      );
    })
  );

  /**
   * "لوحة مزوّد الخدمة" — تظهر فقط لحساب لديه ملف ServiceProvider فعلي (ليس دور Identity؛
   * انظر provider-guard.ts لنفس التفرقة). myProvider$ يبدأ undefined (لم يُحمَّل بعد)
   * فيُقرأ كـ false هنا حتى يصل refresh() أدناه (مستدعى مرة واحدة لكل حساب مسجَّل دخوله
   * في ngOnInit).
   */
  readonly isProvider$: Observable<boolean> = combineLatest([
    this.isLoggedIn$,
    this.serviceProviderService.myProvider$
  ]).pipe(map(([loggedIn, provider]) => loggedIn && !!provider));

  dropdownOpen = false;
  langMenuOpen = false;
  mobileMenuOpen = false;

  /**
   * The links do not fit on one line next to the logo and the buttons, so the menu button takes their place.
   * Measured, not a fixed width: the same eight links need 895px in Arabic, 1023px in English and 1085px in German
   * (more when signed in), so no single breakpoint is right for all three. Below the 980px CSS breakpoint the menu
   * button is always used.
   */
  compactNav = isNativeAndroid();

  /**
   * Only the main links fit: the secondary ones (price estimate, valuation, pricing, contact, download) move to
   * the menu button, which is shown next to the main links. Without this step a German or Turkish visitor on a
   * normal desktop screen saw no link text at all, only the logo and the menu button.
   */
  condensedNav = false;

  currentLang: AppLang = 'ar';

  avatarState: AvatarState = 'pending';
  avatarInitial = '';
  loginIdentifier: LoginIdentifier | null = null;
  profileImageUrl = '';

  /** The "Administration" group — shared by the account menu and the mobile drawer. */
  managementOpen = false;
  /** Current URL is one of the group's tools (drives auto-open and the group marker). */
  managementRouteActive = false;

  /** Raw (un-busted) URL behind profileImageUrl, and whether that exact URL failed. */
  private rawImageUrl: string | null = null;
  private imageFailed = false;

  ngOnInit(): void {
    const unregisterBackHandler = this.overlayBackHandler.register(() => {
      if (!this.mobileMenuOpen) {
        return false;
      }

      this.closeMobileMenu();
      return true;
    });

    this.destroyRef.onDestroy(unregisterBackHandler);

    // شبكة أمان: أي تنقّل (بما فيه إعادة توجيه من Guard، أو زر رجوع
    // المتصفح) يغلق الـ Drawer ويرفع قفل التمرير، حتى لو لم يمرّ عبر رابط
    // داخل القائمة نفسها (كل روابط الـ Drawer تستدعي closeMobileMenu()
    // أصلاً — هذا يغطي الحالات التي لا تمر من هناك).
    this.router.events
      .pipe(
        filter((event): event is NavigationStart => event instanceof NavigationStart),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => {
        if (this.mobileMenuOpen) {
          this.closeMobileMenu();
        }
      });

    // شبكة أمان أخيرة: لو انهدم المكوّن (نادر جدًا — الـ Navbar جزء من
    // App Shell الدائم) وكان الـ Drawer مفتوحًا، لا يجب أن يبقى قفل
    // التمرير عالقًا على التطبيق بأكمله.
    this.destroyRef.onDestroy(() => {
      this.scrollLock.forceUnlockIfHeldBy(this.mobileMenuOpen);
    });

    // Edge case: تدوير جهاز قابل للطي (أو تكبير نافذة على لابتوب) أثناء فتح
    // الـ Drawer قد يعبر بالعرض فوق نقطة الكسر فيتحوّل .navbar__nav من
    // Overlay إلى شريط ثابت مرئي — لو بقي القفل قائمًا هنا فسيمنع تمرير
    // الصفحة فعليًا رغم عدم وجود Overlay يبرر ذلك. debounceTime لتفادي
    // إغلاق/فتح متكرر أثناء السحب المستمر لحواف نافذة المتصفح.
    fromEvent(window, 'resize')
      .pipe(debounceTime(150), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.mobileMenuOpen && !this.menuButtonShown()) {
          this.closeMobileMenu();
        }
      });

    this.lang.currentLang$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(rawLang => {
        this.applyLang(this.normalizeLang(rawLang));
      });

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(event => this.syncManagementWithRoute(event.urlAfterRedirects));
    this.syncManagementWithRoute(this.router.url);

    // Avatar + login identifier. AuthService.validateSession() already fetches
    // GET /users/me (hydrateProfile → profile$) on sign-in, reload and every guarded
    // navigation; the navbar used to fire its own profileService.refresh() on top of that
    // for every currentUser$ emission — two extra /users/me per page load and per guarded
    // navigation. It now only reads the shared state.
    combineLatest([
      this.auth.currentUser$,
      this.profileService.profile$,
      this.profileService.loadFailed$
    ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([user, profile, profileFailed]) => {
        if (!user) {
          this.resetUserUI();
        } else {
          this.applyUserUI(user, profile, profileFailed);
        }

        this.cd.markForCheck();
      });

    // isProvider$ — once per signed-in account, not on every currentUser$ emission
    // (refresh() resets myProvider$ to "unknown" first, so re-running it on each
    // navigation also made the provider link blink out and back).
    // 204 for non-providers is normal, not an error (see ServiceProviderService.getMine);
    // a real network failure just leaves the link hidden.
    this.auth.currentUser$
      .pipe(
        map(user => user?.id || null),
        distinctUntilChanged(),
        filter((id): id is string => !!id),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => {
        this.serviceProviderService.refresh().subscribe({ error: () => undefined });
      });
  }

  ngAfterViewInit(): void {
    this.updateCompactNav();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(() => this.updateCompactNav());
    for (const ref of [this.innerRef, this.brandRef, this.navRef, this.actionsRef]) {
      if (ref) {
        observer.observe(ref.nativeElement);
      }
    }
    this.destroyRef.onDestroy(() => observer.disconnect());

    // Web fonts change the text width after the first measurement.
    void document.fonts?.ready.then(() => this.updateCompactNav());
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    this.handleClickOutside(event);
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    this.closeAllMenus();
  }

  toggleTheme(): void {
    this.themeService.toggle();
  }

  toggleDropdown(event: Event): void {
    event.stopPropagation();
    this.dropdownOpen = !this.dropdownOpen;
    this.langMenuOpen = false;
    this.cd.markForCheck();
  }

  toggleLangMenu(event: Event): void {
    event.stopPropagation();
    this.langMenuOpen = !this.langMenuOpen;
    this.dropdownOpen = false;
    this.cd.markForCheck();
  }

  toggleMobileMenu(event: Event): void {
    event.stopPropagation();
    this.dropdownOpen = false;
    this.langMenuOpen = false;
    this.setMobileMenuOpen(!this.mobileMenuOpen);
  }

  changeLang(lang: AppLang): void {
    this.langMenuOpen = false;
    this.dropdownOpen = false;
    this.setMobileMenuOpen(false);

    // Saved to the account first when signed in (the language follows the person to every device);
    // the screen switches when that succeeds, via currentLang$ below. A guest switches at once.
    this.preferences.setLanguage(lang).subscribe({
      error: () => this.toast.error(this.translate.instant('PREFERENCES.SAVE_FAILED'))
    });

    this.cd.markForCheck();
  }

  closeAccountMenu(): void {
    this.dropdownOpen = false;
    this.cd.markForCheck();
  }

  closeMobileMenu(): void {
    this.setMobileMenuOpen(false);
  }

  /**
   * نقطة وحيدة تُحدِّث `mobileMenuOpen` وتقفل/تفكّ قفل تمرير الصفحة الخلفية
   * معًا — أي كود آخر يغيّر `mobileMenuOpen` مباشرة سيُفلت القفل عن التزامنه
   * مع حالة الـ Drawer الفعلية (Phase 15: لا تُغيّر حالة scroll lock من أكثر
   * من مكان). idempotent: استدعاؤها بنفس القيمة الحالية لا يزيد/ينقص العداد.
   */
  private setMobileMenuOpen(open: boolean): void {
    if (this.mobileMenuOpen === open) {
      return;
    }

    this.mobileMenuOpen = open;

    if (open) {
      this.scrollLock.lock();
      // The drawer is out of the tab order until it opens: move the keyboard / screen reader into it.
      // A beat later: while the drawer is still `visibility: hidden` (its first frame) the browser refuses focus.
      setTimeout(() => this.drawerCloseRef?.nativeElement.focus(), 60);
    } else {
      this.scrollLock.unlock();
      const drawer = this.mobileDrawerRef?.nativeElement;
      if (drawer?.contains(document.activeElement)) {
        this.mobileToggleRef?.nativeElement.focus();
      }
    }

    this.cd.markForCheck();
  }

  /** Keeps Tab / Shift+Tab inside the open drawer instead of walking through the page behind it. */
  onDrawerKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || !this.mobileMenuOpen) {
      return;
    }

    const drawer = this.mobileDrawerRef?.nativeElement;
    const focusable = drawer
      ? Array.from(drawer.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'))
          .filter(el => el.offsetParent !== null || el === document.activeElement)
      : [];
    if (focusable.length === 0) {
      return;
    }

    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /** True when the menu button (and not the link row) is what the visitor sees at this width. */
  private menuButtonShown(): boolean {
    return this.compactNav || this.condensedNav || window.innerWidth <= NavbarComponent.DESKTOP_BREAKPOINT_PX;
  }

  /**
   * Decides how much of the link row is shown. The links that are not shown stay in the layout (invisible, out
   * of the tab order), so every link keeps a measurable natural width in every state.
   */
  private updateCompactNav(): void {
    const inner = this.innerRef?.nativeElement;
    const brand = this.brandRef?.nativeElement;
    const nav = this.navRef?.nativeElement;
    const actions = this.actionsRef?.nativeElement;
    const toggle = this.mobileToggleRef?.nativeElement;
    if (!inner || !brand || !nav || !actions) {
      return;
    }

    if (this.androidApp) {
      // The Android app always uses the menu button (no avatar button, no link row), whatever the width.
      if (!this.compactNav || this.condensedNav) {
        this.compactNav = true;
        this.condensedNav = false;
        this.cd.markForCheck();
      }
      return;
    }

    if (window.innerWidth <= NavbarComponent.DESKTOP_BREAKPOINT_PX) {
      // The stylesheet already shows the menu button here, and the link row is display:none (not measurable).
      if (!this.compactNav || this.condensedNav) {
        this.compactNav = true;
        this.condensedNav = false;
        this.cd.markForCheck();
      }
      return;
    }

    const gap = parseFloat(getComputedStyle(inner).columnGap) || 0;
    const actionsGap = parseFloat(getComputedStyle(actions).columnGap) || 0;
    const navGap = parseFloat(getComputedStyle(nav).columnGap) || 0;

    // The menu button is part of the button group only while it is displayed; its width is remembered for
    // the states in which it is hidden.
    const toggleShown = !!toggle && toggle.offsetWidth > 0;
    if (toggleShown) {
      this.menuButtonWidth = toggle.offsetWidth + actionsGap;
    }

    const links = Array.from(nav.querySelectorAll<HTMLElement>('.navbar__link'));
    const rowWidth = (items: HTMLElement[]): number =>
      items.reduce((sum, link) => sum + link.offsetWidth, 0) + navGap * Math.max(0, items.length - 1);

    const secondary = links.filter(link => link.classList.contains('navbar__link--secondary'));
    const measure: NavMeasure = {
      available: inner.clientWidth,
      brand: brand.offsetWidth,
      nav: rowWidth(links),
      navPrimary: rowWidth(links.filter(link => !link.classList.contains('navbar__link--secondary'))),
      actions: actions.offsetWidth - (toggleShown ? this.menuButtonWidth : 0) + this.hiddenDrawerOnlyWidth(actions, actionsGap),
      menuButton: this.menuButtonWidth,
      gap
    };
    const layout = navLayoutFor(measure);

    // Condensed: keep as many secondary links in the row as fit (the free space used to stay empty); the others
    // remain reachable through the menu button.
    const shown = layout === 'condensed' ? secondaryLinksThatFit(measure, secondary.map(link => link.offsetWidth), navGap) : 0;
    secondary.forEach((link, index) => link.classList.toggle('navbar__link--kept', index < shown));

    const compact = layout === 'menu';
    const condensed = layout === 'condensed';
    if (compact !== this.compactNav || condensed !== this.condensedNav) {
      this.compactNav = compact;
      this.condensedNav = condensed;
      this.cd.markForCheck();
    }
  }

  /**
   * The sign-in button and the light/dark switch are hidden (out of the layout, still measurable) while the menu
   * button replaces the link row; their natural width, plus the gap in front of each, still counts as part of the
   * button group. Without it the compact layout would measure narrower than the layouts that show them, "condensed"
   * would look possible, showing them again would not fit, and the navbar would flip back and forth.
   */
  private hiddenDrawerOnlyWidth(actions: HTMLElement, actionsGap: number): number {
    return Array.from(actions.querySelectorAll<HTMLElement>('.navbar__drawer-only'))
      .filter(control => getComputedStyle(control).position === 'absolute')
      .reduce((sum, control) => sum + control.offsetWidth + actionsGap, 0);
  }

  /** Width of the menu button plus the gap in front of it (42px button + 10.4px gap until it is measured). */
  private menuButtonWidth = 52;

  /**
   * Every "Sign out" entry lands here: the menus close and the shared confirmation dialog opens (SignOutService owns
   * the rest). Nothing in this component ends the session.
   */
  logout(): void {
    this.closeAllMenus();
    this.signOut.request();
  }

  /** The photo URL exists but does not load (deleted, blocked, offline): stop using it. */
  useFallbackImage(): void {
    if (this.avatarState !== 'image') {
      return;
    }

    this.imageFailed = true;
    this.avatarState = this.avatarInitial ? 'initial' : 'generic';
    this.cd.markForCheck();
  }

  /** Opens/closes the group in place — no navigation, and the menu itself stays open. */
  toggleManagement(event: Event): void {
    event.stopPropagation();
    this.managementOpen = !this.managementOpen;
    this.cd.markForCheck();
  }

  private syncManagementWithRoute(url: string): void {
    const path = url.split(/[?#]/)[0] ?? '';
    this.managementRouteActive = MANAGEMENT_ROUTE_PREFIXES.some(
      prefix => path === prefix || path.startsWith(`${prefix}/`)
    );

    // Open (never force-close): the active tool must be visible when the menu is opened,
    // but a group the user opened by hand stays open while they move elsewhere.
    if (this.managementRouteActive) {
      this.managementOpen = true;
    }

    this.cd.markForCheck();
  }

  private applyUserUI(
    user: AuthenticatedUser,
    profile: UserProfile | null,
    profileFailed: boolean
  ): void {
    this.loginIdentifier = resolveLoginIdentifier(
      this.auth.loginMethod,
      profile?.Email || user.email,
      profile?.Phone
    );

    const name = (profile?.DisplayName ?? '').trim();
    const initialSource = name && /\p{L}/u.test(name.charAt(0))
      ? name
      : (this.loginIdentifier?.kind === 'email' ? this.loginIdentifier.value : '');
    this.avatarInitial = initialSource ? initialSource.charAt(0).toUpperCase() : '';

    // currentUser carries the freshest photo (hydrateProfile merges it in, and the
    // profile page pushes a new upload straight into it); profile$ covers the moment
    // before that merge. undefined = not known yet, ''/null = the account has none.
    const known = user.ImageUrl !== undefined || user.imageUrl !== undefined || !!profile;
    const raw = (user.ImageUrl ?? user.imageUrl ?? profile?.ImageUrl ?? '').trim() || null;

    if (raw !== this.rawImageUrl) {
      this.rawImageUrl = raw;
      this.imageFailed = false;
      // Busted once per distinct URL, not on every emission (which re-downloaded the
      // same photo each time currentUser$ emitted).
      this.profileImageUrl = this.urlService.buildWithCacheBuster(raw ?? undefined) ?? '';
    }

    if (this.profileImageUrl && !this.imageFailed) {
      this.avatarState = 'image';
    } else if (!known && !profileFailed) {
      this.avatarState = 'pending';
    } else {
      this.avatarState = this.avatarInitial ? 'initial' : 'generic';
    }
  }

  private normalizeLang(raw: string | null | undefined): AppLang {
    const code = (raw ?? 'ar')
      .toLowerCase()
      .split(/[-_]/)[0];

    if (code === 'en') {
      return 'en';
    }

    if (code === 'de') {
      return 'de';
    }

    if (code === 'tr') {
      return 'tr';
    }

    return 'ar';
  }

  private applyLang(lang: AppLang): void {
    this.currentLang = lang;

    const htmlTag = document.documentElement;
    htmlTag.dir = lang === 'ar' ? 'rtl' : 'ltr';
    htmlTag.lang = lang;

    this.cd.markForCheck();
  }

  private handleClickOutside(event: MouseEvent): void {
    const target = event.target;

    if (!(target instanceof Node)) {
      return;
    }

    if (
      this.accountRef &&
      !this.accountRef.nativeElement.contains(target)
    ) {
      this.dropdownOpen = false;
    }

    if (
      this.langRef &&
      !this.langRef.nativeElement.contains(target)
    ) {
      this.langMenuOpen = false;
    }

    const insideDrawer =
      this.mobileDrawerRef?.nativeElement.contains(target) ?? false;

    const insideToggle =
      this.mobileToggleRef?.nativeElement.contains(target) ?? false;

    if (!insideDrawer && !insideToggle) {
      this.setMobileMenuOpen(false);
    }

    this.cd.markForCheck();
  }

  private closeAllMenus(): void {
    this.dropdownOpen = false;
    this.langMenuOpen = false;
    this.setMobileMenuOpen(false);
  }

  private resetUserUI(): void {
    this.avatarState = 'pending';
    this.avatarInitial = '';
    this.loginIdentifier = null;
    this.profileImageUrl = '';
    this.rawImageUrl = null;
    this.imageFailed = false;
  }
}
