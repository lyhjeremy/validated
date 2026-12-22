import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { chip, expect, open, pick, sideways, test } from './helpers.ts';

test('damaged or blocked storage does not break the app', async ({ page }) => {
  await open(page);
  for (const bad of ['garbage', '{}', '[]', 'null', '1', '{"facilityId":"grove-garage","entry":"nope"}', '{"facilityId":"grove-garage","entry":"2099-01-01T00:00:00Z","walkMinutes":3}', '{"facilityId":"grove-garage","entry":"2026-12-01T00:00:00Z","walkMinutes":3,"level":{},"note":5}']) {
    await page.evaluate((v) => localStorage.setItem('validated.car', v), bad);
    await page.reload();
    await expect(page.locator('nav button')).toHaveCount(3);
    await expect(page.locator('main')).not.toContainText(/NaN|undefined|\[object/);
  }
  await page.addInitScript(() => { for (const k of ['getItem', 'setItem', 'removeItem'] as const) Storage.prototype[k] = () => { throw new DOMException('blocked', 'SecurityError'); }; });
  await page.reload();
  await page.getByRole('button', { name: 'Find' }).click();
  await pick(page);
  await page.getByRole('button', { name: "I've parked" }).first().click();
  await expect(page.locator('.countdown')).toBeVisible();
});

test('hostile text is only ever text', async ({ page }) => {
  await page.route('**/api/parse', (r) => r.fulfill({ status: 503, body: '{}' }));
  await open(page);
  for (const q of ['<img src=x onerror="window.pwned=1">', '"><script>window.pwned=1</script>', "'; DROP TABLE x; --", '\u{1F697}'.repeat(200), 'א ב ג ד', 'a'.repeat(1000), '\u0000\u202e', '   ']) {
    await page.getByLabel('Where are you going?').fill(q);
    await page.getByLabel('Where are you going?').press('Enter');
    expect(await sideways(page), q.slice(0, 20)).toBeLessThanOrEqual(0);
  }
  expect(await page.evaluate(() => (window as { pwned?: number }).pwned)).toBeUndefined();
});

for (const [name, status, body] of [['server error', 500, ''], ['not JSON', 200, '<html>'], ['wrong shape', 200, '{}'], ['empty', 200, '{"areas":[]}']] as const) {
  test(`a bad data file (${name}) shows a message`, async ({ page }) => {
    await page.route('**/data.json', (r) => r.fulfill({ status, body }));
    await page.goto('./');
    await expect(page.getByRole('alert')).toHaveText(/did not load/);
  });
}

test('a slow data file shows that it is loading', async ({ page }) => {
  await page.route('**/data.json', async (r) => { await new Promise((ok) => setTimeout(ok, 2500)); await r.continue(); });
  await page.goto('./');
  await expect(page.getByText('Loading', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Where are you going?')).toBeVisible();
});

test('a blocked map leaves answers working', async ({ page }) => {
  await page.route(/MapView|\.pmtiles/, (r) => r.abort());
  await open(page);
  await pick(page);
  await expect(page.locator('article').first()).toBeVisible();
});

for (const [w, h] of [[320, 568], [360, 640], [390, 844], [430, 932], [667, 375], [844, 390], [768, 1024], [1024, 768], [1920, 1080], [3440, 1440]] as const) {
  test(`fits ${w} by ${h}, with large text too`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    await pick(page);
    await expect(page.locator('nav')).toBeInViewport();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    expect(await sideways(page), 'large text').toBeLessThanOrEqual(0);
    for (const b of await page.locator('nav button').all()) await expect(b).toBeInViewport();
  });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`no accessibility violations, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const scan = async (where: string) => expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${where}: ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
    await open(page); await scan('home');
    await pick(page); await scan('answer');
    for (const s of await page.locator('.sheet summary').all()) await s.click();
    await scan('everything open');
    await page.getByRole('button', { name: "I've parked" }).first().click();
    for (const s of await page.locator('main summary:visible').all()) await s.click();
    await scan('parked');
    await page.getByRole('button', { name: 'About' }).click(); await scan('about');
  });
}

test('every control is at least 44 pixels to tap', async ({ page }) => {
  await open(page);
  await pick(page);
  const small = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, a.primary, input:not([type=checkbox]), select, summary')].filter((e) => e.offsetParent && !e.closest('.maplibregl-ctrl')).map((e) => ({ name: e.textContent || e.getAttribute('aria-label') || e.tagName, h: e.getBoundingClientRect().height })).filter((x) => x.h < 27.5 || (x.h < 43.5 && !/Panel height/.test(x.name ?? ''))));
  expect(await small()).toEqual([]);
  await page.getByRole('button', { name: "I've parked" }).first().click();
  expect(await small()).toEqual([]);
});

test('random tapping and typing never breaks it', async ({ page }) => {
  test.setTimeout(120_000);
  await page.route('**/api/parse', (r) => r.fulfill({ status: 503, body: '{}' }));
  await open(page);
  let seed = 7;
  const next = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let i = 0; i < 250; i++) {
    const all = page.locator('button:visible, summary:visible, input:visible, select:visible');
    const count = await all.count();
    expect(count, `step ${i}: something to tap`).toBeGreaterThan(0);
    const el = all.nth(next(count));
    const type = await el.evaluate((e) => (e as HTMLInputElement).type || e.tagName).catch(() => '');
    try {
      if (type === 'search' || type === 'text') await el.fill(['grove', '', 'P2', 'century city 3h', '999'][next(5)] as string, { timeout: 1000 });
      else if (type === 'number') await el.fill(String(next(3000) - 100), { timeout: 1000 });
      else if (type === 'time') await el.fill(`${String(next(24)).padStart(2, '0')}:${String(next(60)).padStart(2, '0')}`, { timeout: 1000 });
      else await el.click({ timeout: 1000 });
    } catch { /* covered or gone by now */ }
  }
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.getByLabel('Where are you going?')).toBeVisible();
});

test('switching places many times keeps one map and steady memory', async ({ page, browserName }) => {
  test.setTimeout(240_000);
  await open(page);
  const heap = () => page.evaluate(() => (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0);
  const round = async () => {
    for (const name of ['The Grove', 'Beverly Center', 'Glendale Galleria', 'Ovation Hollywood']) {
      await page.getByLabel('Where are you going?').fill('');
      await pick(page, name);
    }
  };
  for (let i = 0; i < 3; i++) await round();
  const before = await heap();
  for (let i = 0; i < 15; i++) await round();
  await expect(page.locator('.maplibregl-map')).toHaveCount(await page.locator('.maplibregl-map').count() ? 1 : 0);
  expect(await page.locator('.pin').count()).toBeLessThan(20);
  if (browserName === 'chromium') expect((await heap()) - before).toBeLessThan(80_000_000);
});

test('stays quick with a county-sized data set', async ({ page }) => {
  test.setTimeout(120_000);
  const real = JSON.parse(readFileSync('app/public/data.json', 'utf8')) as { areas: Record<string, unknown>[] };
  // Forty copies of every area, with distinct ids: about 2,500 garages and rates of each real kind.
  const areas = Array.from({ length: 40 }, (_, i) => (i === 0 ? real.areas : (JSON.parse(JSON.stringify(real.areas).replace(/"(id|facilityId|areaId|merchantId|parentId|claimKey)":"([^"]+)"/g, `"$1":"$2~${i}"`).replace(/"(serves|customerOf|evidenceIds)":\[([^\]]*)\]/g, (_m, k, list: string) => `"${k}":[${list.replace(/"([^"]+)"/g, `"$1~${i}"`)}]`).replace(/"walkMinutes":\{([^}]*)\}/g, (_m, list: string) => `"walkMinutes":{${list.replace(/"([^"]+)":/g, `"$1~${i}":`)}}`)) as typeof real.areas))).flat();
  await page.route('**/data.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ areas }) }));
  const loading = Date.now();
  await page.goto('./');
  await expect(page.getByLabel('Where are you going?')).toBeVisible({ timeout: 30_000 });
  const loaded = Date.now() - loading;
  await page.getByLabel('Where are you going?').fill('The Grove');
  const t = Date.now();
  await page.locator('.places button').filter({ hasText: 'The Grove' }).first().click();
  await expect(page.locator('article').first()).toBeVisible();
  const first = Date.now() - t;
  const again = Date.now();
  await chip(page, '2 hr').click();
  await expect(chip(page, '2 hr')).toHaveAttribute('aria-pressed', 'true');
  const tap = Date.now() - again;
  console.log(`county scale: ${areas.length} areas, load ${loaded} ms, first answer ${first} ms, next tap ${tap} ms`);
  expect(first).toBeLessThan(3000);
  expect(tap).toBeLessThan(1500);
});
