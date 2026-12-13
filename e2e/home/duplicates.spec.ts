import { expect, Page, test } from '@playwright/test';
import { LANGS, openPage, PHONES, DESKTOPS } from './support/stub';

/**
 * One promotional slot per goal. Header and footer links are navigation and are allowed to repeat; inside the page
 * content each goal is offered exactly once. Named regression: /request x3, /property-form x2, /valuation x2,
 * /properties x3 on the old home, four outline buttons stacked in the hero.
 */
// The smart-card area (`home-slide`) shows ONLY what the server sends: a campaign the admin set (it may link anywhere) or a
// listing matched to the visitor. With neither there is no card at all (no stand-in "browse properties" link), so the
// counts below hold with the area empty, and the campaign state is checked on its own further down.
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
  // No stack of buttons in the hero, whatever the smart-card area holds.
  const heroPromoLinks = await page
    .getByTestId('home-hero')
    .locator('a.btn, a[href="/request"], a[href^="/request?"], a[href="/valuation"], a[href="/property-form"], a[href="/properties"]')
    .count();
  expect(heroPromoLinks).toBe(0);
});

test('no campaign and no matched listing: no card; wide screens get a governorate panel, phones keep a short hero', async ({ page }) => {
  await openPage(page, { ...DESKTOPS[1], lang: 'en', cards: 'none' });
  await expect(page.getByTestId('home-slide')).toHaveCount(0);
  const panel = page.getByTestId('home-areas');
  await expect(panel).toBeVisible();
  const hrefs = await panel.locator('a').evaluateAll(as => as.map(a => (a as HTMLAnchorElement).getAttribute('href')));
  expect(hrefs.length).toBeGreaterThan(0);
  // Every entry is a search by governorate: a different goal from the one plain "view all", so nothing is repeated.
  expect(hrefs.every(h => h!.startsWith('/properties?governorateId='))).toBe(true);
  expect(await page.getByTestId('home-hero').locator('a[href="/properties"]').count()).toBe(0);
  // The panel sits beside the search and is not taller than the left column (promise + search): it cannot make the hero taller.
  const s = (await page.getByTestId('home-search').boundingBox())!;
  const main = (await page.locator('.home-hero__main').boundingBox())!;
  const p = (await panel.boundingBox())!;
  expect(p.x + p.width <= s.x + 1 || s.x + s.width <= p.x + 1, 'panel beside the search').toBe(true);
  expect(p.height).toBeLessThanOrEqual(main.height + 1);

  await openPage(page, { ...PHONES[3], lang: 'en', cards: 'none' });
  await expect(page.getByTestId('home-areas')).toBeHidden();
  expect(await page.getByTestId('home-hero').boundingBox().then(b => b!.height), 'phone hero stays short').toBeLessThanOrEqual(PHONES[3].height * 0.6);
});

test('no card with the real number of governorates (14): the panel still fits beside the search in every language', async ({ page }) => {
  for (const lang of ['ar', 'en', 'de', 'tr'] as const) {
    await openPage(page, { ...DESKTOPS[1], lang, cards: 'none', governorates: 14 });
    const panel = page.getByTestId('home-areas');
    await expect(panel.locator('a')).toHaveCount(14);
    // The row is as tall as the left column (promise + search). The panel must never be what makes it taller.
    const main = (await page.locator('.home-hero__main').boundingBox())!;
    const p = (await panel.boundingBox())!;
    expect(p.height, `${lang}: the panel is not taller than the left column`).toBeLessThanOrEqual(main.height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${lang}: no horizontal overflow`).toBe(true);
  }
});

test('a campaign: the card shows and leads to the campaign, not to the listings; the page keeps one browse link', async ({ page }) => {
  await openPage(page, { ...DESKTOPS[1], lang: 'en', cards: 'campaign' });
  const slide = page.getByTestId('home-slide');
  await expect(slide).toHaveCount(1);
  await expect(slide).toHaveAttribute('href', '/pricing');
  await assertOnePerGoal(page);
  await expect(page.getByTestId('home-areas')).toHaveCount(0); // a card is there: no second block in its place
  // The hero keeps two columns: the search on one side, the card on the other, side by side.
  const s = (await page.getByTestId('home-search').boundingBox())!;
  const c = (await slide.boundingBox())!;
  expect(Math.abs(s.y - c.y) < 400 && (c.x + c.width <= s.x + 1 || s.x + s.width <= c.x + 1), 'card beside the search').toBe(true);
});

test('card links come from the server, not from the page: internal path with a query, https address, no address, and the listing id', async ({ page }) => {
  // Internal path with a query string: followed inside the app, not opened in a new tab.
  await openPage(page, { ...DESKTOPS[1], lang: 'en', cards: 'campaign', campaignLink: '/properties?governorateId=2&listingType=ForRent' });
  const internal = page.getByTestId('home-slide');
  await expect(internal).toHaveAttribute('href', '/properties?governorateId=2&listingType=ForRent');
  expect(await internal.getAttribute('target')).toBeNull();

  // An https address: new tab, opener cut.
  await openPage(page, { ...DESKTOPS[1], lang: 'en', cards: 'campaign', campaignLink: 'https://www.hudhudnest.com/ar/blog' });
  const external = page.getByTestId('home-slide');
  await expect(external).toHaveAttribute('href', 'https://www.hudhudnest.com/ar/blog');
  await expect(external).toHaveAttribute('target', '_blank');
  expect(await external.getAttribute('rel')).toContain('noopener');

  // A campaign with no address is a card, not a link.
  await openPage(page, { ...DESKTOPS[1], lang: 'en', cards: 'campaign', campaignLink: null });
  expect(await page.getByTestId('home-slide').evaluate(e => e.tagName)).not.toBe('A');

  // The listing card links to the id the server sent.
  await openPage(page, { ...DESKTOPS[1], lang: 'en', cards: 'listing', listingId: 'f3a1c2d4-0000-4000-8000-123456789abc' });
  await expect(page.getByTestId('home-slide')).toHaveAttribute('href', '/properties/f3a1c2d4-0000-4000-8000-123456789abc');
});

test('a matched listing: the card links to that listing', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en', cards: 'listing' });
  await expect(page.getByTestId('home-slide')).toHaveAttribute('href', /\/properties\/p1/);
  await assertOnePerGoal(page);
});
