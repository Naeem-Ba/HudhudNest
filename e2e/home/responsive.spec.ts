import { expect, Page, test } from '@playwright/test';
import { DESKTOPS, LANGS, openPage, PHONES } from './support/stub';

/**
 * Layout guards on every phone and desktop size: no horizontal overflow, nothing cut at the page edge, no stretched
 * image, no clipped text, no overlapping controls, the AI button never on top of something the visitor must press.
 */
const ALL = [...PHONES, ...DESKTOPS];

/** Elements that stick out of the page sideways, ignoring content inside a deliberate scroller (the phone card rail). */
const overflowing = (page: Page) =>
  page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const out: string[] = [];
    const inScroller = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true;
      }
      return false;
    };
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const r = el.getBoundingClientRect();
      // The closed main menu waits outside the screen on purpose.
      if (r.width === 0 || r.height === 0 || getComputedStyle(el).position === 'fixed' || el.closest('.mobile-drawer, #mobile-navigation-drawer')) continue;
      if ((r.right > W + 1 || r.left < -1) && !inScroller(el)) out.push(`${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).split(' ')[0]} [${Math.round(r.left)}..${Math.round(r.right)}] of ${W}`);
    }
    return { scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, W, out: out.slice(0, 8) };
  });

for (const size of ALL) {
  test.describe(`layout @${size.name}`, () => {
    test('no horizontal overflow and nothing cut at the page edge (ar, en, de, tr)', async ({ page }) => {
      for (const lang of LANGS) {
        await openPage(page, { ...size, lang, ai: true });
        const o = await overflowing(page);
        expect(o.scrollWidth, `${lang}: page wider than the screen`).toBeLessThanOrEqual(o.W);
        expect(o.bodyScrollWidth, `${lang}: body wider than the screen`).toBeLessThanOrEqual(o.W);
        expect(o.out, `${lang}: elements outside the screen`).toEqual([]);
      }
    });

    test('images are not stretched, text is not clipped, controls do not overlap', async ({ page }) => {
      await openPage(page, { ...size, lang: 'de', ai: true });
      await page.getByTestId('site-footer').scrollIntoViewIfNeeded();
      const problems = await page.evaluate(() => {
        const out: string[] = [];
        const vis = (el: Element) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
        // 1. images that are drawn with a different ratio than the file (object-fit: fill) = stretched
        for (const img of Array.from(document.images)) {
          if (!vis(img) || !img.naturalWidth || img.loading === 'lazy' && !img.complete) continue;
          const fit = getComputedStyle(img).objectFit;
          if (fit !== 'fill' || img.src.endsWith('.svg')) continue;
          const r = img.getBoundingClientRect();
          const drawn = r.width / r.height; const nat = img.naturalWidth / img.naturalHeight;
          if (Math.abs(drawn - nat) / nat > 0.02) out.push(`stretched image ${img.currentSrc.split('/').pop()} drawn ${drawn.toFixed(2)} file ${nat.toFixed(2)}`);
        }
        // 2. text cut by its own box (overflow hidden/clip with content wider than the box, and no ellipsis chosen on purpose)
        for (const el of Array.from(document.querySelectorAll('[data-testid="home"] :is(h1,h2,h3,p,a,button,label,strong,small), [data-testid="site-header"] :is(a,button)'))) {
          if (!vis(el)) continue;
          const cs = getComputedStyle(el);
          if (cs.overflowX !== 'visible' && cs.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.push(`clipped text: ${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 30)}"`);
        }
        // 3. controls that overlap each other (buttons, links styled as buttons, form fields) by more than a hairline
        const ctrls = Array.from(document.querySelectorAll('[data-testid="home"] :is(.btn, button, select, input, .explore__tile, .explore__all)')).filter(vis);
        for (let i = 0; i < ctrls.length; i++) for (let j = i + 1; j < ctrls.length; j++) {
          const a = ctrls[i], b = ctrls[j];
          if (a.contains(b) || b.contains(a) || (a.closest('.combo') && a.closest('.combo') === b.closest('.combo'))) continue; // the arrow lives inside its own field by design
          const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
          const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left); const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
          if (w > 2 && h > 2) out.push(`overlap: ${(a.textContent ?? '').trim().slice(0, 18)} / ${(b.textContent ?? '').trim().slice(0, 18)}`);
        }
        return out;
      });
      expect(problems).toEqual([]);
    });

    test('the AI button never sits on a search field, a call to action or a footer link (ar, en, de, tr)', async ({ page }) => {
      for (const lang of LANGS) {
        await openPage(page, { ...size, lang, ai: true });
        const fab = page.getByTestId('ai-fab');
        await expect(fab).toBeVisible();
        const targets = [
          '#heroSearchCity', '#heroSearchType', '#home-searchMaxPrice', '#home-searchListingType', '[data-testid="home-search-submit"]',
          '[data-testid="home-request-buy"]', '[data-testid="home-request-rent"]', '[data-testid="home-owners-cta"]', '[data-testid="home-owners-office"]',
          '[data-testid="home-all-services"]', '[data-testid="home-view-all"]', '[data-testid="footer-privacy"]', '[data-testid="footer-terms"]', '[data-testid="footer-impressum"]'
        ];
        for (const t of targets) {
          const el = page.locator(t).first();
          await el.evaluate(e => e.scrollIntoView({ block: 'center' }));
          const covered = await page.evaluate(sel => {
            const el = document.querySelector(sel)!;
            const fab = document.querySelector('[data-testid="ai-fab"]')!.getBoundingClientRect();
            const r = el.getBoundingClientRect();
            const w = Math.min(r.right, fab.right) - Math.max(r.left, fab.left); const h = Math.min(r.bottom, fab.bottom) - Math.max(r.top, fab.top);
            return w > 0 && h > 0;
          }, t);
          expect(covered, `AI button covers ${t}`).toBe(false);
        }
        // …and at the very end of the page the last footer line is clear of it.
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const lastClear = await page.evaluate(() => {
          const fab = document.querySelector('[data-testid="ai-fab"]')!.getBoundingClientRect();
          // Measure the text itself (a paragraph's box is wider than its words).
          const walker = document.createTreeWalker(document.querySelector('[data-testid="site-footer"]')!, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!(n.textContent ?? '').trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            for (const r of Array.from(range.getClientRects())) {
              if (r.width < 1) continue;
              if (Math.min(r.right, fab.right) - Math.max(r.left, fab.left) > 0 && Math.min(r.bottom, fab.bottom) - Math.max(r.top, fab.top) > 0) return false;
            }
          }
          return true;
        });
        expect(lastClear, 'AI button covers footer text at the end of the page').toBe(true);

      }
    });
  });
}

