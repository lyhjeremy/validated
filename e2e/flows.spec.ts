import { ask, chip, expect, open, pick, reader, test } from './helpers.ts';

test('the answer is on the first screen after one tap', async ({ page }) => {
  await open(page);
  await pick(page);
  await expect(page.locator('article .price').first()).toBeInViewport();
  // Not just on screen: clear of the bottom bar, with some map left to look at on a phone.
  const box = await page.locator('article .price').first().boundingBox();
  const bar = await page.locator('nav').boundingBox();
  const viewport = page.viewportSize();
  if (viewport && viewport.width < 800 && box && bar) {
    expect(box.y + box.height).toBeLessThan(bar.y);
    const go = await page.getByRole('link', { name: 'Directions' }).first().boundingBox();
    expect((go?.y ?? 0) + (go?.height ?? 0), 'Directions clear of the bottom bar').toBeLessThanOrEqual(bar.y);
    const sheet = await page.locator('.sheet').boundingBox();
    const search = await page.locator('.search').boundingBox();
    expect((sheet?.y ?? 0) - ((search?.y ?? 0) + (search?.height ?? 0)), 'map showing').toBeGreaterThan(viewport.height * 0.1);
  }
});

test('every covered place answers or says why not', async ({ page }) => {
  test.slow();
  await open(page);
  const names = await page.locator('.places button span').allInnerTexts();
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  for (const name of names) {
    await page.getByLabel('Where are you going?').fill('');
    await pick(page, name);
    for (const stay of ['1 hr', '2 hr', '4 hr', '3 hr']) {
      await chip(page, stay).click();
      const text = await page.locator('.sheet').innerText();
      expect(text, `${name} ${stay}`).not.toMatch(/undefined|NaN|\bnull\b|Invalid Date|\[object/);
      expect((await page.locator('.sheet article').count()) + (await page.locator('.sheet section p').count()), `${name} ${stay}`).toBeGreaterThan(0);
    }
  }
});

test('park, note the spot, survive a reload, leave and undo', async ({ page }) => {
  await open(page);
  await pick(page);
  await page.getByRole('button', { name: "I've parked" }).first().click();
  await expect(page.locator('.countdown')).toBeVisible();
  await page.getByLabel('Level').fill('P2');
  await page.getByLabel('Space').fill('214');
  await page.reload();
  await expect(page.locator('.where')).toHaveText('P2, Space 214');
  await page.getByRole('button', { name: "I'm back" }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.where')).toHaveText('P2, Space 214');
});

test('the countdown moves through every state and past midnight', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-23T07:20:00Z') }); // 11:20 PM in Los Angeles
  await open(page);
  await pick(page);
  await page.getByRole('button', { name: "I've parked" }).first().click();
  const main = page.locator('main');
  await expect(main).toContainText('left');
  await expect(main).toContainText('Leave the garage by');
  await page.clock.fastForward('05:00:00');
  await expect(main).toContainText(/Time is up|left/);
  await page.clock.fastForward('30:00:00');
  await expect(main).toContainText('Time is up');
  await expect(main).not.toContainText(/NaN|-\d+ min/);
});

test('two tabs share the saved car', async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await other.route('**/api/data', (r) => r.fulfill({ status: 404, body: '' }));
  await other.goto('./');
  await pick(page);
  await page.getByRole('button', { name: "I've parked" }).first().click();
  await expect(other.getByRole('button', { name: /^Parked (now|\d)/ })).toBeVisible();
  await other.close();
});

