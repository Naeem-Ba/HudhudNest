import { expect, test } from '@playwright/test';
import { DESKTOPS, openPage, PHONES } from './support/stub';

/**
 * Visual regression of the home page against approved reference screenshots (e2e/home/__screenshots__/visual.spec.ts/).
 * The page is rendered with the stubbed API (fixed listings and fixed drawings for photos), animations off, fonts loaded.
 *
 * Baselines are NEVER written by a normal run (`updateSnapshots: 'none'` in playwright.home.config.ts): a missing or
 * different image fails the test. A person looks at the diff and, if the change is intended, runs
 * `npm run test:home:update` and commits the new images in the same change.
 * Tolerance: up to 2% of pixels may differ (anti-aliasing between machines), nothing more.
 */
const shot = { maxDiffPixelRatio: 0.02 } as const;

test('home, full page, phone 390 (ar, light)', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'ar' });
  await expect(page).toHaveScreenshot('home-390-ar-light-full.png', { fullPage: true, ...shot });
});

test('home, full page, phone 360 (ar, light)', async ({ page }) => {
  await openPage(page, { ...PHONES[1], lang: 'ar' });
  await expect(page).toHaveScreenshot('home-360-ar-light-full.png', { fullPage: true, ...shot });
});

test('home, full page, desktop 1440 (ar, light)', async ({ page }) => {
  await openPage(page, { ...DESKTOPS[1], lang: 'ar' });
  await expect(page).toHaveScreenshot('home-1440-ar-light-full.png', { fullPage: true, ...shot });
});

test('home, first screen, phone 390 (en, LTR)', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en' });
  await expect(page).toHaveScreenshot('home-390-en-light-fold.png', shot);
});

test('home, first screen, phone 390 (ar, dark)', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'ar', theme: 'dark' });
  await expect(page).toHaveScreenshot('home-390-ar-dark-fold.png', shot);
});

test('home, header after scrolling 900px, phone 390 (the fixed header is part of the picture)', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'ar' });
  await page.evaluate(() => window.scrollTo(0, 900));
  await page.waitForTimeout(100);
  await expect(page).toHaveScreenshot('home-390-ar-light-scrolled.png', shot);
});
