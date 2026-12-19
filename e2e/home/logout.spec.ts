import { expect, Page, test } from '@playwright/test';

/**
 * Sign-out guards (HUDHUDNEST logout reliability + Android header).
 *
 * Everything runs against the production build with the API stubbed in the browser: no backend, no real session, no
 * real token (the access token below is a throw-away fake). The Android app is emulated with a Capacitor bridge that
 * keeps Capacitor's REAL plugin-proxy code in play (the page only gets `androidBridge` + `PluginHeaders`, the way the
 * native shell provides them), so a plugin call that never answers hangs exactly as it does on a phone.
 *
 * This is NOT a substitute for a touch test on a real Android phone (see the delivery report).
 */
const API = /(api\.hudhudnest\.com|localhost:\d+)\/api\//;
const LOGOUT_URL = /\/auth\/logout$/;

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const fakeJwt = () => `${b64({ alg: 'none' })}.${b64({ sub: 'u1', email: 'e2e@example.test', exp: Math.floor(Date.now() / 1000) + 1800 })}.sig`;

interface Run {
  /** What the stubbed API saw, in order: 'logout answered', 'login'. */
  order: string[];
  logoutCalls: { body: string | null }[];
  /** Every sign-in request the stub saw, with whether it carried the anti-forgery header. */
  loginCalls: { hadCsrfHeader: boolean }[];
  apiCalls: string[];
  consoleErrors: string[];
}

interface Options {
  lang?: 'ar' | 'en' | 'de' | 'tr';
  android?: false | 'ok' | 'hang';
  ios?: boolean;
  logoutStatus?: number;
  /** The sign-out request never reaches the server (offline, dropped): the browser sees a network error. */
  logoutAbort?: boolean;
  /**
   * The API refuses sign-in requests that carry no anti-forgery header with 403 CSRF_VALIDATION_FAILED, as the real one does
   * whenever the browser still holds a refresh cookie (live or dead) and the request has no token.
   */
  loginNeedsCsrfHeader?: boolean;
  /** The sign-out request is held (not answered) until this resolves. */
  logoutGate?: Promise<void>;
  width: number;
  height: number;
}

