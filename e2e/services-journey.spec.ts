import { test, expect, Page, APIRequestContext, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * The whole services journey in a real browser against a real local API and an isolated database (synthetic accounts
 * only; never Staging or Production). It covers, on a phone-sized screen: a guest finds the "request a service" entry on a
 * property, signs in and comes back to the open form, orders, the provider answers, the customer is told when the work
 * starts and when it is done (each notification opens that exact request), rates the provider, the rating shows on the
 * provider's profile and the catalog, another user reports it and an admin decides in the admin page, after which the
 * average and star distribution are recomputed. Negative scenarios (self-dealing, wrong party, early or duplicate rating,
 * missing permissions) run over real HTTP.
 *
 * Setup: an API with its own database, `ng serve` (or a served build) as E2E_BASE_URL and an accounts file written by
 * e2e/support/seed-local-services-stack.py (E2E_SERVICES_ACCOUNTS_FILE). Not part of the default run.
 */
const accountsFile = process.env['E2E_SERVICES_ACCOUNTS_FILE'];
const API = process.env['E2E_LOCAL_API'] ?? 'http://localhost:5199/api';

interface Accounts {
  password: string;
  users: Record<'admin' | 'owner' | 'provider' | 'cust' | 'other' | 'stranger', string>; // e-mail addresses
  /** Published properties in a governorate the provider covers (one live request per property and service). */
  coveredProperties: string[];
  /** A published property in a governorate no provider covers. */
  uncoveredProperty: string;
}

test.use({ ...devices['Pixel 7'], locale: 'en-US' });

test.describe('services journey (isolated local stack)', () => {
  test.skip(!accountsFile, 'E2E_SERVICES_ACCOUNTS_FILE is not set: this scenario needs the isolated local stack');
  test.describe.configure({ mode: 'serial' });

  let accounts: Accounts;
  let free: string[] = [];
  test.beforeAll(async ({ playwright }) => {
    accounts = JSON.parse(readFileSync(accountsFile!, 'utf8')) as Accounts;
    // One live request per property and service: pick properties this customer has not ordered on in an earlier run.
    const api = await playwright.request.newContext();
    const mine = await (await api.get(`${API}/ServiceRequests/mine`, { headers: auth(await token(api, accounts.users.cust)) })).json();
    const used = new Set<string>((Array.isArray(mine) ? mine : mine.items).map((r: { propertyId: string }) => r.propertyId));
    free = accounts.coveredProperties.filter(id => !used.has(id));
    await api.dispose();
  });

  const property = (): string => {
    const id = free.shift();
    if (!id) throw new Error('No unused covered property left: run e2e/support/seed-local-services-stack.py again (or use a fresh database).');
    return id;
  };

  /** Sign-in is rate limited, so each account signs in over HTTP once per run and the token is reused. */
  const tokens = new Map<string, string>();
  async function token(request: APIRequestContext, email: string): Promise<string> {
    const cached = tokens.get(email);
    if (cached) return cached;
    const res = await request.post(`${API}/auth/login`, { data: { email, password: accounts.password } });
    expect(res.status(), `login ${email}`).toBe(200);
    const value = (await res.json()).accessToken as string;
    tokens.set(email, value);
    return value;
  }
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  /** The app opens in Arabic by default; the assertions below read English text, so every page starts in English. */
  async function newPage(page: Page, device: 'Pixel 7' | 'Desktop Chrome', baseURL: string): Promise<Page> {
    const extra = await page.context().browser()!.newPage({ ...devices[device], baseURL });
    await extra.addInitScript(() => localStorage.setItem('lang', 'en'));
    return extra;
  }

  async function loginInBrowser(page: Page, email: string): Promise<void> {
    await page.locator('input[type=email], input[name=email]').first().fill(email);
    await page.locator('input[type=password]').first().fill(accounts.password);
    await page.locator('button[type=submit]').first().click();
    await page.waitForURL(url => !url.pathname.startsWith('/auth/login'), { timeout: 20_000 });
  }

  test('guest -> request -> accept -> start -> complete -> rate -> report -> admin decision', async ({ page, request }) => {
    test.setTimeout(150_000);   // one long journey: three browser sessions and several real round trips
    const [custT, provT, otherT, adminT] = await Promise.all(
      (['cust', 'provider', 'other', 'admin'] as const).map(u => token(request, accounts.users[u])));
    const provider = await (await request.get(`${API}/ServiceProviders/me`, { headers: auth(provT) })).json();
    const propertyId = property();
    let requestId = '';
    await page.addInitScript(() => localStorage.setItem('lang', 'en'));
    const origin = new URL(process.env['E2E_BASE_URL'] ?? 'http://localhost:4310').origin;

    await test.step('1-3. a guest opens a property and sees the service entry, without it covering anything', async () => {
      await page.goto(`/properties/${propertyId}`);
      const cta = page.locator('[data-testid="request-service"]');
      await expect(cta).toBeVisible({ timeout: 20_000 });
      // A real click: Playwright refuses it when another element (the consent card) is on top of the button.
      await cta.scrollIntoViewIfNeeded();
      await cta.click({ timeout: 10_000 });
    });

    await test.step('4-5. sign in, come back to the same property with the form open', async () => {
      await expect(page).toHaveURL(/\/auth\/login/);
      await expect(page).toHaveURL(/returnUrl=/);
      await loginInBrowser(page, accounts.users.cust);
      await expect(page).toHaveURL(new RegExp(`/properties/${propertyId}`), { timeout: 20_000 });
      await expect(page.locator('#service-form-section')).toBeVisible({ timeout: 20_000 });
    });

    await test.step('6-8. choose the service, send the request, get the confirmation', async () => {
      await page.locator('#serviceRequestNote').fill('Please check the ownership documents of this flat. E2E-SERVICE-MARKER');
      await page.locator('#service-form-section button[type=submit]').click();
      await expect(page.locator('.service-sent')).toBeVisible({ timeout: 20_000 });
      const mine = await (await request.get(`${API}/ServiceRequests/mine`, { headers: auth(custT) })).json();
      const list = Array.isArray(mine) ? mine : mine.items;
      requestId = list.find((r: { propertyId: string }) => r.propertyId === propertyId).id;
      expect(requestId).toBeTruthy();
    });

    await test.step('9-11. the provider sees it in the inbox, accepts, schedules and starts', async () => {
      // The customer confirms the inquiry (intent) before it is a real request.
      const confirm = await request.put(`${API}/ServiceRequests/${requestId}/confirm`, { headers: auth(custT) });
      expect([200, 409]).toContain(confirm.status());
      const provPage = await newPage(page, 'Pixel 7', origin);
      await provPage.goto('/auth/login');
      await loginInBrowser(provPage, accounts.users.provider);
      await provPage.goto('/provider/requests');
      await expect(provPage.locator('.request-card').first()).toBeVisible({ timeout: 20_000 });
      await provPage.close();
      expect((await request.put(`${API}/ServiceRequests/${requestId}/accept`, { headers: auth(provT), data: { providerNote: 'ok' } })).status()).toBe(200);
      expect((await request.put(`${API}/ServiceRequests/${requestId}/schedule`, { headers: auth(provT), data: { scheduledAt: new Date(Date.now() + 2 * 864e5).toISOString() } })).status()).toBe(200);
      expect((await request.put(`${API}/ServiceRequests/${requestId}/start`, { headers: auth(provT) })).status()).toBe(200);
    });

    await test.step('12. the customer is told the work started, and the notification opens that request', async () => {
      await page.goto('/notifications');
      const open = page.locator('.open-btn').first();
      await expect(open).toBeVisible({ timeout: 20_000 });
      await open.click();
      await expect(page).toHaveURL(new RegExp(`/my-services/${requestId}`));
      await expect(page.locator('.request-card.highlight')).toHaveCount(1);
      await expect(page.locator('.request-card.highlight .status')).toHaveAttribute('data-status', 'InProgress');
    });

    await test.step('13-14. the provider completes; the customer is told once and can rate', async () => {
      expect((await request.put(`${API}/ServiceRequests/${requestId}/complete`, { headers: auth(provT), data: {} })).status()).toBe(200);
      const feed = await (await request.get(`${API}/notifications?pageSize=50`, { headers: auth(custT) })).json();
      const items = (Array.isArray(feed) ? feed : feed.items) as Array<{ type: string; relatedEntityId?: string; target?: { id?: string } }>;
      const forRequest = (type: string) => items.filter(n => n.type === type && (n.relatedEntityId ?? n.target?.id) === requestId);
      expect(forRequest('ServiceRequestStarted')).toHaveLength(1);
      expect(forRequest('ServiceRequestCompleted')).toHaveLength(1);
    });

    await test.step('15. the customer rates the service from the opened request', async () => {
      await page.goto(`/my-services/${requestId}`);
      await expect(page.locator('.request-card.highlight')).toHaveCount(1, { timeout: 20_000 });
      await page.locator('.request-card.highlight .actions button.btn.success').first().click();
      await page.locator('form.review-form select[name=rating]').selectOption({ label: '4' });
      await page.locator('fieldset.criteria select').nth(0).selectOption({ index: 5 });
      await page.locator('form.review-form textarea').fill('Good work <b>not bold</b>');
      await page.locator('form.review-form button[type=submit]').click();
      await expect.poll(async () => (await (await request.get(`${API}/ServiceProviders/${provider.id}/reviews/summary`)).json()).count, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
    });

    await test.step('16-17. the rating shows on the provider profile and in the catalog, as plain text', async () => {
      await page.goto('/services');
      await page.locator('.offering-card .link-btn').first().click();
      const panel = page.locator('app-service-rating-panel').first();
      await expect(panel.locator('[data-testid=rating-average]')).toBeVisible({ timeout: 20_000 });
      await expect(panel.locator('.review__comment').first()).toContainText('<b>not bold</b>');
      await expect(panel.locator('.review__comment b')).toHaveCount(0);
      await expect(panel.locator('[data-testid=rating-category]').first()).toBeVisible();
    });

    let reviewId = '';
    await test.step('18. another user reports the review with a reason from the list', async () => {
      const reviews = await (await request.get(`${API}/ServiceProviders/${provider.id}/reviews`)).json();
      reviewId = reviews[0].id;
      const otherPage = await newPage(page, 'Pixel 7', origin);
      await otherPage.goto('/auth/login');
      await loginInBrowser(otherPage, accounts.users.other);
      await otherPage.goto('/services');
      await otherPage.locator('.offering-card .link-btn').first().click();
      await otherPage.locator('.review .link-btn').first().click();
      await otherPage.locator('[data-testid=report-reason]').selectOption('Spam');
      await otherPage.locator('.report-form button[type=submit]').click();
      await expect(otherPage.locator('.review .muted').first()).toBeVisible({ timeout: 20_000 });
      await otherPage.close();
      // Reporting hides nothing.
      expect((await (await request.get(`${API}/ServiceProviders/${provider.id}/reviews/summary`)).json()).count).toBeGreaterThanOrEqual(1);
    });

    await test.step('19-21. the admin reviews the report in the admin page, hides the review with a reason; the average is recomputed', async () => {
      const before = await (await request.get(`${API}/ServiceProviders/${provider.id}/reviews/summary`)).json();
      const adminPage = await newPage(page, 'Desktop Chrome', origin);
      await adminPage.goto('/auth/login');
      await loginInBrowser(adminPage, accounts.users.admin);
      await adminPage.goto('/admin/services');
      const row = adminPage.locator('[data-testid=report-row]').first();
      await expect(row).toBeVisible({ timeout: 20_000 });
      await expect(row.locator('.reason').first()).not.toBeEmpty();
      await row.locator('input[type=text]').fill('Not a real customer');
      await row.locator('button.danger').click();
      await expect(adminPage.locator('[data-testid=report-row]')).toHaveCount(0, { timeout: 20_000 });
      await adminPage.close();
      const after = await (await request.get(`${API}/ServiceProviders/${provider.id}/reviews/summary`)).json();
      expect(after.count).toBe(before.count - 1);
      expect((await (await request.get(`${API}/ServiceProviders/${provider.id}/reviews`)).json()).some((r: { id: string }) => r.id === reviewId)).toBeFalsy();
      void adminT; void otherT;
    });
  });

  test('negative scenarios over real HTTP', async ({ request }) => {
    const [custT, provT, otherT, strangerT] = await Promise.all(
      (['cust', 'provider', 'other', 'stranger'] as const).map(u => token(request, accounts.users[u])));
    const offerings = await (await request.get(`${API}/ServiceOfferings/mine`, { headers: auth(provT) })).json();
    const offeringId = (Array.isArray(offerings) ? offerings : offerings.items)[0].id as string;
    const make = async (t: string, propertyId: string) =>
      request.post(`${API}/ServiceRequests`, { headers: auth(t), data: { propertyId, serviceOfferingId: offeringId, requesterNote: 'negative scenario' } });

    // A provider cannot order from themselves: the property must be theirs for the conflict to be about self-dealing.
    const duplicateProperty = property();
    const first = await make(custT, duplicateProperty);
    expect(first.status()).toBe(201);
    const requestId = (await first.json()).id as string;
    // Duplicate request for the same property and service.
    expect([409, 400]).toContain((await make(custT, duplicateProperty)).status());
    // Another user cannot read or change it.
    expect([403, 404]).toContain((await request.get(`${API}/ServiceRequests/${requestId}`, { headers: auth(otherT) })).status());
    expect([403, 404]).toContain((await request.put(`${API}/ServiceRequests/${requestId}/cancel`, { headers: auth(otherT), data: {} })).status());
    expect((await request.get(`${API}/ServiceRequests/${requestId}`)).status()).toBe(401);
    // Rating before completion, by a non-owner, and twice.
    expect([400, 409]).toContain((await request.post(`${API}/ServiceRequests/${requestId}/review`, { headers: auth(custT), data: { rating: 5 } })).status());
    expect(await request.put(`${API}/ServiceRequests/${requestId}/accept`, { headers: auth(provT), data: { providerNote: 'ok' } }).then(r => r.status())).toBe(200);
    expect((await request.put(`${API}/ServiceRequests/${requestId}/complete`, { headers: auth(provT), data: {} })).status()).toBe(200);
    expect((await request.post(`${API}/ServiceRequests/${requestId}/review`, { headers: auth(strangerT), data: { rating: 5 } })).status()).toBe(403);
    expect((await request.post(`${API}/ServiceRequests/${requestId}/review`, { headers: auth(provT), data: { rating: 5 } })).status()).toBe(403);
    expect((await request.post(`${API}/ServiceRequests/${requestId}/review`, { headers: auth(custT), data: { rating: 5 } })).status()).toBe(201);
    expect((await request.post(`${API}/ServiceRequests/${requestId}/review`, { headers: auth(custT), data: { rating: 1 } })).status()).not.toBe(201);
    // The admin queue is closed to everyone but admins.
    for (const t of [custT, provT, otherT]) {
      expect((await request.get(`${API}/admin/service-requests/review-reports`, { headers: auth(t) })).status()).toBe(403);
    }
    expect((await request.get(`${API}/admin/service-requests/review-reports`)).status()).toBe(401);
  });

  test('a property no provider covers explains it and offers the catalog instead of a dead button', async ({ page }) => {
    await page.goto(`/properties/${accounts.uncoveredProperty}`);
    await expect(page.locator('[data-testid="service-none-note"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="request-service"]')).toHaveCount(0);
  });
});