test('a sentence fills the controls', async ({ page }) => {
  await reader(page, { place: 'The Grove', stayMinutes: 120, activity: 'dining' });
  await open(page);
  await ask(page, 'dinner at the grove for two hours');
  await expect(chip(page, '2 hr')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Eating' })).toHaveAttribute('aria-pressed', 'true');
});

for (const [name, status, body, says] of [
  ['daily allowance used', 503, { error: 'quota' }, /allowance is used up/],
  ['too many requests', 429, { error: 'slow_down' }, /Wait a minute/],
  ['server error', 500, { error: 'x' }, /Use the buttons/],
  ['nonsense reply', 200, null, /./],
] as const) {
  test(`the reader failing (${name}) still finds a named place`, async ({ page }) => {
    await page.route('**/api/parse', (r) => r.fulfill({ status, contentType: 'application/json', body: body ? JSON.stringify(body) : '<html>oops' }));
    await open(page);
    await ask(page, 'two hours at the grove tonight please');
    await expect(page.getByRole('status').first()).toHaveText(says);
    await expect(page.locator('article').first()).toBeVisible();
  });
}

test('a reader that never answers gives up', async ({ page }) => {
  await page.route('**/api/parse', () => {});
  await open(page);
  await ask(page, 'somewhere for a long lunch with friends');
  await expect(page.getByRole('status').first()).toHaveText(/Use the buttons/, { timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeEnabled();
});

test('a late reply does not overwrite what was done after it', async ({ page }) => {
  await reader(page, { place: 'Beverly Center', stayMinutes: 240 }, 200, 1500);
  await open(page);
  await ask(page, 'four hours at the beverly center today');
  await page.getByLabel('Where are you going?').fill('');
  await pick(page);
  await page.waitForTimeout(2200);
  await expect(page.getByLabel('Where are you going?')).toHaveValue('The Grove');
  await expect(chip(page, '3 hr')).toHaveAttribute('aria-pressed', 'true');
});

test('a denied microphone says so', async ({ page }) => {
  await page.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('denied', 'NotAllowedError'); }; });
  await open(page);
  const speak = page.getByRole('button', { name: 'Speak' });
  test.skip(!(await speak.count()), 'this browser build has no recorder');
  await speak.click();
  await expect(page.getByRole('status').first()).toHaveText(/microphone is not available/);
});

test('each length of stay and each place shows its price before a tap', async ({ page }) => {
  await open(page);
  await expect(page.locator('.places button b').first()).toHaveText(/\$\d|Free/);
  await pick(page);
  await expect(chip(page, '3 hr')).toContainText('$17');
});

const lots = JSON.stringify([[34.0781, -118.4741, 'Getty Center Parking', '1200 Getty Center Dr', 'g', ''], [34.079, -118.475, '', '', 'l', 'free']]);

test('an address without checked prices shows the lots around it', async ({ page }) => {
  await reader(page, { place: 'Getty Center' });
  await page.route('**/api/geocode*', (r) => r.fulfill({ json: { places: [{ name: 'Getty Center', address: '1200 Getty Center Dr', lat: 34.078, lng: -118.474 }] } }));
  await page.route('**/lots.json', (r) => r.fulfill({ body: lots, contentType: 'application/json' }));
  await open(page);
  await ask(page, 'the getty center this afternoon');
  await expect(page.locator('.sheet article')).toHaveCount(2);
  await expect(page.locator('.sheet')).toContainText('Price not checked');
  await page.getByRole('button', { name: "I've parked" }).first().click();
  await expect(page.locator('.countdown')).toContainText('Parked');
  await page.getByRole('button', { name: '2 hr' }).click();
  await expect(page.locator('.countdown')).toContainText(/left/);
  await expect(page.getByRole('button', { name: 'Add to calendar' })).toBeVisible();
});

test('parking saves where the phone is, and only if it is nearby', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 34.0722, longitude: -118.3572, accuracy: 9 });
  await open(page);
  await pick(page);
  await page.getByRole('button', { name: "I've parked" }).first().click();
  await expect(page.locator('.spot')).toContainText('within about 9 m');
  await page.getByRole('button', { name: "I'm back" }).click();
  await context.setGeolocation({ latitude: 34.2, longitude: -118.6, accuracy: 9 });
  await page.getByRole('button', { name: 'Find' }).click();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await pick(page);
  await page.getByRole('button', { name: "I've parked" }).first().click();
  await page.waitForTimeout(1000);
  await expect(page.locator('.spot')).toContainText('No location saved');
});

test('when no lot is within a walk, the nearest are still listed', async ({ page }) => {
  await reader(page, { place: 'Far Museum' });
  await page.route('**/api/geocode*', (r) => r.fulfill({ json: { places: [{ name: 'Far Museum', address: '1 Hill Rd', lat: 34.066, lng: -118.474 }] } }));
  await page.route('**/lots.json', (r) => r.fulfill({ body: lots, contentType: 'application/json' }));
  await open(page);
  await ask(page, 'the far museum this afternoon');
  await expect(page.locator('.sheet article')).toHaveCount(2);
  await expect(page.locator('.sheet')).toContainText('None is within a 10 minute walk');
});