/** Signed-in browser (or Android app) with the API stubbed. Returns what the page did. */
async function open(page: Page, o: Options): Promise<Run> {
  const run: Run = { order: [], logoutCalls: [], loginCalls: [], apiCalls: [], consoleErrors: [] };
  await page.setViewportSize({ width: o.width, height: o.height });

  await page.addInitScript(
    ([lang, android, ios]) => {
      try {
        if (!sessionStorage.getItem('e2e-init')) {
          sessionStorage.setItem('e2e-init', '1');
          localStorage.setItem('lang', lang as string);
          localStorage.setItem('hudhudnest-theme', 'light');
          localStorage.setItem('hudhudnest-session-hint', 'yes');
          localStorage.setItem('hn.measurement.consent.v1', JSON.stringify({ v: 1, choice: 'denied', at: '2026-01-01' }));
        }
      } catch { /* the test fails on its own assertions */ }

      if (android || ios) {
        const methods = ['getToken', 'checkPermissions', 'requestPermissions', 'deleteToken', 'createChannel', 'removeListener']
          .map(name => ({ name, rtype: 'promise' }))
          .concat([{ name: 'addListener', rtype: 'callback' }]);
        const generic = ['App', 'SystemBars', 'Browser', 'Device', 'Preferences', 'StatusBar', 'SplashScreen', 'Keyboard', 'Share', 'Filesystem', 'Network']
          .map(name => ({ name, methods: ['addListener', 'removeListener', 'getInfo', 'getState', 'getLaunchUrl', 'hide', 'show', 'setStyle', 'get', 'set', 'remove', 'keys', 'clear'].map(m => ({ name: m, rtype: m === 'addListener' ? 'callback' : 'promise' })) }));
        const w = window as unknown as Record<string, unknown>;
        if (ios) {
          (w['webkit'] as unknown) = { messageHandlers: { bridge: { postMessage: () => undefined } } };
        } else {
          w['androidBridge'] = {};
        }
        w['Capacitor'] = {
          PluginHeaders: [{ name: 'FirebaseMessaging', methods }, ...generic],
          nativePromise(plugin: string, method: string) {
            if (plugin === 'FirebaseMessaging') {
              if (android === 'hang' && (method === 'getToken' || method === 'checkPermissions')) {
                return new Promise(() => undefined); // never answers
              }
              if (method === 'getToken') return Promise.resolve({ token: 'e2e-fcm-token' });
              if (method === 'checkPermissions') return Promise.resolve({ receive: 'granted' });
            }
            return Promise.resolve({});
          },
          nativeCallback() { return Promise.resolve('cb'); }
        };
      }
    },
    [o.lang ?? 'en', o.android ?? false, o.ios ?? false] as const
  );

  await page.route(API, async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api/, '');
    const cors = { 'access-control-allow-origin': req.headers()['origin'] ?? '*', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    run.apiCalls.push(`${req.method()} ${path}`);
    if (path === '/security/csrf-token') return json({ csrfToken: 'csrf' });
    if (path === '/auth/refresh') return json({ accessToken: fakeJwt(), expiresIn: 1800, tokenType: 'Bearer' });
    if (path === '/auth/logout') {
      run.logoutCalls.push({ body: req.postData() });
      if (o.logoutGate) await o.logoutGate;
      if (o.logoutAbort) return route.abort('connectionfailed');
      run.order.push('logout answered');
      return route.fulfill({ status: o.logoutStatus ?? 204, headers: cors, body: '' });
    }
    if (path === '/auth/login') {
      const hadCsrfHeader = !!req.headers()['x-xsrf-token'];
      run.loginCalls.push({ hadCsrfHeader });
      if (o.loginNeedsCsrfHeader && !hadCsrfHeader) {
        return json({ code: 'CSRF_VALIDATION_FAILED', message: 'CSRF validation failed.' }, 403);
      }
      run.order.push('login');
      return json({ success: true, statusCode: 200, message: 'ok', accessToken: fakeJwt(), expiresIn: 1800 });
    }
    if (path === '/users/me') {
      return json({ id: 'u1', email: 'e2e@example.test', displayName: 'E2E', firstName: 'E', lastName: 'User', role: 'User', HasChosenLanguage: true, PreferredLanguage: o.lang ?? 'en', HasChosenCurrency: true, PreferredCurrency: 'USD' });
    }
    if (path === '/users/me/consents') return json([]); // nothing accepted yet: the re-consent card shows
    if (path === '/properties') return json({ items: [], page: 1, pageSize: 6, totalCount: 0, totalPages: 1 });
    if (/unread|count/i.test(path)) return json({ count: 0, unread: 0 });
    return json(req.method() === 'GET' ? [] : {});
  });

  page.on('console', m => { if (m.type() === 'error') run.consoleErrors.push(m.text()); });
  page.on('pageerror', e => run.consoleErrors.push(String(e)));

  await page.goto('/home');
  // Measurements below must not catch the menu half-way through its slide-in.
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await expect(page.locator('.account__trigger, [data-testid="nav-menu-button"]').first()).toBeVisible();
  // Signed in: the drawer header shows the account.
  await expect(page.locator('[data-testid="drawer-account"] .mobile-drawer__user')).toBeAttached();
  return run;
}

const dialog = (page: Page) => page.locator('app-confirm-modal [role="dialog"]');
const confirmButton = (page: Page) => dialog(page).locator('.btn--danger');
const cancelButton = (page: Page) => dialog(page).locator('.btn--outline');

async function openDrawer(page: Page) {
  await page.getByTestId('nav-menu-button').click();
  await expect(page.locator('#mobile-navigation-drawer.mobile-drawer--open')).toBeVisible();
}

// The live-notification hub (SignalR) is not part of the stub; its failed connection is noise here, not a finding.
const noRealErrors = (run: Run) => run.consoleErrors.filter(e => !/favicon|Failed to load resource.*(401|404)|ERR_FAILED|ERR_CONNECTION|notificationHub|negotiation|start the connection/i.test(e));

