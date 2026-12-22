import { expect, type Page, test as base } from '@playwright/test';

export const BLANK = { mode: 'find', place: null, stayMinutes: null, activity: null, arriveAt: null, freeOnly: false, maxWalkMinutes: null, level: null, color: null, space: null, enteredAt: null, minutesAgo: null };

/** Every test fails on a script error, a sideways scroll or a request to anyone else. */
export const test = base.extend<{ guard: undefined }>({
  guard: [async ({ page, context }, use) => {
    const errors: string[] = [];
    const strangers: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    context.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.hostname !== 'localhost') strangers.push(r.url()); });
    await page.route('**/api/data', (r) => r.fulfill({ status: 404, body: '' }));
    await use(undefined);
    expect(errors, 'script errors').toEqual([]);
    expect(strangers, 'third-party requests').toEqual([]);
    if (!page.isClosed()) expect(await sideways(page), 'sideways scroll').toBeLessThanOrEqual(0);
  }, { auto: true }],
});
export { expect };

export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
export const open = async (page: Page) => { await page.goto('./'); await expect(page.getByLabel('Where are you going?')).toBeVisible(); };
export const pick = async (page: Page, name = 'The Grove') => { await page.locator('.places button').filter({ has: page.getByText(name, { exact: true }) }).click(); };
export const chip = (page: Page, label: string) => page.getByRole('button', { name: new RegExp(`^${label}\\b`) });
export const reader = (page: Page, fields: object, status = 200, delay = 0) => page.route('**/api/parse', async (r) => {
  await new Promise((ok) => setTimeout(ok, delay));
  await r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(status === 200 ? { fields: { ...BLANK, ...fields } } : fields) });
});
export const ask = async (page: Page, words: string) => { await page.getByLabel('Where are you going?').fill(words); await page.getByLabel('Where are you going?').press('Enter'); };
