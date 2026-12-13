import { expect, Page, test } from '@playwright/test';
import { DESKTOPS, openPage, PHONES } from './support/stub';

/**
 * Quality guards: image weight and alt text, lazy loading, layout shift, console cleanliness, keyboard use with a sticky
 * header, tap-target size and text contrast. Thresholds are deliberately loose enough to be stable and tight enough to
 * catch the regressions that happened (a 1.6 MB hero photo, unlabelled controls, focus hidden behind the header).
 */
const MB = 1024 * 1024;

test('no console or page errors, no failed or 4xx/5xx requests while loading and scrolling the home', async ({ page }) => {
  const log = await openPage(page, { ...PHONES[3], lang: 'en', ai: true });
  for (let y = 0; y <= 4000; y += 700) { await page.evaluate(v => window.scrollTo(0, v), y); await page.waitForTimeout(40); }
  // The two 401s of an anonymous visit are filtered by the stub; the browser still prints a console line for them.
  const consoleErrors = log.consoleErrors.filter(m => !/status of 401/.test(m));
  expect(log.pageErrors, 'uncaught exceptions').toEqual([]);
  expect(consoleErrors, 'console errors').toEqual([]);
  expect(log.failedRequests, 'failed requests').toEqual([]);
  expect(log.badResponses, 'HTTP errors').toEqual([]);
});

test('images: every one has alt text (or is decorative), the page does not ship heavy assets', async ({ page }) => {
  const sizes: { url: string; bytes: number }[] = [];
  page.on('response', async r => {
    if (r.request().resourceType() !== 'image') return;
    const len = Number(r.headers()['content-length'] ?? (await r.body().catch(() => Buffer.alloc(0))).length);
    sizes.push({ url: r.url(), bytes: len });
  });
  await openPage(page, { ...PHONES[3], lang: 'en', ai: true });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);

  const missing = await page.evaluate(() =>
    Array.from(document.images)
      .filter(i => i.getAttribute('alt') === null || (i.getAttribute('alt') === '' && !i.closest('[aria-hidden="true"]') && i.getAttribute('role') !== 'presentation' && !i.closest('a[aria-label], button[aria-label]')))
      .map(i => i.currentSrc || i.src));
  expect(missing, 'images without alt text').toEqual([]);

  const own = sizes.filter(s => !s.url.startsWith('https://img.test'));
  const tooBig = own.filter(s => s.bytes > 300 * 1024);
  expect(tooBig, 'one image over 300 KB').toEqual([]);
  expect(own.reduce((n, s) => n + s.bytes, 0), 'total image bytes of the page itself').toBeLessThan(1 * MB);
});

test('images below the first screen are lazy, so they are not fetched early', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en' });
  const eager = await page.evaluate(() =>
    Array.from(document.images)
      .filter(i => i.getBoundingClientRect().top + window.scrollY > innerHeight * 1.5 && i.loading !== 'lazy')
      .map(i => i.currentSrc || i.src));
  expect(eager, 'below-the-fold images that load eagerly').toEqual([]);
});

// Every case in its own page, so the "last answer" layout hint (hn.homeCards.last) never leaks from one case to the next.
// first visit: a card may or may not come; "none+none": a returning visitor whose last answer was empty and still is.
const CLS_CASES = [
  { name: 'phone, no card (first visit)', size: PHONES[3], cards: 'none', seed: null },
  { name: 'desktop, no card (first visit)', size: DESKTOPS[1], cards: 'none', seed: null },
  { name: 'phone, campaign (first visit)', size: PHONES[3], cards: 'campaign', seed: null },
  { name: 'desktop, campaign (first visit)', size: DESKTOPS[1], cards: 'campaign', seed: null },
  { name: 'desktop, matched listing (first visit)', size: DESKTOPS[1], cards: 'listing', seed: null },
  { name: 'phone, no card (returning, last answer was none)', size: PHONES[3], cards: 'none', seed: 'none' },
  { name: 'desktop, no card (returning, last answer was none)', size: DESKTOPS[1], cards: 'none', seed: 'none' },
  { name: 'phone, campaign (returning, last answer was cards)', size: PHONES[3], cards: 'campaign', seed: 'cards' }
] as const;

for (const c of CLS_CASES) {
  test(`layout shift while loading and scrolling stays under 0.1: ${c.name}`, async ({ page }) => {
    await page.addInitScript(seed => {
      (window as unknown as { __cls: number }).__cls = 0;
      if (seed) localStorage.setItem('hn.homeCards.last', seed);
      new PerformanceObserver(list => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    }, c.seed);
    await openPage(page, { ...c.size, lang: 'ar', ai: true, cards: c.cards });
    for (let y = 0; y <= 3000; y += 600) { await page.evaluate(v => window.scrollTo(0, v), y); await page.waitForTimeout(60); }
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(0.1);
  });
}

test('keyboard: Tab reaches the search button early, and focus is never hidden behind the sticky header', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en' });
  const hidden: string[] = [];
  let reachedSubmitAt = -1;
  let stopsWithoutOptions = 0;
  for (let i = 1; i <= 120; i++) {
    await page.keyboard.press('Tab');
    const f = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const r = el.getBoundingClientRect();
      const hb = document.querySelector('[data-testid="site-header"]')!.getBoundingClientRect().bottom;
      const cs = getComputedStyle(el);
      return { id: el.dataset['testid'] ?? el.id ?? el.tagName, top: r.top, hb, isOption: el.classList.contains('combo__option'), inHeader: !!el.closest('[data-testid="site-header"], #mobile-navigation-drawer'), outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0, shadow: cs.boxShadow !== 'none' };
    });
    if (!f) continue;
    if (!f.isOption) stopsWithoutOptions++;
    if (!f.inHeader && f.top < f.hb - 1) hidden.push(`${f.id} top ${Math.round(f.top)} < header ${Math.round(f.hb)}`);
    if (f.id === 'home-search-submit') { reachedSubmitAt = i; expect(f.outline || f.shadow, 'the focused search button shows a focus ring').toBe(true); break; }
  }
  expect(reachedSubmitAt, 'Tab presses to reach the search button').toBeGreaterThan(0);
  // The shared combo box keeps every option focusable, so the raw Tab count grows with the number of
  // governorates/types in the data. What matters for the page is that nothing else sits in front of the search:
  // header (brand + menu) + the five search controls + the button.
  expect(stopsWithoutOptions, 'Tab stops before the search button, combo options not counted').toBeLessThanOrEqual(9);
  expect(hidden, 'focused elements hidden behind the header').toEqual([]);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/properties/);
});