test('the assistant button costs no page height: the footer clears it sideways, and only where it is on the page', async ({ page, context }) => {
  for (const size of [PHONES[0], PHONES[3]]) {
    for (const path of ['/', '/home']) {
      await openPage(page, { ...size, lang: 'de', ai: false, path });
      const without = await page.evaluate(() => document.documentElement.scrollHeight);
      expect(await page.evaluate(() => document.body.classList.contains('has-ai-fab')), 'no button, no class').toBe(false);

      const other = await context.newPage();
      await openPage(other, { ...size, lang: 'de', ai: true, path });
      await expect(other.getByTestId('ai-fab')).toBeVisible();
      expect(await other.evaluate(() => document.body.classList.contains('has-ai-fab'))).toBe(true);
      const withButton = await other.evaluate(() => document.documentElement.scrollHeight);
      await other.close();
      // At most one extra wrapped line of the long German copyright text, never the old 80px block.
      expect(withButton - without, `extra height at ${size.width}px on ${path}`).toBeLessThanOrEqual(24);
    }
  }
});

test('the home has no unjustified empty gap between its sections', async ({ page }) => {
  for (const size of [PHONES[3], DESKTOPS[1]]) {
    await openPage(page, { ...size, lang: 'en' });
    const gaps = await page.evaluate(() => {
      const secs = Array.from(document.querySelectorAll('[data-testid="home"] > section')).map(s => s.getBoundingClientRect());
      return secs.slice(1).map((r, i) => r.top - secs[i].bottom);
    });
    for (const g of gaps) expect(g, `gap between home sections at ${size.width}px`).toBeLessThanOrEqual(8);
    const empty = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="home"] > section')).filter(s => s.getBoundingClientRect().height > 700 && (s.textContent ?? '').trim().length < 40).length);
    expect(empty).toBe(0);
  }
});

test('full-width bands reach both screen edges; the other pages keep their gutter', async ({ page }) => {
  for (const size of [PHONES[3], DESKTOPS[1]]) {
    await openPage(page, { ...size, lang: 'en' });
    for (const id of ['home-hero', 'home-request', 'home-owners']) {
      const b = (await page.getByTestId(id).boundingBox())!;
      expect(b.x, `${id} left edge`).toBeLessThanOrEqual(0.5);
      expect(b.x + b.width, `${id} right edge`).toBeGreaterThanOrEqual(size.width - 0.5);
    }
    await expect(page.getByTestId('page-container')).toHaveClass(/page-container--full/);
    await page.goto('/offices');
    await expect(page.getByTestId('page-container')).not.toHaveClass(/page-container--full/);
    const pad = await page.getByTestId('page-container').evaluate(el => parseFloat(getComputedStyle(el).paddingInlineStart));
    expect(pad, 'other pages keep the 20px shell padding').toBe(20);
  }
});
