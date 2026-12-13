import { expect, Page, test } from '@playwright/test';
import { LANGS, openPage, PHONES, DESKTOPS } from './support/stub';

/**
 * One promotional slot per goal. Header and footer links are navigation and are allowed to repeat; inside the page
 * content each goal is offered exactly once. Named regression: /request x3, /property-form x2, /valuation x2,
 * /properties x3 on the old home, four outline buttons stacked in the hero.
 */
// The smart-card area (`home-slide`) is data the admin chooses (campaigns) plus one built-in fallback card that links to
// /properties when there is no campaign. It is a known, owner-approved exception (reported as an open decision), so it is
// excluded from the counts below instead of being silently ignored: the next test pins what is allowed inside it.
const links = (page: Page) =>
  page.locator('[data-testid="page-container"] a[href]:not([data-testid="home-slide"])').evaluateAll(as =>
    as
      .filter(a => (a as HTMLElement).getBoundingClientRect().width > 0)
      .map(a => {
        const u = new URL((a as HTMLAnchorElement).href);
        return { path: u.pathname, query: u.search, inside: (a.closest('[data-testid]') as HTMLElement | null)?.dataset['testid'] ?? '' };
      })
  );

const count = (all: { path: string; query: string }[], path: string, query?: string) =>
  all.filter(l => l.path === path && (query === undefined || l.query === query)).length;

async function assertOnePerGoal(page: Page) {
  const all = await links(page);
  // Buy/rent request without an account: one section, one link per kind, nowhere else in the content.
  expect(count(all, '/request'), 'request links').toBe(2);
  expect(count(all, '/request', '?kind=buy')).toBe(1);
  expect(count(all, '/request', '?kind=rent')).toBe(1);
  expect(all.filter(l => l.path === '/request').every(l => l.inside.startsWith('home-request'))).toBe(true);
  // Add a property: one call to action.
  expect(count(all, '/property-form'), 'add-property links').toBe(1);
  // Valuation and price estimate: one each.
  expect(count(all, '/valuation'), 'valuation links').toBe(1);
  expect(count(all, '/price-estimate'), 'price-estimate links').toBeLessThanOrEqual(1);
  // Browse properties: ONE plain "view all"; the sale/rent shortcuts carry a filter, so they are different goals.
  expect(count(all, '/properties', ''), 'plain browse-properties links').toBe(1);
  expect(count(all, '/properties', '?listingType=ForSale')).toBe(1);
  expect(count(all, '/properties', '?listingType=ForRent')).toBe(1);
  // The other areas of the platform: one entry each.
  for (const p of ['/services', '/short-stay', '/investments', '/offices', '/my-agency']) expect(count(all, p), `${p} links`).toBe(1);
}

for (const lang of LANGS) {
  test(`each goal is offered once on the home content (${lang}, phone)`, async ({ page }) => {
    await openPage(page, { ...PHONES[3], lang });
    await assertOnePerGoal(page);
  });
}

test('same on desktop, and with no listings (empty state adds no second call to action)', async ({ page }) => {
  await openPage(page, { ...DESKTOPS[1], lang: 'en', listings: 0 });
  await expect(page.getByTestId('home-explore')).toBeVisible();
  await assertOnePerGoal(page);
});

test('the hero holds the search and nothing else that competes with it', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en' });
  // No stack of buttons in the hero: links in the hero are only the smart-card area (which is data, not a fixed CTA).
  const heroPromoLinks = await page
    .getByTestId('home-hero')
    .locator('a.btn, a[href="/request"], a[href^="/request?"], a[href="/valuation"], a[href="/property-form"], a[href="/properties"]')
    .filter({ hasNot: page.locator('[data-testid="home-slide"]') })
    .and(page.locator(':not([data-testid="home-slide"])'))
    .count();
  expect(heroPromoLinks).toBe(0);
});

test('the smart-card area shows one card at a time and its only link is the card itself', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en' });
  const slides = page.getByTestId('home-slide');
  expect(await slides.count()).toBeLessThanOrEqual(1);
  const linksInArea = await page.getByTestId('home-hero').locator('.home-hero__aside a[href]').count();
  expect(linksInArea).toBeLessThanOrEqual(1);
}
);