test.describe('web phone (unchanged layout) — confirmation before sign-out', () => {
  test('avatar button and menu button both stay; sign-out asks first; cancel keeps the session', async ({ page }) => {
    const run = await open(page, { width: 412, height: 915 });

    await expect(page.locator('.account__trigger')).toBeVisible();
    await expect(page.getByTestId('nav-menu-button')).toBeVisible();

    await page.locator('.account__trigger').click();
    await page.locator('.account__item--danger').scrollIntoViewIfNeeded();
    await page.locator('.account__item--danger').click();

    await expect(dialog(page)).toBeVisible();
    expect(run.logoutCalls, 'nothing is sent before the person confirms').toHaveLength(0);

    await cancelButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(run.logoutCalls).toHaveLength(0);
    await expect(page.locator('.account__trigger')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('hudhudnest-session-hint'))).toBe('yes');
  });

  test('confirming ends the session once, goes home as a guest and says so', async ({ page }) => {
    const run = await open(page, { width: 412, height: 915 });

    await openDrawer(page);
    await page.getByTestId('drawer-logout').scrollIntoViewIfNeeded();
    await page.getByTestId('drawer-logout').click();
    await expect(dialog(page)).toBeVisible();

    // Double press on the confirm button: one request only.
    await confirmButton(page).dblclick();

    await expect(page.locator('.account__trigger')).toHaveCount(0);
    await expect.poll(() => run.logoutCalls.length).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem('hudhudnest-session-hint'))).toBe('no');
    expect(['/', '/home']).toContain(new URL(page.url()).pathname);
    await expect(page.locator('app-toast-container')).toContainText(/signed out/i);
    expect(noRealErrors(run)).toEqual([]);
  });

  test('the Escape key closes the dialog without signing out', async ({ page }) => {
    const run = await open(page, { width: 412, height: 915 });
    await page.locator('.account__trigger').click();
    await page.locator('.account__item--danger').scrollIntoViewIfNeeded();
    await page.locator('.account__item--danger').click();
    await expect(dialog(page)).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(dialog(page)).toHaveCount(0);
    expect(run.logoutCalls).toHaveLength(0);
  });

  test('a server that cannot be reached still signs the person out here, and says the server was not told', async ({ page }) => {
    const run = await open(page, { width: 412, height: 915, logoutStatus: 500 });
    await openDrawer(page);
    await page.getByTestId('drawer-logout').scrollIntoViewIfNeeded();
    await page.getByTestId('drawer-logout').click();
    await confirmButton(page).click();

    await expect(page.locator('.account__trigger')).toHaveCount(0);
    await expect(page.locator('app-toast-container')).toContainText(/server could not be told/i);
    expect(run.logoutCalls).toHaveLength(1);
  });
});

const TEXTS = {
  ar: { title: 'تسجيل الخروج', message: 'هل أنت متأكد أنك تريد تسجيل الخروج من حسابك؟', cancel: 'إلغاء', confirm: 'تسجيل الخروج', dir: 'rtl' },
  en: { title: 'Sign out', message: 'Are you sure you want to sign out of your account?', cancel: 'Cancel', confirm: 'Sign out', dir: 'ltr' },
  de: { title: 'Abmelden', message: 'Möchtest du dich wirklich von deinem Konto abmelden?', cancel: 'Abbrechen', confirm: 'Abmelden', dir: 'ltr' },
  tr: { title: 'Çıkış yap', message: 'Hesabından çıkış yapmak istediğinden emin misin?', cancel: 'İptal', confirm: 'Çıkış yap', dir: 'ltr' }
} as const;

for (const [lang, t] of Object.entries(TEXTS) as [keyof typeof TEXTS, (typeof TEXTS)[keyof typeof TEXTS]][]) {
  test(`confirmation dialog in ${lang}: texts, direction, no raw translation keys`, async ({ page }) => {
    const run = await open(page, { width: 412, height: 915, lang });
    await openDrawer(page);
    await page.getByTestId('drawer-logout').scrollIntoViewIfNeeded();
    await page.getByTestId('drawer-logout').click();

    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('h2')).toHaveText(t.title);
    await expect(dialog(page)).toContainText(t.message);
    await expect(cancelButton(page)).toHaveText(t.cancel);
    await expect(confirmButton(page)).toHaveText(t.confirm);
    expect(await page.evaluate(() => document.documentElement.dir)).toBe(t.dir);
    expect(await dialog(page).innerText(), 'no raw translation key').not.toMatch(/NAVBAR\.|COMMON\./);
    expect(noRealErrors(run)).toEqual([]);
  });
}

