import { test, expect, Page } from '@playwright/test';

/**
 * Smart card area of the home page and the drawer move (sign-in and light/dark switch). The API is stubbed in the
 * browser, so run it against a production build:
 *   E2E_BASE_URL=http://localhost:4310 npx playwright test e2e/home-smart-cards.spec.ts
 */
const API = /(api\.hudhudnest\.com|localhost:\d+)\/api\//;

const promo = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  kind: 'promo', id, reason: 'campaign', property: null,
  promo: { id, badge: 'Offer', imageUrl: null, title, description: `${title} description`, ctaLabel: 'Open', linkUrl: '/pricing', linkIsExternal: false, language: 'en', ...extra }
});
const property = (id: string, title: string) => ({
  kind: 'property', id, reason: 'near_you', promo: null,
  property: { id, title, listingType: 'ForRent', propertyTypeId: 1, governorateId: 1, districtId: null, neighborhoodId: null, mainImageUrl: null,
    price: 350, currencyCode: 'USD', priceIsMonthly: true, area: 95, rooms: 3, isFeatured: true, tier: 'SameDistrict' }
});

interface Calls { cards: URL[]; events: { kind: string; id: string; visitor: string | undefined }[]; geolocation: number }

async function stub(page: Page, opts: { slides?: unknown[]; fail?: boolean; rotationSeconds?: number } = {}): Promise<Calls> {
  const calls: Calls = { cards: [], events: [], geolocation: 0 };
  await page.route(API, route => {
    const req = route.request();
    const u = new URL(req.url());
    const path = u.pathname.replace(/^\/api/, '');
    const cors = { 'access-control-allow-origin': req.headers()['origin'] ?? '*', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (path === '/home-cards' && req.method() === 'GET') {
      calls.cards.push(u);
      if (opts.fail) return json({ message: 'boom' }, 500);
      return json({ slides: opts.slides ?? [], rotationSeconds: opts.rotationSeconds ?? 7, interestSource: 'None', generatedAtUtc: new Date().toISOString() });
    }
    const event = /^\/home-cards\/([^/]+)\/(impression|click)$/.exec(path);
    if (event && req.method() === 'POST') {
      calls.events.push({ kind: event[2], id: event[1], visitor: req.headers()['x-visitor-id'] });
      return json({ counted: true });
    }
    if (path === '/security/csrf-token') return json({ csrfToken: 'csrf' });
    if (path === '/auth/refresh') return json({ message: 'no' }, 401);
    if (path === '/properties') return json({ items: [], page: 1, pageSize: 6, totalCount: 0, totalPages: 0 });
    return json(req.method() === 'GET' ? [] : {});
  });
  // The page must never ask for the position on its own: count every call.
  await page.addInitScript(() => {
    (window as unknown as { __geo: number }).__geo = 0;
    const real = navigator.geolocation;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: () => { (window as unknown as { __geo: number }).__geo++; }, watchPosition: () => 0, clearWatch: () => undefined, real }
    });
  });
  return calls;
}

async function openHome(page: Page, width: number, lang = 'en', extraInit?: () => void) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(([l]) => {
    try {
      localStorage.setItem('lang', l);
      localStorage.setItem('hudhudnest-session-hint', 'no');
      localStorage.setItem('hn.measurement.consent.v1', JSON.stringify({ v: 1, choice: 'denied', at: '2026-01-01' }));
    } catch { /* ignore */ }
  }, [lang]);
  if (extraInit) await page.addInitScript(extraInit);
  await page.goto('/home');
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
}

const carousel = (page: Page) => page.locator('[data-testid="home-carousel"]');
const slideTitle = (page: Page) => page.locator('[data-testid="home-slide"] .hs-card__title').first();
const noHorizontalOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);

