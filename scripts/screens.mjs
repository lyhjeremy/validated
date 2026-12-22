// Takes the write-up's screenshots from the built app: npx playwright test builds it into .e2e-dist first.
import { spawn } from 'node:child_process';
import { devices, webkit } from '@playwright/test';

const server = spawn('npx', ['vite', 'preview', '--outDir', '../.e2e-dist', '--port', '4319', '--strictPort'], { cwd: 'app', stdio: 'ignore', detached: true });
await new Promise((r) => setTimeout(r, 2500));
const browser = await webkit.launch();
for (const scheme of ['light', 'dark']) {
  const context = await browser.newContext({ ...devices['iPhone 13'], colorScheme: scheme, serviceWorkers: 'block', timezoneId: 'America/Los_Angeles', geolocation: { latitude: 34.0722, longitude: -118.3572, accuracy: 12 }, permissions: ['geolocation'] });
  const page = await context.newPage();
  await page.clock.install({ time: new Date('2026-12-22T19:10:00Z') });
  const shot = async (name) => { await page.waitForTimeout(1500); await page.screenshot({ path: `figures/${name}-${scheme}.png` }); };
  await page.goto('http://localhost:4319/validated/');
  await page.getByLabel('Where are you going?').waitFor();
  await shot('places');
  await page.locator('.places button').filter({ has: page.getByText('The Grove', { exact: true }) }).click();
  await page.clock.runFor(3000);
  await shot('answer');
  await page.getByRole('button', { name: "I've parked" }).first().click();
  await page.clock.fastForward('24:00');
  await shot('parked');
  await context.close();
}
await browser.close();
process.kill(-server.pid);