test.describe('Android app (emulated Capacitor) — menu button alone, sign-out reachable', () => {
  // 411x869 is the Galaxy A71's CSS viewport in the installed app (a measurement from the owner's device report, in an
  // emulated Chromium: it proves the layout at that size, not the phone). 360x640 and 320x568 are the small phones.
  for (const size of [{ width: 360, height: 740 }, { width: 412, height: 915 }, { width: 412, height: 843 }, { width: 411, height: 869 }, { width: 360, height: 640 }, { width: 320, height: 568 }]) {
    test(`${size.width}x${size.height}: no avatar button, one menu button, sign-out visible and not covered`, async ({ page }) => {
      const run = await open(page, { ...size, android: 'ok' });

      await expect(page.locator('.account__trigger')).toHaveCount(0);
      await expect(page.locator('.account')).toHaveCount(0);
      await expect(page.getByTestId('nav-menu-button')).toHaveCount(1);

      // The re-consent card is on screen before the menu opens.
      await expect(page.getByTestId('reconsent-prompt')).toBeVisible({ timeout: 6000 });

      await openDrawer(page);
      await expect(page.getByTestId('reconsent-prompt')).toBeHidden(); // it steps aside while the menu is open

      const logout = page.getByTestId('drawer-logout-top');
      await expect(logout).toBeVisible();
      const box = (await logout.boundingBox())!;
      expect(box.y, 'inside the visible part of the menu, no scrolling').toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(size.height);
      expect(box.height, 'touch target').toBeGreaterThanOrEqual(44);

      // Nothing sits on top of it: the topmost element at its centre is the button itself.
      const topmost = await page.evaluate(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return hit?.closest('[data-testid="drawer-logout-top"]') ? 'the button' : `${hit?.tagName}.${hit?.className}`;
      }, [box.x + box.width / 2, box.y + box.height / 2] as const);
      expect(topmost, 'what is on top at the centre of the sign-out button').toBe('the button');

      // Closing the menu brings the card back, unanswered.
      await page.locator('.mobile-drawer__close').click();
      await expect(page.getByTestId('reconsent-prompt')).toBeVisible();
      expect(noRealErrors(run)).toEqual([]);
    });
  }

  test('sign-out from the Android menu: confirmation, then session ended', async ({ page }) => {
    const run = await open(page, { width: 412, height: 915, android: 'ok' });
    await openDrawer(page);

    await page.getByTestId('drawer-logout-top').click();
    await expect(dialog(page)).toBeVisible();
    expect(run.logoutCalls).toHaveLength(0);
    await confirmButton(page).click();

    await expect.poll(() => run.logoutCalls.length).toBe(1);
    // The push token this run registered travels with the request, so the server unbinds the device.
    expect(run.logoutCalls[0].body).toContain('e2e-fcm-token');
    expect(await page.evaluate(() => localStorage.getItem('hudhudnest-session-hint'))).toBe('no');
    expect(['/', '/home']).toContain(new URL(page.url()).pathname);
  });

  test('Firebase never answering (the Android freeze) cannot stop sign-out', async ({ page }) => {
    const run = await open(page, { width: 412, height: 915, android: 'hang' });
    await openDrawer(page);

    await page.getByTestId('drawer-logout-top').click();
    await confirmButton(page).click();

    await expect.poll(() => run.logoutCalls.length, { timeout: 5000 }).toBe(1);
    await expect(page.getByTestId('nav-menu-button')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('hudhudnest-session-hint'))).toBe('no');
    expect(['/', '/home']).toContain(new URL(page.url()).pathname);
    expect(noRealErrors(run)).toEqual([]);
  });

  test('every account link is reachable from the menu', async ({ page }) => {
    await open(page, { width: 412, height: 915, android: 'ok' });
    await openDrawer(page);

    for (const href of ['/profile', '/favorites', '/messages', '/my-requests', '/saved-searches', '/notifications']) {
      await expect(page.locator(`#mobile-navigation-drawer a[href="${href}"]`), href).toHaveCount(1);
    }
  });
});