test.describe('smart card area', () => {
  test('replaces the old static phrase and shows server cards (campaign + listing), with a real link', async ({ page }) => {
    await stub(page, { slides: [promo('c1', 'Winter offer'), property('p1', 'Flat in Mazzeh')] });
    await openHome(page, 1280, 'en');
    await expect(carousel(page)).toBeVisible();
    await expect(slideTitle(page)).toHaveText('Winter offer');
    await expect(page.locator('[data-testid="home-slide"]').first()).toHaveAttribute('href', '/pricing');
    await expect(page.getByText('HOME.hero_subtitle')).toHaveCount(0);
  });

  test('sends the language and device and nothing it does not know; no position without consent', async ({ page }) => {
    const calls = await stub(page, { slides: [promo('c1', 'A')] });
    await openHome(page, 390, 'de');
    await expect(carousel(page)).toBeVisible();
    await expect.poll(() => calls.cards.length).toBeGreaterThan(0);
    const q = calls.cards[0].searchParams;
    expect(q.get('language')).toBe('de');
    expect(q.get('device')).toBe('mobile');
    expect(q.get('latitude')).toBeNull();
    expect(q.get('governorateId')).toBeNull();
    expect(await page.evaluate(() => (window as unknown as { __geo: number }).__geo)).toBe(0);
  });

  test('manual navigation: next, previous, dots and keyboard; the position is announced for screen readers', async ({ page }) => {
    await stub(page, { slides: [promo('c1', 'One'), promo('c2', 'Two'), promo('c3', 'Three')] });
    await openHome(page, 1280, 'en');
    await expect(slideTitle(page)).toHaveText('One');
    await expect(page.locator('[aria-roledescription="slide"]')).toHaveAttribute('aria-label', /1 .* 3/);
    await page.locator('[data-testid="carousel-next"]').click();
    await expect(slideTitle(page)).toHaveText('Two');
    await page.locator('[data-testid="carousel-prev"]').click();
    await expect(slideTitle(page)).toHaveText('One');
    await page.locator('[data-testid="carousel-dot"]').nth(2).click();
    await expect(slideTitle(page)).toHaveText('Three');
    await carousel(page).focus();
    await page.keyboard.press('Home');
    await expect(slideTitle(page)).toHaveText('One');
    await page.keyboard.press('ArrowRight');
    await expect(slideTitle(page)).toHaveText('Two');
    await page.keyboard.press('End');
    await expect(slideTitle(page)).toHaveText('Three');
  });

  test('Arabic is right-to-left and the left arrow goes forward', async ({ page }) => {
    await stub(page, { slides: [promo('c1', 'الأول', { language: 'ar' }), promo('c2', 'الثاني', { language: 'ar' })] });
    await openHome(page, 1280, 'ar');
    await expect(slideTitle(page)).toHaveText('الأول');
    await expect(page.locator('app-home-carousel')).toHaveAttribute('dir', 'rtl');
    await carousel(page).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(slideTitle(page)).toHaveText('الثاني');
  });

  test('rotates by itself, stops under the pointer and with the pause button', async ({ page }) => {
    await stub(page, { slides: [promo('c1', 'One'), promo('c2', 'Two')], rotationSeconds: 4 });
    await openHome(page, 1280, 'en');
    await expect(slideTitle(page)).toHaveText('One');
    await expect(slideTitle(page)).toHaveText('Two', { timeout: 7000 });

    await carousel(page).hover();
    const held = await slideTitle(page).innerText();
    await page.waitForTimeout(5000);
    await expect(slideTitle(page)).toHaveText(held);

    await page.mouse.move(5, 5);
    await page.locator('[data-testid="carousel-pause"]').click();
    await expect(page.locator('[data-testid="carousel-pause"]')).toHaveAttribute('aria-pressed', 'true');
    const paused = await slideTitle(page).innerText();
    await page.mouse.move(5, 5);
    await page.waitForTimeout(5000);
    await expect(slideTitle(page)).toHaveText(paused);
  });

  test('never rotates by itself with prefers-reduced-motion and has no pause button', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await stub(page, { slides: [promo('c1', 'One'), promo('c2', 'Two')], rotationSeconds: 4 });
    await openHome(page, 1280, 'en');
    await expect(slideTitle(page)).toHaveText('One');
    await page.waitForTimeout(6000);
    await expect(slideTitle(page)).toHaveText('One');
    await expect(page.locator('[data-testid="carousel-pause"]')).toHaveCount(0);
    await page.locator('[data-testid="carousel-next"]').click();
    await expect(slideTitle(page)).toHaveText('Two');
  });

  test('counts a campaign impression once and a click, with the anonymous visitor id', async ({ page }) => {
    const calls = await stub(page, { slides: [promo('c1', 'Campaign'), property('p1', 'Listing')] });
    await openHome(page, 1280, 'en');
    await expect(slideTitle(page)).toHaveText('Campaign');
    await expect.poll(() => calls.events.filter(e => e.kind === 'impression').length).toBe(1);
    await page.locator('[data-testid="carousel-next"]').click();
    await page.locator('[data-testid="carousel-prev"]').click();
    await page.waitForTimeout(500);
    expect(calls.events.filter(e => e.kind === 'impression').length).toBe(1);
    expect(calls.events[0].visitor).toBeTruthy();
    await page.locator('[data-testid="home-slide"]').first().click();
    await expect.poll(() => calls.events.filter(e => e.kind === 'click').length).toBe(1);
    await expect(page).toHaveURL(/\/pricing/);
  });

  test('falls back to a plain browse card when the API fails: the page still works', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await stub(page, { fail: true });
    await openHome(page, 1280, 'en');
    const slide = page.locator('[data-testid="home-slide"]').first();
    await expect(slide).toBeVisible();
    await expect(slide).toHaveAttribute('href', '/properties');
    expect(errors).toEqual([]);
  });

  for (const width of [375, 768, 1280]) {
    test(`no horizontal overflow and the card fits at ${width}px`, async ({ page }) => {
      await stub(page, { slides: [promo('c1', 'A fairly long campaign title that should wrap nicely on a phone'), property('p1', 'Listing')] });
      await openHome(page, width, 'en');
      await expect(carousel(page)).toBeVisible();
      await noHorizontalOverflow(page);
      const box = await carousel(page).boundingBox();
      expect(box!.width).toBeLessThanOrEqual(width);
    });
  }

  test('works in dark mode', async ({ page }) => {
    await stub(page, { slides: [promo('c1', 'Dark card')] });
    await openHome(page, 1280, 'en', () => { try { localStorage.setItem('hudhudnest-theme', 'dark'); } catch { /* ignore */ } });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(slideTitle(page)).toBeVisible();
    const [fg, bg] = await page.evaluate(() => {
      const t = document.querySelector('[data-testid="home-slide"] .hs-card__title') as HTMLElement;
      const card = document.querySelector('[data-testid="home-slide"]') as HTMLElement;
      return [getComputedStyle(t).color, getComputedStyle(card).backgroundColor];
    });
    expect(fg).not.toBe(bg);
  });
});

test.describe('drawer move', () => {
  test('mobile: the top bar has no sign-in button or theme switch; the drawer has both and they work', async ({ page }) => {
    await stub(page, { slides: [promo('c1', 'A')] });
    await openHome(page, 390, 'en');
    const bar = page.locator('.navbar');
    await expect(bar.locator('a[href="/auth/login"]:visible')).toHaveCount(0);
    await expect(bar.locator('.theme-toggle:visible')).toHaveCount(0);
    await page.locator('button[aria-controls="mobile-navigation-drawer"]').click();
    await expect(page.locator('[data-testid="drawer-login"]')).toBeVisible();
    const state = page.locator('[data-testid="drawer-theme-state"]');
    const before = await state.innerText();
    await page.locator('[data-testid="drawer-theme-toggle"]').click();
    await expect(state).not.toHaveText(before);
  });

  test('desktop: sign-in and the theme switch stay in the top bar', async ({ page }) => {
    await stub(page, { slides: [promo('c1', 'A')] });
    await openHome(page, 1440, 'en');
    await expect(page.locator('.navbar a[href="/auth/login"]:visible').first()).toBeVisible();
    await expect(page.locator('.navbar .theme-toggle:visible').first()).toBeVisible();
  });
});
