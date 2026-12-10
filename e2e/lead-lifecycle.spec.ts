import { test, expect, Page } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

/**
 * Whole life of a request without an account, in a real browser against a real local API and an isolated database
 * (synthetic accounts only; never Staging or Production). Setup (see the PR description for the commands):
 *   - API on http://localhost:5099 with its own database, Leads__TrackingKeys__1 set, Leads__MinFillMilliseconds low
 *   - accounts file written by the setup script: E2E_ACCOUNTS_FILE (admin + office owner tokens, governorate/district ids)
 *   - the production bundle served at E2E_BASE_URL (default http://localhost:4310); calls to api.hudhudnest.com are
 *     forwarded to the local API by this file, so nothing leaves the machine.
 * Not part of the default test run: it needs the services above.
 */
const accountsFile = process.env['E2E_ACCOUNTS_FILE'];
const LOCAL_API = process.env['E2E_LOCAL_API'] ?? 'http://localhost:5099';
const DETAILS = 'Looking for a quiet flat with a balcony, close to a school. E2E-DETAILS-MARKER';

interface Accounts { password: string; admin: { token: string }; owner: { token: string; email: string }; other: { token: string }; governorateId: number; districtId: number }

test.describe('request lifecycle (isolated local stack)', () => {
  test.skip(!accountsFile, 'E2E_ACCOUNTS_FILE is not set: this scenario needs the isolated local API');
  test.describe.configure({ mode: 'serial' });

  let accounts: Accounts;
  test.beforeAll(() => { accounts = JSON.parse(readFileSync(accountsFile!, 'utf8')) as Accounts; });

  async function forwardApi(page: Page): Promise<void> {
    // The app calls the API host directly for most requests and the same origin (/api, a proxy rewrite in production) for sign-in.
    await page.route(/^(https:\/\/api\.hudhudnest\.com|http:\/\/localhost:4310)\/api\//, async route => {
      const req = route.request();
      const url = req.url().replace('https://api.hudhudnest.com', LOCAL_API).replace('http://localhost:4310', LOCAL_API);
      const cors = { 'access-control-allow-origin': req.headers()['origin'] ?? '*', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const headers = { ...req.headers() };
      delete headers['host'];
      const res = await route.fetch({ url, headers });
      await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
    });
  }

  const api = (token: string) => ({ Authorization: `Bearer ${token}` });

  test('submit, follow with the code, office completes, customer confirms, admin sees only a confirmed success', async ({ page, request }) => {
    await forwardApi(page);
    await page.goto('/request');

    await page.locator('#lead-name').fill('E2E Visitor');
    await page.locator('#lead-phone').fill(`944${Math.floor(100000 + Math.random() * 899999)}`);
    const gov = page.locator('[data-testid="lead-governorate"]');
    await expect.poll(async () => gov.locator('option').count()).toBeGreaterThan(1);
    // Angular's ngValue options carry values such as "3: 1" (index: id); pick the one for the seeded governorate.
    const govValue = await gov.evaluate((el, id) => [...(el as HTMLSelectElement).options].find(o => o.value.endsWith(`: ${id}`) || o.value === String(id))?.value ?? '', accounts.governorateId);
    expect(govValue).not.toBe('');
    await gov.selectOption(govValue);
    // What the customer is looking for: property type, budget and a written description. The office must see all of it.
    const typeSelect = page.locator('#lead-type');
    await expect.poll(async () => typeSelect.locator('option').count()).toBeGreaterThan(1);
    const typeLabel = ((await typeSelect.locator('option').nth(1).innerText()) ?? '').trim();
    await typeSelect.selectOption({ index: 1 });
    await page.locator('#lead-bmin').fill('40000');
    await page.locator('#lead-bmax').fill('70000');
    await page.locator('#lead-currency').selectOption({ index: 1 });
    await page.locator('#lead-details').fill(DETAILS);
    await page.locator('[data-testid="consent-privacy"]').check();
    await page.waitForTimeout(600); // the form refuses a submit faster than a person could fill it
    await page.locator('[data-testid="request-submit"]').click();

    const reference = (await page.locator('[data-testid="request-reference"]').innerText()).trim();
    const code = (await page.locator('[data-testid="request-tracking-code"]').innerText()).trim();
    expect(reference).toMatch(/^[A-Z0-9-]{6,}$/);
    expect(code.replace(/[^A-Za-z0-9]/g, '').length).toBeGreaterThanOrEqual(12);
    await expect(page.locator('[data-testid="request-tracking-warning"]')).toBeVisible();
    await page.screenshot({ path: 'test-results/lead-e2e-1-submitted.png', fullPage: true });

    // The code is never in the address bar and never in any later URL.
    expect(page.url()).not.toContain(code);

    // Customer follows the request with reference + code (typed, body-only).
    await page.goto('/request/track');
    await page.locator('[data-testid="track-ref"]').fill(reference);
    await page.locator('[data-testid="track-code"]').fill(code);
    await page.locator('[data-testid="track-submit"]').click();
    await expect(page.locator('[data-testid="track-result"]')).toBeVisible();
    expect(page.url()).not.toContain(code);
    await page.screenshot({ path: 'test-results/lead-e2e-2-tracking.png', fullPage: true });
    const stateBefore = await page.locator('[data-testid="lead-state"]').innerText();

    // The link in an e-mail opens the request with no code to type (signed token after '#'). The mail itself needs a real provider, so
    // this signs the same token the server would put in the link, with the key the local API was started with.
    const linkKey = process.env['E2E_TRACKING_KEY'];
    if (linkKey) {
      const expires = Math.floor(Date.now() / 1000) + 45 * 86400;
      const signature = createHmac('sha256', linkKey).update(`lead-link:v1:${reference}:${expires}`).digest('base64url');
      const linkPage = await page.context().newPage();
      await forwardApi(linkPage);
      await linkPage.goto(`/request/track?ref=${reference}#k=k1.${expires}.${signature}`);
      await expect(linkPage.locator('[data-testid="track-result"]')).toBeVisible();
      expect(linkPage.url()).not.toContain(signature);
      await linkPage.close();
      // A link that was altered falls back to the form with a plain explanation.
      const badPage = await page.context().newPage();
      await forwardApi(badPage);
      await badPage.goto(`/request/track?ref=${reference}#k=k1.${expires}.${signature.slice(0, -2)}AA`);
      await expect(badPage.locator('[data-testid="track-error"]')).toBeVisible();
      await expect(badPage.locator('[data-testid="track-form"]')).toBeVisible();
      await badPage.close();
    }

    // A wrong code gives the same answer as an unknown request.
    await page.reload();
    await page.locator('[data-testid="track-ref"]').fill(reference);
    await page.locator('[data-testid="track-code"]').fill('AAAAAAAAAAAAAAAA');
    await page.locator('[data-testid="track-submit"]').click();
    await expect(page.locator('[data-testid="track-error"]')).toBeVisible();

    // The office (synthetic account) opens the request and reports it completed. This never closes it.
    const inbox = await request.get(`${LOCAL_API}/api/office-leads?pageSize=20`, { headers: api(accounts.owner.token) });
    expect(inbox.ok()).toBeTruthy();
    const items = (await inbox.json()).items as { assignmentId: string; referenceCode: string }[];
    const mine = items.find(i => i.referenceCode === reference);
    expect(mine, 'the office should have received the request').toBeTruthy();
    // The office, in the browser, sees what the customer is looking for: type, place, budget and the written details.
    await page.goto('/login');
    await page.locator('#login-email').fill(accounts.owner.email);
    await page.locator('#login-password').fill(accounts.password);
    await page.locator('button.auth-submit').click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto('/my-agency/leads');
    const row = page.locator('[data-testid="office-lead-row"]', { hasText: reference });
    await expect(row).toBeVisible();
    await expect(row.locator('[data-testid="office-lead-type"]')).toContainText(typeLabel);
    await expect(row.locator('[data-testid="office-lead-details"]')).toContainText('E2E-DETAILS-MARKER');
    await row.click();
    await expect(page.locator('[data-testid="lead-property-type"]')).toContainText(typeLabel);
    await expect(page.locator('[data-testid="lead-details"]')).toContainText('E2E-DETAILS-MARKER');
    await expect(page.locator('[data-testid="office-lead-detail"]')).toContainText('40,000');
    await page.getByRole('button', { name: 'Decline' }).click({ timeout: 2000 }).catch(() => undefined); // the measurement-consent card would cover the page in the picture
    await page.screenshot({ path: 'test-results/lead-e2e-office-detail.png', fullPage: true });

    // The office works the request in the browser: a contact attempt with its result, then completed, then back to follow-up.
    // Going back from Completed is allowed and withdraws the customer's confirmation request (nobody else reported completion).
    const apply = async (status: string, outcome: string): Promise<void> => {
      await page.locator('[data-testid="lead-status-select"]').selectOption(status);
      await page.locator('#lead-outcome-select').selectOption(outcome);
      await page.locator('[data-testid="lead-apply-status"]').click();
    };
    await apply('Contacted', 'NoAnswer');
    await expect(page.locator('[data-testid="lead-status"]')).toContainText(/Contacted/i);
    await apply('Contacted', 'Reached');
    await apply('Completed', 'None');
    await expect(page.locator('[data-testid="lead-reopen-hint"]')).toBeVisible();
    await apply('InProgress', 'ViewingArranged');
    await expect(page.locator('[data-testid="lead-status"]')).toContainText(/In progress/i);
    await expect(page.locator('[data-testid="lead-reopen-hint"]')).toHaveCount(0);
    const historyItems = page.locator('[data-testid="lead-history-item"]');
    await expect(historyItems).toHaveCount(5);
    await expect(page.locator('[data-testid="lead-history-outcome"]')).toHaveCount(3); // opening and the move to Completed carried no result
    await expect(historyItems.first()).not.toContainText('→');
    await page.screenshot({ path: 'test-results/lead-e2e-office-history.png', fullPage: true });

    const done = await request.post(`${LOCAL_API}/api/office-leads/${mine!.assignmentId}/status`, { headers: api(accounts.owner.token), data: { status: 'Completed' } });
    expect(done.ok()).toBeTruthy();

    // The customer is asked to confirm; the page does not claim success.
    await page.goto('/request/track');
    await page.locator('[data-testid="track-ref"]').fill(reference);
    await page.locator('[data-testid="track-code"]').fill(code);
    await page.locator('[data-testid="track-submit"]').click();
    await expect(page.locator('[data-testid="lead-actions"]')).toBeVisible();
    await expect(page.locator('[data-testid="lead-grace"]')).toBeVisible();
    expect(await page.locator('[data-testid="lead-state"]').innerText()).not.toEqual(stateBefore);
    await page.screenshot({ path: 'test-results/lead-e2e-3-awaiting-confirmation.png', fullPage: true });

    // Before the customer answers, the admin numbers hold "completed by office" apart from "confirmed".
    const before = await (await request.get(`${LOCAL_API}/api/admin/leads/metrics?days=1`, { headers: api(accounts.admin.token) })).json();
    expect(before.overall.completedByOffice).toBeGreaterThanOrEqual(1);
    const confirmedBefore = before.overall.confirmedByCustomer as number;

    // The customer confirms; everything closes and is shown as closed.
    await page.locator('[data-testid="lead-action-AgreedWithOffice"]').click();
    await expect(page.locator('[data-testid="lead-confirm"]')).toBeVisible();
    await page.locator('[data-testid="lead-confirm-yes"]').click();
    await expect(page.locator('[data-testid="lead-closed-on"]')).toBeVisible();
    await page.screenshot({ path: 'test-results/lead-e2e-4-closed.png', fullPage: true });

    const after = await (await request.get(`${LOCAL_API}/api/admin/leads/metrics?days=1`, { headers: api(accounts.admin.token) })).json();
    expect(after.overall.confirmedByCustomer).toBe(confirmedBefore + 1);

    // A second office never saw this request's other side: the other owner's inbox has no office names.
    const otherInbox = await (await request.get(`${LOCAL_API}/api/office-leads?pageSize=20`, { headers: api(accounts.other.token) })).text();
    expect(otherInbox).not.toContain('E2E Alpha');
  });

  test('the same flow reads right to left and left to right on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await forwardApi(page);
    for (const lang of ['ar', 'en']) {
      await page.goto('/request/track');
      await page.evaluate(l => localStorage.setItem('lang', l), lang);
      await page.reload();
      await expect(page.locator('[data-testid="track-form"]')).toBeVisible();
      const dir = await page.evaluate(() => document.documentElement.dir || document.body.dir);
      expect(dir).toBe(lang === 'ar' ? 'rtl' : 'ltr');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `no horizontal scroll in ${lang}`).toBeLessThanOrEqual(1);
      await page.screenshot({ path: `test-results/lead-e2e-mobile-${lang}.png`, fullPage: true });
    }
  });
});