test.describe('other platforms keep their header', () => {
  test('iOS app: the avatar button stays', async ({ page }) => {
    await open(page, { width: 390, height: 844, ios: true });

    await expect(page.locator('.account__trigger')).toBeVisible();
    await expect(page.getByTestId('drawer-logout-top')).toHaveCount(0);
  });

  test('web desktop: avatar dropdown unchanged, sign-out asks first, one request after confirming', async ({ page }) => {
    const run = await open(page, { width: 1440, height: 900 });

    await expect(page.locator('.account__trigger')).toBeVisible();
    await page.locator('.account__trigger').click();
    await page.locator('.account__item--danger').scrollIntoViewIfNeeded();
    await page.locator('.account__item--danger').click();

    await expect(dialog(page)).toBeVisible();
    expect(run.logoutCalls).toHaveLength(0);
    await confirmButton(page).click();

    await expect.poll(() => run.logoutCalls.length).toBe(1);
    await expect(page.locator('.account__trigger')).toHaveCount(0);
    expect(noRealErrors(run)).toEqual([]);
  });
});

test.describe('a sign-in right after a sign-out (R-04)', () => {
  test('is held until the sign-out has been answered, then goes out; nobody waits for ever', async ({ page }) => {
    let answerLogout!: () => void;
    const logoutGate = new Promise<void>(resolve => { answerLogout = resolve; });
    const run = await open(page, { width: 412, height: 915, logoutGate });

    await openDrawer(page);
    await page.getByTestId('drawer-logout').scrollIntoViewIfNeeded();
    await page.getByTestId('drawer-logout').click();
    await confirmButton(page).click();
    await expect.poll(() => run.logoutCalls.length).toBe(1);

    // The sign-out is still unanswered when somebody signs in again. A client-side navigation: a full page load would
    // drop the pending request together with the page and prove nothing.
    await page.evaluate(() => {
      history.pushState({}, '', '/auth/login');
      window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    });
    await expect(page.locator('#login-email')).toBeVisible();
    await page.locator('#login-email').fill('someone.else@example.test');
    await page.locator('#login-password').fill('Not-a-real-password-1');
    await page.locator('button.auth-submit').click();
    await page.waitForTimeout(1500);
    expect(run.order, 'sign-in must not overtake the unanswered sign-out').toEqual([]);

    answerLogout();

    await expect.poll(() => run.order).toEqual(['logout answered', 'login']);
  });

  test('with no sign-out pending a sign-in goes out at once', async ({ page }) => {
    const run = await open(page, { width: 412, height: 915 });
    await page.evaluate(() => { localStorage.setItem('hudhudnest-session-hint', 'no'); });
    await page.goto('/auth/login');
    await page.locator('#login-email').fill('someone@example.test');
    await page.locator('#login-password').fill('Not-a-real-password-1');
    await page.locator('button.auth-submit').click();

    await expect.poll(() => run.order).toContain('login');
  });
});

