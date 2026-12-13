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

// Nothing is stored for layout: every case is a first visit. The card answer is also delayed (0, 700 and 2500 ms) because the
// shift happens when the answer lands, and a stub that answers at once would hide it.
const CLS_CASES = [
  { name: 'phone, no card', size: PHONES[3], cards: 'none' },
  { name: 'desktop, no card', size: DESKTOPS[1], cards: 'none' },
  { name: 'phone, campaign', size: PHONES[3], cards: 'campaign' },
  { name: 'desktop, campaign', size: DESKTOPS[1], cards: 'campaign' },
  { name: 'desktop, matched listing', size: DESKTOPS[1], cards: 'listing' },
  { name: 'phone, matched listing', size: PHONES[3], cards: 'listing' },
  { name: 'small phone 320, no card', size: PHONES[0], cards: 'none' },
  { name: 'desktop 1280, no card', size: DESKTOPS[0], cards: 'none' }
] as const;

for (const c of CLS_CASES) {
  for (const delay of [0, 700, 2500]) {
    test(`layout shift while loading and scrolling stays under 0.1: ${c.name}, answer after ${delay} ms`, async ({ page }) => {
      await page.addInitScript(() => {
        (window as unknown as { __cls: number }).__cls = 0;
        new PerformanceObserver(list => {
          for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) (window as unknown as { __cls: number }).__cls += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
      });
      await openPage(page, { ...c.size, lang: 'ar', ai: true, cards: c.cards, cardsDelayMs: delay });
      await page.waitForTimeout(delay + 300);
      for (let y = 0; y <= 3000; y += 600) { await page.evaluate(v => window.scrollTo(0, v), y); await page.waitForTimeout(60); }
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(0.1);
    });
  }
}

test('keyboard: Tab reaches the search button early, and focus is never hidden behind the sticky header', async ({ page }) => {
  await openPage(page, { ...PHONES[3], lang: 'en', governorates: 14 });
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
  // Options of the combo box are not Tab stops (arrows move through them), so the count does not grow with the data:
  // header (brand + menu) + the search controls + the button, with the real 14 governorates in the list.
  expect(reachedSubmitAt, 'Tab presses to the search button').toBeLessThanOrEqual(9);
  expect(stopsWithoutOptions, 'no option of a list was a Tab stop').toBe(reachedSubmitAt);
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

test('combo box (city field): Tab in and out, arrows, Enter, Escape, focus never lost, ARIA', async ({ page }) => {
  await openPage(page, { ...DESKTOPS[1], lang: 'en', governorates: 14 });
  const field = page.locator('#heroSearchCity');
  const state = () => field.evaluate(e => ({
    expanded: e.getAttribute('aria-expanded'),
    controls: e.getAttribute('aria-controls'),
    controlsExists: !!document.getElementById(e.getAttribute('aria-controls') ?? '-'),
    active: document.getElementById(e.getAttribute('aria-activedescendant') ?? '-')?.textContent?.trim() ?? null,
    popup: e.getAttribute('aria-haspopup'),
    role: e.getAttribute('role'),
    options: document.querySelectorAll('.combo__panel [role="option"]').length,
    tabbableOptions: Array.from(document.querySelectorAll('.combo__option')).filter(o => (o as HTMLElement).tabIndex >= 0).length
  }));
  const focused = () => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a ? (a.id || a.tagName) : 'none'; });

  // Tab into the field: it opens the whole list; role and popup are announced; no option is focusable by Tab.
  await field.focus();
  expect(await state()).toMatchObject({ role: 'combobox', popup: 'listbox', expanded: 'true', controlsExists: true, options: 14, tabbableOptions: 0 });

  // Arrow Down/Up move the highlight (aria-activedescendant) and wrap; focus stays in the field.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  expect((await state()).active).toBe('Aleppo');
  await page.keyboard.press('ArrowUp');
  expect((await state()).active).toBe('Damascus');
  await page.keyboard.press('ArrowUp');
  expect((await state()).active).toBe('Quneitra');
  expect(await focused()).toBe('heroSearchCity');

  // Enter chooses, closes the list, keeps focus in the field and does not submit the search.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue('Damascus');
  expect(await state()).toMatchObject({ expanded: 'false', controls: null });
  expect(await focused()).toBe('heroSearchCity');
  expect(new URL(page.url()).pathname).toBe('/home');

  // Escape closes without choosing.
  await page.keyboard.press('ArrowDown');
  expect((await state()).expanded).toBe('true');
  await page.keyboard.press('Escape');
  expect((await state()).expanded).toBe('false');
  expect(await focused()).toBe('heroSearchCity');

  // Tab out at a human pace: focus goes to the NEXT control (never to the page body) and the list closes.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(400);
  expect(await focused(), 'focus after Tab is the next field, not lost').toBe('heroSearchType');
  expect((await state()).expanded).toBe('false');
  await page.keyboard.press('Shift+Tab');
  await page.waitForTimeout(300);
  expect(await focused()).toBe('heroSearchCity');
});
