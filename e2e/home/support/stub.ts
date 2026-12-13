import { expect, Page } from '@playwright/test';

/**
 * Shared set-up for the home protection tests: API stubbed in the browser, fixed language/theme/consent, and a log
 * of everything the page did wrong (console errors, page errors, failed requests, 4xx/5xx other than the expected
 * guest 401s). Nothing here reaches a real backend.
 */
export const API = /(api\.hudhudnest\.com|localhost:\d+)\/api\//;

export const PHONES = [
  { name: '320x720', width: 320, height: 720 },
  { name: '360x740', width: 360, height: 740 },
  { name: '375x812', width: 375, height: 812 },
  { name: '390x844', width: 390, height: 844 },
  { name: '412x915', width: 412, height: 915 },
  { name: '430x932', width: 430, height: 932 }
] as const;

export const DESKTOPS = [
  { name: '1280x800', width: 1280, height: 800 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1920x1080', width: 1920, height: 1080 }
] as const;

export const LANGS = ['ar', 'en', 'de', 'tr'] as const;
export type Lang = (typeof LANGS)[number];

const listing = (i: number) => ({
  id: `p${i}`, title: `Listing ${i}`, city: 'Damascus', region: 'Mezzeh', currencyCode: 'USD',
  listingType: i % 2 ? 'ForSale' : 'ForRent', purchasePrice: i % 2 ? 90000 + i : null, warmRent: i % 2 ? null : 450, coldRent: i % 2 ? null : 400,
  status: 'Available', rooms: 3, area: 120, areaUnit: 'SquareMeter', viewCount: 5, isFeatured: i === 1,
  images: [{ url: `https://img.test/${i}.svg`, isMain: true }], mainImageUrl: `https://img.test/${i}.svg`
});

export interface StubOptions {
  listings?: number;
  ai?: boolean;
  /** Guest by default. */
  signedIn?: boolean;
}

export interface PageLog {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  badResponses: string[];
  apiCalls: string[];
}

export async function stubApi(page: Page, opts: StubOptions = {}): Promise<PageLog> {
  const { listings = 6, ai = false } = opts;
  const log: PageLog = { consoleErrors: [], pageErrors: [], failedRequests: [], badResponses: [], apiCalls: [] };

  // Listing photos: a 1 KB drawing per ad, so the image-weight checks measure the page's own assets, not the fixtures.
  await page.route('https://img.test/**', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#cdbb9c"/><circle cx="400" cy="300" r="110" fill="#fff" opacity=".5"/></svg>'
  }));

  await page.route(API, route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^\/api/, '');
    const cors = { 'access-control-allow-origin': req.headers()['origin'] ?? '*', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: cors });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    log.apiCalls.push(`${req.method()} ${path}`);
    if (path === '/security/csrf-token') return json({ csrfToken: 'csrf' });
    if (path === '/auth/refresh') return json({ message: 'no session' }, 401);
    if (path === '/users/me') return json({}, 401);
    if (path === '/properties') {
      const items = Array.from({ length: listings }, (_, i) => listing(i + 1));
      return json({ items, page: 1, pageSize: 6, totalCount: items.length, totalPages: 1 });
    }
    if (path === '/lookups/governorates') return json([
      { id: 1, nameAr: 'دمشق', nameEn: 'Damascus', nameDe: 'Damaskus', nameTr: 'Şam', parentId: null },
      { id: 2, nameAr: 'حلب', nameEn: 'Aleppo', nameDe: 'Aleppo', nameTr: 'Halep', parentId: null }
    ]);
    if (path === '/lookups/property-type-catalog') return json([
      { id: 1, code: 'apartment', nameAr: 'شقة', nameEn: 'Apartment', category: 'Residential', icon: null },
      { id: 2, code: 'villa', nameAr: 'فيلا', nameEn: 'Villa', category: 'Residential', icon: null }
    ]);
    if (path === '/ai/status') return json({ enabled: ai, guestsEnabled: ai, modelAvailable: ai, maxMessageCharacters: 800 });
    if (path === '/home-cards') return json({ slides: [], rotationSeconds: 7, interestSource: 'None', generatedAtUtc: '2026-01-01T00:00:00Z' });
    if (/unread|count/i.test(path)) return json({ count: 0, unread: 0 });
    return json(req.method() === 'GET' ? [] : {});
  });

  page.on('console', m => { if (m.type() === 'error') log.consoleErrors.push(m.text()); });
  page.on('pageerror', e => log.pageErrors.push(String(e)));
  page.on('requestfailed', r => log.failedRequests.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('response', r => {
    const url = r.url();
    // The guest has no session: these two 401s are the app asking, not a fault.
    if (r.status() >= 400 && !/\/(auth\/refresh|users\/me)$/.test(new URL(url).pathname)) log.badResponses.push(`${r.status()} ${url}`);
  });
  return log;
}

export interface OpenOptions extends StubOptions {
  width: number;
  height: number;
  lang?: Lang;
  theme?: 'light' | 'dark';
  path?: string;
}

/** Opens a page the way a first-time guest would see it (consent already answered, so no banner moves the layout). */
export async function openPage(page: Page, o: OpenOptions): Promise<PageLog> {
  const log = await stubApi(page, o);
  await page.setViewportSize({ width: o.width, height: o.height });
  await page.addInitScript(([lang, theme]) => {
    try {
      localStorage.setItem('lang', lang as string);
      localStorage.setItem('hudhudnest-theme', theme as string);
      localStorage.setItem('hudhudnest-session-hint', 'no');
      localStorage.setItem('hn.measurement.consent.v1', JSON.stringify({ v: 1, choice: 'denied', at: '2026-01-01' }));
    } catch { /* storage unavailable: the test will fail on its own assertions */ }
  }, [o.lang ?? 'ar', o.theme ?? 'light']);
  await page.goto(o.path ?? '/home');
  await expect(page.getByTestId('home-search')).toBeVisible();
  await settle(page);
  return log;
}

/** Fonts and images in, animations off: measuring before this gives numbers that move between runs. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}' });
  // Lazy images below the fold are allowed to still be waiting: they must not be, that is the point of lazy.
  await page.waitForFunction(() => Array.from(document.images).every(i => i.complete || i.loading === 'lazy'));
}

export async function box(page: Page, testId: string) {
  const b = await page.getByTestId(testId).first().boundingBox();
  if (!b) throw new Error(`${testId} has no box`);
  return b;
}