test('keyboard: tabbing through the whole home never lands behind the sticky header', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en' });
  const hidden: string[] = [];
  for (let i = 0; i < 90; i++) {
    await page.keyboard.press('Tab');
    const f = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const hb = document.querySelector('[data-testid="site-header"]')!.getBoundingClientRect().bottom;
      return { label: (el.getAttribute('data-testid') ?? el.textContent ?? '').trim().slice(0, 30), top: el.getBoundingClientRect().top, hb, inHeader: !!el.closest('[data-testid="site-header"], #mobile-navigation-drawer, [role="dialog"]') };
    });
    if (f && !f.inHeader && f.top < f.hb - 1) hidden.push(`${f.label}: ${Math.round(f.top)} < ${Math.round(f.hb)}`);
  }
  expect(hidden).toEqual([]);
});

test('tap targets: primary controls are at least 44px tall on a phone, every control at least 24px', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en', ai: true });
  const small = await page.evaluate(() => {
    const primary = '[data-testid="home-search-submit"], #heroSearchCity, #heroSearchType, #home-searchMaxPrice, #home-searchListingType, [data-testid="home-request-buy"], [data-testid="home-request-rent"], [data-testid="home-owners-cta"], [data-testid="ai-fab"], [data-testid="nav-menu-button"]';
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll(primary))) { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height < 44) out.push(`primary ${(el as HTMLElement).dataset['testid'] ?? el.id}: ${Math.round(r.width)}x${Math.round(r.height)}`); }
    for (const el of Array.from(document.querySelectorAll('[data-testid="home"] :is(a.btn, button, select, input), [data-testid="site-header"] :is(button, a)'))) {
      const r = el.getBoundingClientRect(); if (r.width === 0 || el.closest('.mobile-drawer')) continue;
      if (r.height < 24 || r.width < 24) out.push(`any ${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 20)}": ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  expect(small).toEqual([]);
});

async function lowContrast(page: Page) {
  return page.evaluate(() => {
    const parse = (s: string) => { const m = s.match(/rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)(?:[,/ ]+([\d.]+))?/); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
    const lin = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const dark = document.documentElement.dataset['theme'] === 'dark';
    const canvas = dark ? [10, 10, 12] : [248, 250, 252];
    /** Background actually behind the text: nearest opaque colour; for a gradient, its first colour stop. */
    const bgOf = (el: Element): number[] => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage && cs.backgroundImage.includes('gradient')) { const g = cs.backgroundImage.match(/rgba?\([^)]+\)/); if (g) { const c = parse(g[0])!; if (c[3] >= 0.99) return c.slice(0, 3); } }
        const c = parse(cs.backgroundColor);
        if (c && c[3] >= 0.99) return c.slice(0, 3);
      }
      return canvas;
    };
    const out: string[] = [];
    const seen = new Set<string>();
    for (const el of Array.from(document.querySelectorAll('[data-testid="home"] :is(h1,h2,h3,p,a,button,label,strong,small,span,li), [data-testid="site-footer"] :is(a,p,span,small,h3), [data-testid="site-header"] :is(a,button,span)'))) {
      if (![...el.childNodes].some(n => n.nodeType === 3 && (n.textContent ?? '').trim())) continue;
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      if (r.width < 2 || cs.visibility === 'hidden' || cs.display === 'none' || el.closest('.mobile-drawer, [aria-hidden="true"]') || (el as HTMLInputElement).disabled) continue;
      const fg = parse(cs.color); if (!fg) continue;
      const bg = bgOf(el); const a = fg[3];
      const f = [0, 1, 2].map(k => fg[k] * a + bg[k] * (1 - a));
      const ratio = (Math.max(lum(f), lum(bg)) + 0.05) / (Math.min(lum(f), lum(bg)) + 0.05);
      const size = parseFloat(cs.fontSize); const large = size >= 24 || (size >= 18.66 && +cs.fontWeight >= 700);
      if (ratio < (large ? 3 : 4.5)) { const key = `${cs.color}|${bg}`; if (!seen.has(key)) { seen.add(key); out.push(`${ratio.toFixed(2)} "${(el.textContent ?? '').trim().slice(0, 28)}" ${cs.color} on ${bg.map(Math.round)}`); } }
    }
    return out;
  });
}

for (const theme of ['light', 'dark'] as const) {
  for (const size of [PHONES[3], DESKTOPS[1]]) {
    test(`text contrast meets WCAG AA (${theme}, ${size.name})`, async ({ page }) => {
      await openPage(page, { ...size, lang: 'en', theme });
      expect(await lowContrast(page)).toEqual([]);
    });
  }
}
