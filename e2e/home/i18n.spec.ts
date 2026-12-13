import { expect, test } from '@playwright/test';
import { LANGS, openPage, PHONES, DESKTOPS } from './support/stub';

/**
 * Language guards for ar (RTL) and en / de / tr (LTR): direction, logo side, icon order, no raw translation key, no
 * Arabic left over in another language, headings and buttons that wrap sensibly, no overflow.
 */
const RTL = new Set(['ar']);
const SIZES = [PHONES[1], PHONES[3], DESKTOPS[1]];

for (const lang of LANGS) {
  for (const size of SIZES) {
    test(`${lang} @${size.name}: direction, logo side, icon order, no overflow, no raw keys`, async ({ page }) => {
      await openPage(page, { ...size, lang, ai: true });
      const rtl = RTL.has(lang);

      await expect(page.locator('html')).toHaveAttribute('dir', rtl ? 'rtl' : 'ltr');
      await expect(page.locator('html')).toHaveAttribute('lang', lang);

      // The logo sits at the start edge: right half in RTL, left half in LTR.
      const logo = (await page.getByTestId('site-header').getByTestId('brand-logo').boundingBox())!;
      const centre = logo.x + logo.width / 2;
      if (rtl) expect(centre, 'logo on the right in Arabic').toBeGreaterThan(size.width / 2);
      else expect(centre, 'logo on the left').toBeLessThan(size.width / 2);

      // The search icon comes before the label in reading order (right of it in RTL, left of it in LTR).
      const order = await page.getByTestId('home-search-submit').evaluate(btn => {
        const svg = btn.querySelector('svg')!.getBoundingClientRect();
        const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
        let text: DOMRect | null = null;
        for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n.textContent ?? '').trim()) { const r = document.createRange(); r.selectNodeContents(n); text = r.getBoundingClientRect(); }
        return { svg: svg.left + svg.width / 2, text: text ? text.left + text.width / 2 : NaN };
      });
      if (rtl) expect(order.svg, 'icon right of the label').toBeGreaterThan(order.text);
      else expect(order.svg, 'icon left of the label').toBeLessThan(order.text);

      // Nothing sticks out sideways, in any language.
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(wide, 'horizontal overflow').toBeLessThanOrEqual(0);

      // No raw translation key (HOME.xxx.YYY) and no placeholder text reached the screen.
      const text = await page.locator('body').innerText();
      expect(text.match(/\b[A-Z][A-Z0-9_]{2,}(\.[A-Za-z0-9_]+){1,}\b/g) ?? [], 'raw translation keys on the page').toEqual([]);
      expect(text).not.toMatch(/undefined|\[object|NaN|\{\{/);
    });
  }

  test(`${lang}: hard-coded text check, heading and buttons wrap sensibly (360px)`, async ({ page }) => {
    await openPage(page, { ...PHONES[1], lang });
    // Arabic letters belong to Arabic only (listing fixtures and place names are English in the stub).
    const body = await page.locator('[data-testid="site-header"], [data-testid="home"], [data-testid="site-footer"]').evaluateAll(els => els.map(e => (e as HTMLElement).innerText).join('\n'));
    if (lang === 'ar') expect(body).toMatch(/[؀-ۿ]/);
    else expect(body.match(/[؀-ۿ]+/g) ?? [], 'Arabic text left on a non-Arabic page').toEqual([]);

    const h1 = await page.locator('h1').first().evaluate(h => { const cs = getComputedStyle(h); return { lines: Math.round(h.getBoundingClientRect().height / parseFloat(cs.lineHeight === 'normal' ? String(parseFloat(cs.fontSize) * 1.3) : cs.lineHeight)), clipped: h.scrollWidth > h.clientWidth + 1 }; });
    expect(h1.lines, 'headline lines at 360px').toBeLessThanOrEqual(4);
    expect(h1.clipped).toBe(false);

    const buttons = await page.locator('[data-testid="home"] .btn, [data-testid="home-search-submit"]').evaluateAll(els =>
      els.filter(e => e.getBoundingClientRect().width > 0).map(e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return { h: r.height, line: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3, clipped: e.scrollWidth > e.clientWidth + 1, text: (e.textContent ?? '').trim().slice(0, 25) }; }));
    expect(buttons.length).toBeGreaterThan(2);
    for (const b of buttons) {
      expect(b.clipped, `"${b.text}" is cut`).toBe(false);
      expect(b.h, `"${b.text}" wraps to many lines`).toBeLessThanOrEqual(b.line * 3 + 40);
    }
  });
}

test('switching the language in the menu flips direction without reload and keeps the layout sound', async ({ page }) => {
  await openPage(page, { ...DESKTOPS[1], lang: 'en' });
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await page.getByTestId('nav-lang-button').click();
  await page.locator('.lang-menu [role="menuitem"]').first().click(); // Arabic is the first item
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide).toBeLessThanOrEqual(0);
  const logo = (await page.getByTestId('site-header').getByTestId('brand-logo').boundingBox())!;
  expect(logo.x + logo.width / 2).toBeGreaterThan(DESKTOPS[1].width / 2);
});
