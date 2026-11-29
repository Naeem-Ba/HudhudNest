import { test, expect, Page } from '@playwright/test';

/**
 * Legal navigation: privacy policy, terms and imprint must be reachable without signing in from the footer
 * (desktop) and the side drawer (mobile), in every supported language, and keep working after a language change.
 * The API is not needed (legal pages are static). Run against a build:
 *   E2E_BASE_URL=http://localhost:4310 npx playwright test e2e/legal-links.spec.ts
 */
const LANGS = ['ar', 'en', 'de', 'tr'] as const;
const LEGAL = ['/privacy-policy', '/terms-of-service', '/impressum'];

async function open(page: Page, lang: string, path = '/home') {
  await page.addInitScript((l) => { try { localStorage.setItem('lang', l); } catch { /* ignore */ } }, lang);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
}

for (const lang of LANGS) {
  test(`desktop footer legal links (${lang})`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, lang);
    const links = page.locator('[data-testid="footer-legal"] a');
    await links.first().scrollIntoViewIfNeeded();
    await expect(links).toHaveCount(4);
    for (const href of LEGAL) {
      const a = page.locator(`[data-testid="footer-legal"] a[href="${href}"]`);
      await expect(a).toBeVisible();
      const text = (await a.innerText()).trim();
      expect(text.length).toBeGreaterThan(2);
      expect(text).not.toMatch(/^[A-Z_]+\.[A-Z_.]+$/); // not a raw translation key
    }
    await page.locator('[data-testid="footer-privacy"]').click();
    await expect(page).toHaveURL(/\/privacy-policy/);
    await expect(page.locator('h1').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test(`mobile drawer legal links (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page, lang);
    await page.locator('button[aria-controls="mobile-navigation-drawer"]').click();
    const group = page.locator('[data-testid="drawer-legal"]');
    await group.scrollIntoViewIfNeeded();
    for (const href of LEGAL) await expect(group.locator(`a[href="${href}"]`)).toBeVisible();
    await group.locator('[data-testid="drawer-terms"]').click();
    await expect(page).toHaveURL(/\/terms-of-service/);
    await expect(page.locator('h1').first()).toBeVisible();
  });
}

test('legal routes load without sign-in and /datenschutz redirects', async ({ page }) => {
  for (const path of ['/privacy-policy', '/terms-of-service', '/impressum']) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(path));
    await expect(page.locator('h1').first()).toBeVisible();
  }
  await page.goto('/datenschutz');
  await expect(page).toHaveURL(/privacy-policy/);
});

test('footer links survive a language change', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page, 'en');
  await page.locator('button[aria-controls="mobile-navigation-drawer"]').click();
  await page.locator('.mobile-lang__btn', { hasText: 'Deutsch' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await page.keyboard.press('Escape');
  const footer = page.locator('[data-testid="footer-legal"]');
  await footer.scrollIntoViewIfNeeded();
  await expect(footer.locator('a[href="/impressum"]')).toHaveText('Impressum');
  await expect(footer.locator('a[href="/privacy-policy"]')).toHaveText('Datenschutzerklärung');
});

test('no horizontal overflow on home at key widths, LTR and RTL', async ({ page }) => {
  for (const lang of ['ar', 'en']) {
    await open(page, lang);
    for (const w of [360, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width: w, height: 900 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${lang} @${w}`).toBeLessThanOrEqual(0);
    }
  }
});
