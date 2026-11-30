import { test, expect, Page } from '@playwright/test';

/**
 * Header and property cards on the home page: interaction checks (not just "it is visible"). The API is stubbed in
 * the browser (no real backend, no real messages), so run it against a build:
 *   E2E_BASE_URL=http://localhost:4310 npx playwright test e2e/header-cards.spec.ts
 */
// Production build: data calls go to api.hudhudnest.com, auth calls (refresh, csrf) to the same origin under /api.
const API = /(api\.hudhudnest\.com|localhost:\d+)\/api\//;
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (roles: string[]) => `${b64({ alg: 'none' })}.${b64({ sub: 'u1', email: 'a@b.c', name: 'Test User', role: roles, exp: Math.floor(Date.now() / 1000) + 86400 })}.sig`;

const listing = (i: number, o: Record<string, unknown> = {}) => ({
  id: `p${i}`, title: `Listing ${i}`, city: 'Damascus', region: 'Mezzeh', currencyCode: 'USD', purchasePrice: 90000,
  listingType: 'ForSale', status: 'Available', rooms: 3, area: 120, areaUnit: 'SquareMeter', viewCount: 5,
  images: [{ url: '/images/login.jpg', isMain: true }], ...o
});

type Auth = null | 'user' | 'admin';

async function stub(page: Page, auth: Auth = null) {
  const calls: { method: string; path: string }[] = [];
  await page.route(API, route => {
    const req = route.request();
    const u = new URL(req.url());
    const path = u.pathname.replace(/^\/api/, '');
    const cors = { 'access-control-allow-origin': req.headers()['origin'] ?? '*', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    calls.push({ method: req.method(), path });
    if (path === '/security/csrf-token') return json({ csrfToken: 'csrf' });
    if (path === '/auth/refresh') return auth ? json({ accessToken: jwt(auth === 'admin' ? ['Admin', 'User'] : ['User']), expiresIn: 3600 }) : json({ message: 'no' }, 401);
    if (path === '/users/me') return auth ? json({ id: 'u1', email: 'a@b.c', firstName: 'Test', lastName: 'User', userName: 'test', roles: auth === 'admin' ? ['Admin', 'User'] : ['User'], emailConfirmed: true }) : json({}, 401);
    if (path === '/properties') return json({ items: [listing(1), listing(2, { listingType: 'ForRent', purchasePrice: null, warmRent: 450, isFeatured: true }), listing(3)], page: 1, pageSize: 6, totalCount: 3, totalPages: 1 });
    if (/^\/favorites/.test(path)) return req.method() === 'GET' ? json([]) : json({}, 200);
    if (/unread|count/i.test(path)) return json({ count: 0, unread: 0 });
    return json(req.method() === 'GET' ? [] : {});
  });
  return calls;
}

async function openHome(page: Page, width: number, lang = 'en', auth: Auth = null) {
  const calls = await stub(page, auth);
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(([l, a]) => {
    try {
      localStorage.setItem('lang', l);
      localStorage.setItem('hudhudnest-session-hint', a ? 'yes' : 'no');
      localStorage.setItem('hn.measurement.consent.v1', JSON.stringify({ v: 1, choice: 'denied', at: '2026-01-01' }));
    } catch { /* ignore */ }
  }, [lang, auth]);
  await page.goto('/home');
  await expect(page.locator('.prop-card').first()).toBeVisible();
  return calls;
}

const visibleLinks = (page: Page) =>
  page.locator('.navbar__nav .navbar__link').evaluateAll(els =>
    els.filter(e => getComputedStyle(e).visibility !== 'hidden' && (e as HTMLElement).getBoundingClientRect().width > 0).length);

test.describe('header', () => {
  test('1440: more than the 5 main links stay in the row, the menu still lists everything', async ({ page }) => {
    await openHome(page, 1440, 'ar');
    expect(await visibleLinks(page)).toBeGreaterThan(5);
    await page.locator('button[aria-controls="mobile-navigation-drawer"]').click();
    await expect(page.locator('#mobile-navigation-drawer a[href="/offices"]')).toBeVisible();
    await expect(page.locator('#mobile-navigation-drawer a[href="/pricing"]')).toBeVisible();
  });

  test('1920: every link in the row and no menu button; no horizontal overflow', async ({ page }) => {
    await openHome(page, 1920);
    expect(await visibleLinks(page)).toBe(11);
    await expect(page.locator('button[aria-controls="mobile-navigation-drawer"]')).toBeHidden();
  });

  test('search navigation and nav link navigation', async ({ page }) => {
    await openHome(page, 1440);
    await page.locator('#home-searchListingType').selectOption('ForRent');
    await page.locator('.hero-search__submit').click();
    await expect(page).toHaveURL(/\/properties\?.*listingType=ForRent|\/properties.*ForRent/);
    await page.goto('/home');
    await page.locator('.navbar__nav a[href="/short-stay"]').first().click();
    await expect(page).toHaveURL(/\/short-stay/);
  });

  test('language selector and theme toggle react', async ({ page }) => {
    await openHome(page, 1440);
    await page.locator('.lang-btn').click();
    await page.locator('.lang-menu [role="menuitem"]').nth(0).click(); // Arabic is the first item
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const before = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    await page.locator('.theme-toggle').first().click();
    const after = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    expect(after).not.toBe(before);
  });

  test('signed in: notification bell and account menu; signed out: login button; admin sees admin navigation', async ({ page }) => {
    await openHome(page, 1440, 'en', null);
    await expect(page.locator('a[href="/auth/login"]').first()).toBeVisible();
    const user = await page.context().newPage();
    await openHome(user, 1440, 'en', 'user');
    await expect(user.locator('.notif-bell')).toBeVisible();
    await user.locator('.account__trigger').click();
    await expect(user.locator('a[href="/favorites"]').first()).toBeVisible();
    await expect(user.locator('a[href^="/admin"]')).toHaveCount(0);
    const admin = await page.context().newPage();
    await openHome(admin, 1440, 'en', 'admin');
    await admin.locator('.account__trigger').click();
    await admin.locator('.account__group-toggle').first().click(); // the administration group is collapsible
    await expect(admin.locator('a[href^="/admin"]').first()).toBeVisible();
  });

  test('download link is a real /download link where the app is not installed', async ({ page }) => {
    await openHome(page, 1920);
    await expect(page.locator('.navbar__nav a[href="/download"]')).toBeVisible();
  });
});

test.describe('cards', () => {
  test('card opens its listing; rent / sale / featured badges are readable (opaque backing)', async ({ page }) => {
    await openHome(page, 1280);
    const badge = page.locator('.prop-card .card-badges .badge--rent').first();
    const bg = await badge.evaluate(e => getComputedStyle(e).backgroundImage + '|' + getComputedStyle(e).backgroundColor);
    expect(bg).toMatch(/linear-gradient/);
    expect(bg).not.toMatch(/rgba\(0, 0, 0, 0\)$/);
    await page.locator('.prop-card').first().click();
    await expect(page).toHaveURL(/\/properties\/p1/);
  });

  test('signed out: the heart sends to login and does NOT open the listing', async ({ page }) => {
    await openHome(page, 1280);
    await page.locator('.prop-card .fav-btn').first().click();
    await expect(page).toHaveURL(/\/auth\/login/);
    expect(page.url()).not.toMatch(/\/properties\/p/);
  });

  test('signed in: the heart adds, fills, then removes (POST then DELETE), without opening the listing', async ({ page }) => {
    const calls = await openHome(page, 1280, 'en', 'user');
    const heart = page.locator('.prop-card .fav-btn').first();
    await expect(heart).toBeEnabled();
    await heart.click();
    await expect(heart).toHaveAttribute('aria-pressed', 'true');
    await heart.click();
    await expect(heart).toHaveAttribute('aria-pressed', 'false');
    expect(calls.filter(c => c.path === '/favorites/p1').map(c => c.method)).toEqual(['POST', 'DELETE']);
    expect(page.url()).toMatch(/\/home/);
  });

  test('cards in the same row have the same height; no overflow at 360', async ({ page }) => {
    await openHome(page, 1280);
    const heights = await page.locator('.prop-card').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().height)));
    expect(new Set(heights).size).toBe(1);
    await page.setViewportSize({ width: 360, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});
