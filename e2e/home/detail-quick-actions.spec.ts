// The listing page's quick-actions row (view counter, publish date, favorite / share / report) must
// never make the page wider than the screen. In German the date is long ("Veröffentlicht am
// 28.11.2026"); with the counter and three 44px buttons the row used to be wider than a 411px phone,
// so the page scrolled sideways and the report flag sat off-screen.
import { expect, test } from '@playwright/test';
import { stubApi } from './support/stub';

const ID = 'a41e865c-3e5a-4d14-84d2-25bf45d3c7d7';
const property = {
  id: ID, ownerId: 'owner-1', title: 'Ackerland zum Verkauf in der Umgebung von Damaskus zu einem attraktiven Preis',
  city: 'Umland von Damaskus', region: 'Yalda', currencyCode: 'USD', listingType: 'ForSale', purchasePrice: 59400,
  isPriceNegotiable: true, status: 'Available', area: 27, areaUnit: 'Qasabah', viewCount: 28,
  publishedAt: '2026-11-28T10:00:00Z', images: [{ url: 'https://img.test/1.svg', isMain: true }],
  mainImageUrl: 'https://img.test/1.svg', description: 'Beschreibung'
};

const WIDTHS: ReadonlyArray<readonly [number, number]> = [[320, 700], [360, 740], [411, 831], [430, 932]];

for (const lang of ['de', 'ar', 'en', 'tr']) {
  for (const [width, height] of WIDTHS) {
    test(`listing page: quick actions fit the screen (${lang}, ${width}px)`, async ({ page }) => {
      await stubApi(page, {});
      const cors = (origin: string | undefined) => ({
        'access-control-allow-origin': origin ?? '*',
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': '*'
      });
      await page.route(new RegExp(`/api/properties/${ID}/views`), route =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ viewCount: 28 }), headers: cors(route.request().headers()['origin']) }));
      await page.route(new RegExp(`/api/properties/${ID}$`), route =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(property), headers: cors(route.request().headers()['origin']) }));
      await page.setViewportSize({ width, height });
      await page.addInitScript(([l]) => {
        localStorage.setItem('lang', l as string);
        localStorage.setItem('hn.measurement.consent.v1', JSON.stringify({ v: 1, choice: 'denied', at: '2026-01-01' }));
      }, [lang]);

      await page.goto(`/properties/${ID}`);
      await page.waitForSelector('.summary-card__quick');
      await expect(page.locator('[data-testid="view-count"]')).toBeVisible();

      const m = await page.evaluate(() => {
        const de = document.documentElement;
        const box = (sel: string) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? { left: r.left, right: r.right } : null; };
        return { scrollW: de.scrollWidth, clientW: de.clientWidth, icons: box('.summary-card__icons'), quick: box('.summary-card__quick') };
      });
      expect(m.scrollW, 'the page is not wider than the screen').toBeLessThanOrEqual(m.clientW);
      expect(m.icons, 'the action buttons exist').not.toBeNull();
      expect(m.icons!.left).toBeGreaterThanOrEqual(0);
      expect(m.icons!.right).toBeLessThanOrEqual(m.clientW);
      expect(m.quick!.left).toBeGreaterThanOrEqual(0);
      expect(m.quick!.right).toBeLessThanOrEqual(m.clientW);
    });
  }
}
