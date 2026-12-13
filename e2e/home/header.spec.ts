import { expect, Locator, Page, test } from '@playwright/test';
import { DESKTOPS, openPage, PHONES } from './support/stub';

/**
 * Header guards. Named regressions: the header must stay fixed while scrolling (it used to scroll away with the page
 * because `position: sticky` sat inside a host box of the same height), must not cover content, and the logo must keep
 * its own proportions and never fall back to the placeholder image.
 */
const SIZES = [PHONES[0], PHONES[3], DESKTOPS[1]];
const SCROLLS = [300, 900, 1800];

const header = (page: Page) => page.getByTestId('site-header');

async function scrollTo(page: Page, y: number) {
  await page.evaluate(v => window.scrollTo(0, v), y);
  await page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

/** The visible logo image inside `scope`: ratio of the drawn box equals the file's own ratio and the file really loaded. */
async function expectSoundLogo(scope: Locator) {
  // The footer logo is lazy: give the browser the moment it needs after the scroll.
  await expect
    .poll(() => scope.locator('img').evaluateAll(imgs => imgs.some(i => i.getBoundingClientRect().width > 0 && (i as HTMLImageElement).naturalWidth > 0)))
    .toBe(true);
  const info = await scope.locator('img').evaluateAll(imgs =>
    imgs
      .map(i => ({ el: i as HTMLImageElement, r: i.getBoundingClientRect() }))
      .filter(x => x.r.width > 0 && x.r.height > 0 && getComputedStyle(x.el).visibility !== 'hidden')
      .map(({ el, r }) => ({ src: el.currentSrc, w: r.width, h: r.height, nw: el.naturalWidth, nh: el.naturalHeight }))
  );
  expect(info.length, 'exactly one logo is visible at a time').toBe(1);
  const l = info[0];
  expect(l.src, 'the original logo file, not the fallback image').not.toContain('no-image');
  expect(l.nw, 'the logo file loaded').toBeGreaterThan(0);
  const drawn = l.w / l.h;
  const natural = l.nw / l.nh;
  expect(Math.abs(drawn - natural) / natural, `drawn ratio ${drawn.toFixed(3)} vs file ${natural.toFixed(3)}`).toBeLessThan(0.02);
  expect(l.w, 'logo is readable').toBeGreaterThan(90);
}

for (const size of SIZES) {
  test.describe(`header @${size.name}`, () => {
    test('is at the top, keeps its place and height while scrolling, never covers content', async ({ page }) => {
      await openPage(page, { ...size, lang: 'en' });
      const h0 = (await header(page).boundingBox())!;
      expect(Math.abs(h0.y)).toBeLessThanOrEqual(0.5);
      expect(h0.height).toBeGreaterThan(40);

      // Nothing sits between the header and the hero, and the hero does not start under the header.
      const hero = (await page.getByTestId('home-hero').boundingBox())!;
      expect(hero.y).toBeGreaterThanOrEqual(h0.y + h0.height - 1);

      for (const y of SCROLLS) {
        await scrollTo(page, y);
        const b = (await header(page).boundingBox())!;
        expect(Math.abs(b.y), `header top after scrolling ${y}px`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(b.height - h0.height), `header height after scrolling ${y}px`).toBeLessThanOrEqual(0.5);
        // The page really scrolled (the test is not passing on a short page), and the header is the top-most thing at its centre.
        expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
        const topmost = await page.evaluate(() => {
          const h = document.querySelector('[data-testid="site-header"]')!.getBoundingClientRect();
          const el = document.elementFromPoint(innerWidth / 2, h.height / 2);
          return !!el?.closest('[data-testid="site-header"]');
        });
        expect(topmost, `something covers the header at ${y}px`).toBe(true);
      }
    });

    test('language menu and the main menu open above the page, also after scrolling', async ({ page }) => {
      await openPage(page, { ...size, lang: 'en' });
      await scrollTo(page, 900);

      // On a phone the language switch lives inside the main menu (by design); only the wide header has the dropdown.
      const langButton = page.getByTestId('nav-lang-button');
      if (await langButton.isVisible()) {
        await langButton.click();
        const menu = page.locator('.lang-menu');
        await expect(menu).toBeVisible();
        const menuOnTop = await menu.evaluate(m => {
          const r = m.getBoundingClientRect();
          const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!el && m.contains(el);
        });
        expect(menuOnTop, 'language menu is covered by page content').toBe(true);
        await page.keyboard.press('Escape');
      }

      await page.getByTestId('nav-menu-button').click();
      const drawer = page.locator('#mobile-navigation-drawer');
      await expect(drawer).toBeVisible();
      const drawerOnTop = await drawer.evaluate(d => {
        const r = d.getBoundingClientRect();
        const el = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 200));
        return !!el && d.contains(el);
      });
      expect(drawerOnTop, 'main menu is covered by page content').toBe(true);
    });

    test('logo keeps its ratio, uses the real file, and the footer logo matches', async ({ page }) => {
      await openPage(page, { ...size, lang: 'en' });
      await expectSoundLogo(header(page));
      await page.getByTestId('site-footer').scrollIntoViewIfNeeded();
      await expectSoundLogo(page.getByTestId('footer-logo'));
    });
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`logo is sound in the ${theme} theme (header and footer, phone and desktop)`, async ({ page }) => {
    for (const size of [PHONES[1], DESKTOPS[1]]) {
      await openPage(page, { ...size, lang: 'ar', theme });
      if (theme === 'dark') await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expectSoundLogo(header(page));
      await page.getByTestId('site-footer').scrollIntoViewIfNeeded();
      await expectSoundLogo(page.getByTestId('footer-logo'));
    }
  });
}

test('the header height is the same on every page that uses the shell', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en' });
  const home = (await header(page).boundingBox())!;
  for (const path of ['/properties', '/offices', '/services']) {
    await page.goto(path);
    await expect(header(page)).toBeVisible();
    await scrollTo(page, 600);
    const b = (await header(page).boundingBox())!;
    expect(Math.abs(b.y), `${path}: header fixed at the top after scrolling`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(b.height - home.height), `${path}: header height`).toBeLessThanOrEqual(0.5);
  }
});
