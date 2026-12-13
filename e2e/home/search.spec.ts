import { expect, Page, test } from '@playwright/test';
import { DESKTOPS, openPage, PHONES } from './support/stub';

/**
 * Search guards. Named regressions: the search used to start at y=623 of an 844px phone (hero 1122px tall, smart
 * cards and a request chip above it); now it must be the first functional element after the header, fully inside the
 * first screen, usable, and nothing may sit on top of it.
 */
const ALL = [...PHONES, ...DESKTOPS];
const FIELDS = ['#heroSearchCity', '#heroSearchType', '#home-searchMaxPrice', '#home-searchListingType'] as const;

const onTop = (page: Page, selector: string) =>
  page.locator(selector).evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (el === hit || el.contains(hit) || hit.contains(el) || !!hit.closest('.hero-search__field')?.contains(el));
  });

for (const size of ALL) {
  test(`search is the first thing after the header and fully on the first screen @${size.name}`, async ({ page }) => {
    await openPage(page, { ...size, lang: 'ar', ai: true });
    const header = (await page.getByTestId('site-header').boundingBox())!;
    const search = (await page.getByTestId('home-search').boundingBox())!;
    const submit = (await page.getByTestId('home-search-submit').boundingBox())!;
    const hero = (await page.getByTestId('home-hero').boundingBox())!;

    // Directly after the header: the hero is the first block of the page and the search is in it, above the smart cards.
    expect(await page.locator('[data-testid="home"] > *').first().getAttribute('data-testid')).toBe('home-hero');
    expect(hero.y).toBeGreaterThanOrEqual(header.y + header.height - 1);

    // Every field and the button are inside the first screen: no scrolling needed to search.
    expect(search.y, 'search starts below the header').toBeGreaterThanOrEqual(header.y + header.height - 1);
    expect(submit.y + submit.height, `submit button bottom (${Math.round(submit.y + submit.height)}px) inside ${size.height}px`).toBeLessThanOrEqual(size.height);
    for (const f of FIELDS) {
      const b = (await page.locator(f).boundingBox())!;
      expect(b.y + b.height, `${f} inside the first screen`).toBeLessThanOrEqual(size.height);
      expect(b.x, `${f} not cut on the left`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, `${f} not cut on the right`).toBeLessThanOrEqual(size.width + 0.5);
    }

    // The hero is a short block: never the 1122px wall of the old page.
    const phone = size.width < 700;
    expect(hero.height, `hero ${Math.round(hero.height)}px`).toBeLessThanOrEqual(size.height * (phone ? 0.95 : 0.75));

    // Nothing (the AI button, a banner, the header) sits on top of a field or the button.
    for (const f of [...FIELDS, '[data-testid="home-search-submit"]']) expect(await onTop(page, f), `${f} is covered`).toBe(true);
  });
}

test('the search works: all four filters reach the results page, and nothing is removed from the form', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en' });
  await page.locator('#heroSearchCity').click();
  await page.getByRole('option', { name: 'Damascus' }).click();
  await page.locator('#heroSearchType').click();
  await page.getByRole('option', { name: 'Villa' }).click();
  await page.locator('#home-searchMaxPrice').selectOption({ index: 2 });
  await page.locator('#home-searchListingType').selectOption('ForRent');
  await page.getByTestId('home-search-submit').click();

  await expect(page).toHaveURL(/\/properties\?/);
  const q = new URL(page.url()).searchParams;
  expect(q.get('governorateId')).toBe('1');
  expect(q.get('propertyTypeId')).toBe('2');
  expect(q.get('listingType')).toBe('ForRent');
  expect(q.get('maxPrice')).toBe('1000');
});

test('an empty search still opens the results page without filters', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en' });
  await page.getByTestId('home-search-submit').click();
  await expect(page).toHaveURL(/\/properties(\?.*)?$/);
  expect(new URL(page.url()).searchParams.get('listingType')).toBeNull();
});

test('the search stays reachable with the keyboard alone (label for every field)', async ({ page }) => {
  await openPage(page, { ...DESKTOPS[1], lang: 'en' });
  for (const f of FIELDS) {
    const id = f.slice(1);
    await expect(page.locator(`label[for="${id}"]`), `${f} has a label`).toBeVisible();
    await page.locator(f).focus();
    await expect(page.locator(f)).toBeFocused();
  }
});