/** True when the element is inside the viewport and is what a finger would hit at its centre (nothing on top of it). */
async function isWhatTheFingerHits(page: Page, testId: string): Promise<{ inside: boolean; topmost: boolean; box: { x: number; y: number; width: number; height: number } }> {
  // The entry sits far below the fold of the menu (y ~ 1900). Right after the menu opens, on a loaded machine, the
  // first scroll can run before the menu is scrollable; a person simply scrolls again. Same here, with a deadline:
  // if the menu never brings the entry into the screen, the 'inside' assertion below still fails.
  const vpNow = page.viewportSize()!;
  await expect
    .poll(
      async () => {
        await page.getByTestId(testId).scrollIntoViewIfNeeded();
        const b = await page.getByTestId(testId).boundingBox();
        return !!b && b.y >= 0 && b.y + b.height <= vpNow.height;
      },
      { timeout: 4000, message: `${testId} never came into the screen by scrolling the menu` },
    )
    .toBe(true);
  // A finger touches a menu that has stopped moving: wait until the entry has the same box on two frames in a row
  // (the drawer slides in and the scroll settles; on a loaded machine that takes longer than the scroll call).
  await page.evaluate(
    (id) =>
      new Promise<void>((resolve) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        let last = '';
        let same = 0;
        const started = performance.now();
        const tick = () => {
          const r = el?.getBoundingClientRect();
          const now = r ? `${r.x},${r.y},${r.width},${r.height}` : '';
          same = now === last ? same + 1 : 0;
          last = now;
          if (same >= 3 || performance.now() - started > 3000) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    testId,
  );
  const box = (await page.getByTestId(testId).boundingBox())!;
  const vp = page.viewportSize()!;
  const inside = box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height;
  const topmost = await page.evaluate(([id, x, y]) => {
    const hit = document.elementFromPoint(x as number, y as number);
    return !!hit?.closest(`[data-testid="${id}"]`);
  }, [testId, box.x + box.width / 2, box.y + box.height / 2] as const);
  if (!topmost || !inside) {
    const what = await page.evaluate(([x, y]) => {
      const hit = document.elementFromPoint(x as number, y as number);
      return hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).slice(0, 60)} in ${hit.closest('[data-testid]')?.getAttribute('data-testid') ?? '-'}` : 'nothing';
    }, [box.x + box.width / 2, box.y + box.height / 2] as const);
    console.log(`[hit-test] ${testId}: box=${JSON.stringify(box)} viewport=${JSON.stringify(page.viewportSize())} hit=${what}`);
  }
  return { inside, topmost, box };
}

test.describe('R-04: the sign-out asks the API to leave the cookie alone, and the next sign-in still works', () => {
  async function signOutThenOpenLogin(page: Page, run: Run) {
    await openDrawer(page);
    await page.getByTestId('drawer-logout').scrollIntoViewIfNeeded();
    await page.getByTestId('drawer-logout').click();
    await confirmButton(page).click();
    await expect.poll(() => run.logoutCalls.length).toBe(1);
    // A client-side navigation (a full load would start the app again and hide what is being tested).
    await page.evaluate(() => {
      history.pushState({}, '', '/auth/login');
      window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    });
    await expect(page.locator('#login-email')).toBeVisible();
  }

  async function submitLogin(page: Page) {
    await page.locator('#login-email').fill('someone.else@example.test');
    await page.locator('#login-password').fill('Not-a-real-password-1');
    await page.locator('button.auth-submit').click();
  }

  test('the sign-out request carries clearCookie:false', async ({ page }) => {
    const run = await open(page, { width: 412, height: 915 });
    await openDrawer(page);
    await page.getByTestId('drawer-logout').scrollIntoViewIfNeeded();
    await page.getByTestId('drawer-logout').click();
    await confirmButton(page).click();
    await expect.poll(() => run.logoutCalls.length).toBe(1);

    expect(JSON.parse(run.logoutCalls[0].body ?? '{}')).toMatchObject({ clearCookie: false });
  });

  test('sign-out answered, then sign-in with a browser that still holds the (dead) cookie: the token is fetched on demand, no reload', async ({ page }) => {
    const run = await open(page, { width: 412, height: 915, loginNeedsCsrfHeader: true });
    await signOutThenOpenLogin(page, run);

    await submitLogin(page);

    await expect.poll(() => run.order).toContain('login');
    expect(run.loginCalls, 'one request, already carrying the token').toEqual([{ hadCsrfHeader: true }]);
  });

  test('sign-out that never reached the server, then sign-in: works the same, no reload', async ({ page }) => {
    const run = await open(page, { width: 412, height: 915, loginNeedsCsrfHeader: true, logoutAbort: true });
    await signOutThenOpenLogin(page, run);

    await submitLogin(page);

    await expect.poll(() => run.order).toContain('login');
    expect(run.loginCalls[run.loginCalls.length - 1]).toEqual({ hadCsrfHeader: true });
  });
});

test.describe('sign-out stays reachable on short screens, with the re-consent card on the page', () => {
  test('Android, landscape phone 740x360: the menu scrolls inside itself, the page behind does not, sign-out is hit by a finger', async ({ page }) => {
    const run = await open(page, { width: 740, height: 360, android: 'ok' });
    await openDrawer(page);

    await page.getByTestId('drawer-logout-top').scrollIntoViewIfNeeded();
    const hit = await isWhatTheFingerHits(page, 'drawer-logout-top');

    expect(hit.inside, 'inside the screen after scrolling the menu').toBe(true);
    expect(hit.topmost, 'nothing covers it').toBe(true);
    expect(await page.evaluate(() => window.scrollY), 'the page behind the menu did not scroll').toBe(0);
    await page.getByTestId('drawer-logout-top').click();
    await expect(dialog(page)).toBeVisible();
    expect(run.logoutCalls).toHaveLength(0);
  });

  for (const size of [{ width: 412, height: 915 }, { width: 411, height: 869 }, { width: 360, height: 640 }]) {
    test(`web phone ${size.width}x${size.height}: the bottom sign-out entry is reachable inside the menu, not covered, and its confirm button is on top`, async ({ page }) => {
      const run = await open(page, size);
      await expect(page.getByTestId('reconsent-prompt')).toBeVisible({ timeout: 6000 });
      await openDrawer(page);

      await page.getByTestId('drawer-logout').scrollIntoViewIfNeeded();
      const entry = await isWhatTheFingerHits(page, 'drawer-logout');
      expect(entry.inside, 'sign-out entry inside the screen').toBe(true);
      expect(entry.topmost, 'nothing (the re-consent card included) covers the sign-out entry').toBe(true);
      expect(entry.box.height, 'touch target').toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => window.scrollY), 'the page behind the menu did not scroll').toBe(0);

      await page.getByTestId('drawer-logout').click();
      await expect(dialog(page)).toBeVisible();
      const box = (await confirmButton(page).boundingBox())!;
      const confirmOnTop = await page.evaluate(([x, y]) => !!document.elementFromPoint(x as number, y as number)?.closest('app-confirm-modal .btn--danger'), [box.x + box.width / 2, box.y + box.height / 2] as const);
      expect(confirmOnTop, 'the confirm button is what a finger hits (the re-consent card is not on top of the dialog)').toBe(true);

      await confirmButton(page).click();
      await expect.poll(() => run.logoutCalls.length).toBe(1);
    });
  }
});

test.describe('after sign-out the app stays signed out when it is opened again', () => {
  for (const [name, o] of [['web phone', { width: 412, height: 915 }], ['Android app', { width: 412, height: 915, android: 'ok' as const }]] as const) {
    test(`${name}: reload after sign-out is a guest page, the session hint stays "no", and no refresh is attempted`, async ({ page }) => {
      const run = await open(page, o);
      await openDrawer(page);
      const logoutEntry = page.getByTestId('android' in o ? 'drawer-logout-top' : 'drawer-logout');
      await logoutEntry.scrollIntoViewIfNeeded();
      await logoutEntry.click();
      await confirmButton(page).click();
      await expect.poll(() => run.logoutCalls.length).toBe(1);
      await expect(page.locator('[data-testid="drawer-account"] .mobile-drawer__user')).toHaveCount(0);

      const refreshesBefore = run.apiCalls.filter(c => c === 'POST /auth/refresh').length;
      await page.reload();
      await expect(page.getByTestId('nav-menu-button')).toBeVisible();

      await expect(page.locator('[data-testid="drawer-account"] .mobile-drawer__user')).toHaveCount(0);
      await expect(page.locator('.account__trigger')).toHaveCount(0);
      expect(await page.evaluate(() => localStorage.getItem('hudhudnest-session-hint'))).toBe('no');
      expect(run.apiCalls.filter(c => c === 'POST /auth/refresh').length, 'no silent refresh after an explicit sign-out').toBe(refreshesBefore);
      expect(run.logoutCalls, 'the reload sent no second sign-out').toHaveLength(1);
    });
  }
});
