import { expect, open, pick, test } from './helpers.ts';

test.use({ serviceWorkers: 'allow' });

test('after one visit it works with no signal', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'the test driver cannot cut the network under a service worker elsewhere');
  await open(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  await context.setOffline(true);
  await page.reload();
  await pick(page);
  await expect(page.locator('article').first()).toBeVisible();
  await page.getByRole('button', { name: "I've parked" }).first().click();
  await page.reload();
  await expect(page.locator('.countdown')).toBeVisible();
});
